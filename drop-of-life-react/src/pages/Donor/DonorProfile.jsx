import { useEffect, useState } from 'react';
import { CheckCircle2, Navigation, Home as HomeIcon, AlertTriangle, Loader2 } from 'lucide-react';
import Card from '../../components/Card.jsx';
import { AddressFields, addressErrors } from '../../components/LocationPicker.jsx';
import LeafletMap from '../../components/LeafletMap.jsx';
import { addressPoint, addressLabel } from '../../geo/locations.js';
import { isSaudiPhone, isEmail } from '../../utils.js';
import './DonorProfile.css';

// Donor profile: location, basic info (read-only), contact
export default function DonorProfile({ t, lang, loc, profile, onSave }) {
  const d = t.donor, a = t.auth;
  const p = profile || { name: '', id: '', bloodType: '', dob: '', gender: '' };
  const maskedId = profile ? `${p.id.slice(0, 2)}xxxxxx${p.id.slice(-2)}` : '';

  return (
    <div className="dashMain">
      <div className="dashHeader"><h1>{t.donorNav.profile}</h1></div>
      <LocationCard t={t} lang={lang} loc={loc} />

      <Card title={d.personalTitle}>
        <div className="formGrid">
          <label className="field"><span>{d.name}</span><input type="text" value={p.name} disabled /></label>
          <label className="field"><span>{d.id}</span><input type="text" value={maskedId} disabled /></label>
          <label className="field"><span>{d.bloodType}</span><input type="text" value={p.bloodType} disabled /></label>
          <label className="field"><span>{a.dob}</span><input type="date" value={p.dob} disabled /></label>
          <label className="field"><span>{a.gender}</span><input type="text" value={a[p.gender] || ''} disabled /></label>
        </div>
      </Card>

      <ContactCard t={t} profile={profile} onSave={onSave} />
    </div>
  );
}

// Live GPS is primary; fixed address is fallback
function LocationCard({ t, lang, loc }) {
  const d = t.donor;
  const [address, setAddress] = useState(loc.fixed);
  const [saved, setSaved] = useState(false);
  const [editing, setEditing] = useState(false);
  useEffect(() => { setAddress(loc.fixed); }, [loc.fixed?.owner, loc.fixed?.pin?.lat]); // eslint-disable-line react-hooks/exhaustive-deps
  const err = addressErrors(loc.data, address);
  const validAddr = loc.data && !err.city && !err.district && !err.street;
  const fixedPoint = addressPoint(loc.data, loc.fixed);

  const status = !loc.tracking ? null
    : loc.status === 'live' ? { tone: 'success', icon: Navigation, text: d.trkLive.replace('{m}', Math.round(loc.live?.accuracy || 0)) }
    : loc.status === 'locating' ? { tone: 'muted', icon: Loader2, text: d.trkLocating }
    : loc.status === 'denied' ? { tone: 'warning', icon: AlertTriangle, text: d.trkDenied }
    : loc.status === 'unsupported' ? { tone: 'warning', icon: AlertTriangle, text: d.trkUnsupported }
    : { tone: 'warning', icon: AlertTriangle, text: d.trkUnavailable };
  const Icon = status?.icon;

  return (
    <Card title={d.locationTitle} action={
      <span className={`sourcePill src-${loc.source}`}>
        {loc.source === 'live' ? <><Navigation size={12} /> {d.srcLive}</> : <><HomeIcon size={12} /> {d.srcFixed}</>}
      </span>
    }>
      <label className="switchRow">
        <strong>{d.trackToggle}</strong>
        <span className="switch">
          <input type="checkbox" checked={loc.tracking} onChange={(e) => loc.setTracking(e.target.checked)} />
          <span className="switchTrack" aria-hidden="true" />
        </span>
      </label>
      {status && <p className={`trackStatus tone-${status.tone}`}><Icon size={14} className={loc.status === 'locating' ? 'spin' : ''} /> {status.text}</p>}
      {loc.point && (
        <div className="mapCard">
          <LeafletMap center={loc.point} zoom={15} pin={fixedPoint} live={loc.source === 'live' ? loc.live : null} height={240} />
        </div>
      )}

      <div className="fixedBlock">
        <div className="fixedHead">
          <span><HomeIcon size={14} /> {d.fixedTitle}<span className="muted">{addressLabel(loc.data, loc.fixed, lang)}</span></span>
          {!editing && <button className="btn btnGhost btnSm" onClick={() => setEditing(true)}>{d.editFixed}</button>}
          {saved && !editing && <span className="savedNote"><CheckCircle2 size={14} /> {d.saved}</span>}
        </div>
        {editing && (
          <>
            <AddressFields t={t} lang={lang} data={loc.data} value={address} onChange={(v) => { setAddress(v); setSaved(false); }} showErrors />
            <div className="saveRow">
              <button className="btn btnPrimary btnSm" disabled={!validAddr} onClick={() => { loc.setFixed(address); setSaved(true); setEditing(false); }}>{d.saveFixed}</button>
              <button className="btn btnGhost btnSm" onClick={() => { setAddress(loc.fixed); setEditing(false); }}>{t.hospital.close}</button>
            </div>
          </>
        )}
      </div>
    </Card>
  );
}

function ContactCard({ t, profile, onSave }) {
  const d = t.donor, a = t.auth;
  const [phone, setPhone] = useState(profile?.phone || '');
  const [email, setEmail] = useState(profile?.email || '');
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState('');
  useEffect(() => { if (profile) { setPhone(profile.phone); setEmail(profile.email); } }, [profile?.id]);
  const phoneBad = !isSaudiPhone(phone), emailBad = !isEmail(email);
  const edit = (fn) => (v) => { fn(v); setSaved(false); };

  async function save() {
    setSaveError('');
    try { await onSave({ phone, email }); setSaved(true); } catch (e) { setSaveError(e.message === 'exists' ? a.emailTaken : a.serverOffline); }
  }

  return (
    <Card title={d.contactTitle}>
      <div className="formGrid">
        <label className="field">
          <span>{d.phone}</span>
          <input type="tel" inputMode="numeric" maxLength={10} dir="ltr" value={phone} className={phoneBad ? 'invalid' : ''} onChange={(e) => edit(setPhone)(e.target.value.replace(/[^0-9]/g, ''))} />
          {phoneBad && <small className="fieldError">{a.phoneInvalid}</small>}
        </label>
        <label className="field">
          <span>{a.email}</span>
          <input type="email" dir="ltr" value={email} className={emailBad ? 'invalid' : ''} onChange={(e) => edit(setEmail)(e.target.value.replace(/\s/g, ''))} />
          {emailBad && <small className="fieldError">{a.emailInvalid}</small>}
        </label>
      </div>
      <div className="saveRow">
        <button className="btn btnPrimary btnSm" disabled={phoneBad || emailBad} onClick={save}>{d.edit}</button>
        {saved && <span className="savedNote"><CheckCircle2 size={14} /> {d.saved}</span>}
        {saveError && <span className="formError"><AlertTriangle size={13} /> {saveError}</span>}
      </div>
    </Card>
  );
}
