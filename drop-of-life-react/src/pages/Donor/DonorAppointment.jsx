import { useEffect, useMemo, useState } from 'react';
import { Building2, Clock, CheckCircle2, MapPin, Lock, Info, Navigation, Home as HomeIcon, AlertTriangle, CalendarDays } from 'lucide-react';
import Card from '../../components/Card.jsx';
import Badge from '../../components/Badge.jsx';
import LeafletMap from '../../components/LeafletMap.jsx';
import { distanceKm, formatKm } from '../../geo/locations.js';
import { banksOf } from '../../components/MatchesList.jsx';
import { api } from '../../api.js';
import './DonorAppointment.css';
import { formatDate } from '../../utils.js';

// request: accepted call (optional)
// booking: existing appointment (one at a time)
// loc: donor location
// Nearest banks and available slots
export default function DonorAppointment({ t, lang, request, loc, booking, onBook, profile }) {
  const locked = request?.locked || request?.source === 'bank'; // Must book at the calling bank
  const point = loc?.point;
  const [nearby, setNearby] = useState([]);
  useEffect(() => {
    if (!request && point) api.banksNear(point, 6).then(setNearby).catch(() => {});
  }, [request, point?.lat, point?.lng]);
  // Sort banks by distance
  const banks = useMemo(() => {
    const list = (request ? banksOf(request) : nearby)
      .map((b) => ({ ...b, km: point ? distanceKm(point, b) : null }));
    return point ? list.sort((x, y) => x.km - y.km) : list;
  }, [request, nearby, point?.lat, point?.lng]);
  const [bankId, setBankId] = useState(request ? request.bankIds[0] : null);
  const [slot, setSlot] = useState(null);
  const [days, setDays] = useState([]);
  const [dayIdx, setDayIdx] = useState(0);
  const [bookError, setBookError] = useState('');
  const [busy, setBusy] = useState(false);
  const bank = banks.find((b) => b.id === bankId);

  // Next 7 days of slots
  useEffect(() => {
    if (bankId) api.slots(bankId).then((r) => { setDays(r.days); setDayIdx(0); }).catch(() => setDays([]));
  }, [bankId]);
  const day = days[dayIdx] || { date: null, slots: [] };
  const dayLabel = (iso, i) => {
    const d = new Date(`${iso}T00:00:00`);
    const diff = Math.round((d - new Date(new Date().toDateString())) / 86400000);
    const name = diff === 0 ? t.appointment.today : diff === 1 ? t.appointment.tomorrow : formatDate(d, lang, { weekday: 'long' });
    return { key: i, name, date: formatDate(d, lang, { day: 'numeric', month: 'short' }) };
  };

  async function confirm() {
    setBusy(true); setBookError('');
    try {
      await onBook({ bankId, slot, date: day.date, request, requestId: request?.id || null, bankName: bank?.[lang] });
    } catch (e) {
      setBookError(t.appointment.errors[e.message] || t.auth.serverOffline);
    } finally {
      setBusy(false);
    }
  }

  // Preselect nearest bank
  useEffect(() => { if (!bankId && point && banks[0]) setBankId(banks[0].id); }, [point?.lat, point?.lng, banks]);

  function pick(id) { setBankId(id); setSlot(null); }
  const markers = useMemo(() => banks.map((b) => ({ id: b.id, lat: b.lat, lng: b.lng, title: b[lang] })), [banks, lang]);

  return (
    <div className="dashMain">
      <div className="dashHeader"><h1>{request ? t.requests.forRequest : t.appointment.title}</h1><p>{t.appointment.sub}</p></div>
      {request && !booking && (
        <div className={`requestNote ${locked ? 'locked' : ''}`}>
          <span className="requestNoteIcon">{locked ? <Lock size={16} /> : <Info size={16} />}</span>
          <div>
            <p className="requestNoteTitle">{locked ? t.requests.fromBank : t.requests.fromHospital} · {t.priority[request.urgency]}</p>
            <p className="requestNoteText">{locked ? (request.source === 'bank' ? t.requests.lockedNote : t.requests.lockedPatientNote) : t.requests.suggestedNote}</p>
          </div>
        </div>
      )}

      {booking ? (
        <Card>
          <div className="apptConfirm">
            <div className="apptConfirmIcon"><CheckCircle2 size={26} /></div>
            <h3>{t.appointment.confirmedTitle}</h3>
            <p className="muted">{t.appointment.confirmedSub}</p>
            <div className="apptConfirmDetails">
              <p><Building2 size={14} /> {booking.bankName}</p>
              {booking.date && <p><CalendarDays size={14} /> {booking.date}</p>}
              <p><Clock size={14} /> {booking.slot}</p>
            </div>
          </div>
        </Card>
      ) : profile && !profile.eligible ? (
        // MOH: 8 weeks between donations, max 5 per year
        <Card>
          <div className="apptConfirm">
            <div className="apptConfirmIcon waitIcon"><Clock size={26} /></div>
            <h3>{t.appointment.notEligibleTitle}</h3>
            <p className="muted">{t.appointment.notEligibleSub.replace('{date}', profile.nextEligible || '—').replace('{days}', profile.nextEligible ? Math.max(1, Math.ceil((new Date(profile.nextEligible) - new Date()) / 86400000)) : '—')}</p>
          </div>
        </Card>
      ) : (
        <>
          <Card title={t.appointment.chooseBank} action={loc && <span className={`sourcePill src-${loc.source}`}>{loc.source === 'live' ? <Navigation size={12} /> : <HomeIcon size={12} />} {loc.source === 'live' ? t.donor.srcLive : t.donor.srcFixed}</span>}>
            <div className="mapCard">
              <LeafletMap center={bank || point || banks[0]} zoom={12} markers={markers} activeId={bankId} onMarkerClick={(id) => { if (!locked) pick(id); }} live={loc?.source === 'live' ? loc.live : null} pin={loc?.source === 'fixed' ? point : null} height={240} />
            </div>
            <div className="rowList">
              {banks.map((b, i) => (
                <div key={b.id} className={`rowItem bankRow ${bankId === b.id ? 'active' : ''} ${locked ? 'lockedRow' : ''}`} onClick={() => { if (!locked) pick(b.id); }}>
                  <div><p className="rowTitle"><Building2 size={14} /> {b[lang]}</p><p className="muted"><MapPin size={12} /> {t.appointment.distanceLabel}: {b.km != null ? formatKm(b.km, lang) : b.distance?.[lang] || '—'}{i === 0 && point && banks.length > 1 && <span className="nearestTag">{t.appointment.nearest}</span>}</p></div>
                  {bankId === b.id && <Badge tone="success">{locked ? <Lock size={11} /> : null}{t.appointment.branchLabel}</Badge>}
                </div>
              ))}
            </div>
          </Card>

          {bank && (
            <Card title={t.appointment.slotsTitle}>
              {days.length > 1 && (
                <div className="dayChips">
                  {days.map((d, i) => {
                    const l = dayLabel(d.date, i);
                    const free = d.slots.filter((s) => !s.booked).length;
                    return (
                      <button key={d.date} type="button" className={`dayChip ${dayIdx === i ? 'active' : ''}`} disabled={!free} onClick={() => { setDayIdx(i); setSlot(null); }}>
                        <strong>{l.name}</strong><span>{l.date}</span>
                      </button>
                    );
                  })}
                </div>
              )}
              <div className="slotsGrid" key={day.date}>
                {day.slots.map((s) => (
                  <button key={s.time} className={`slotChip ${slot === s.time ? 'active' : ''} ${s.booked ? 'disabled' : ''}`} disabled={s.booked} onClick={() => setSlot(s.time)}>
                    {s.time}{s.booked && <span className="slotBookedTag">{t.appointment.slotBooked}</span>}
                  </button>
                ))}
              </div>
              {bookError && <p className="formError startAlign"><AlertTriangle size={13} /> {bookError}</p>}
              <button className="btn btnPrimary btnBlock" disabled={!slot || busy} onClick={confirm}>{t.appointment.confirmBtn}</button>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
