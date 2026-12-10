import { useState } from 'react';
import { Send, CheckCircle2, AlertTriangle, Zap, Clock, Hourglass } from 'lucide-react';
import Card from '../../components/Card.jsx';
import Badge from '../../components/Badge.jsx';
import { BloodTypePicker, Stepper, TypeTag } from '../../components/Controls.jsx';
import { priorityTone, lettersOnly, isName } from '../../utils.js';

// Blood request form; the system selects the bank
export default function HospitalRequest({ t, requests, onSubmit, onTrack }) {
  const h = t.hospital;
  const [type, setType] = useState('O+');
  const [units, setUnits] = useState(2);
  const [urgency, setUrgency] = useState('urgent');
  const [patient, setPatient] = useState('');
  const [mrn, setMrn] = useState('');
  const [mrnError, setMrnError] = useState(false);
  const [nameError, setNameError] = useState(false);
  const [duplicate, setDuplicate] = useState(false);
  const [sent, setSent] = useState(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function submit(force = false) {
    const name = patient.trim();
    if (!name) { setNameError('empty'); return; }
    if (!isName(name)) { setNameError('letters'); return; }
    if (!mrn.trim()) { setMrnError(true); return; }
    // Warn on duplicate active request (same patient and type)
    if (!force && requests.some((r) => r.mrn === mrn.trim() && r.type === type && r.status !== 'transfused')) { setDuplicate(true); return; }
    setBusy(true); setFailed(false);
    try { setSent(await onSubmit({ type, units, urgency, patient: name, mrn: mrn.trim() })); } catch { setFailed(true); }
    setBusy(false);
  }

  function reset() { setSent(null); setPatient(''); setMrn(''); setUnits(2); setUrgency('urgent'); setDuplicate(false); }

  const waiting = sent && sent.status !== 'reserved' && sent.helpBanks?.length > 0;
  if (sent) {
    return (
      <div className="dashMain">
        <Card>
          <div className="apptConfirm">
            <div className="apptConfirmIcon">{waiting ? <Hourglass size={26} /> : <CheckCircle2 size={26} />}</div>
            <h3>{waiting ? h.waitingTitle : h.sentTitle}</h3>
            {sent.status === 'reserved' && sent.bankName && <p className="muted">{h.sentReserved.replace('{bank}', sent.bankName).replace('{km}', sent.km >= 1 ? ` (${sent.km} ${h.km})` : '')}</p>}
            {sent.compatible && <p className="safetyNote"><AlertTriangle size={12} /> {h.compatibleNote}</p>}
            {waiting && <p className="muted">{h.sentWaiting.replace('{banks}', (sent.helpBanks || []).join('، '))}</p>}
            {!sent.helpBanks && !sent.bankName && <p className="muted">{h.sentSub}</p>}
            <div className="apptConfirmDetails">
              <p><TypeTag type={sent.type} /> {sent.units} {h.units} · {sent.patient} ({sent.mrn})</p>
              <p><Badge tone={priorityTone(sent.urgency)}>{t.priority[sent.urgency]}</Badge> {sent.id}</p>
            </div>
            <div className="btnPair">
              <button className="btn btnPrimary" onClick={() => onTrack(sent.id)}>{h.track}</button>
              <button className="btn btnGhost" onClick={reset}>{h.another}</button>
            </div>
          </div>
        </Card>
      </div>
    );
  }

  const cases = [
    { id: 'urgent', icon: Clock, hint: h.urgentHint },
    { id: 'veryUrgent', icon: Zap, hint: h.veryUrgentHint },
  ];

  return (
    <div className="dashMain">
      <div className="dashHeader"><h1>{h.formTitle}</h1></div>
      <div className="requestLayout">
        <Card>
          <p className="fieldLabel">{h.bloodType}</p>
          <BloodTypePicker value={type} onChange={setType} />

          <p className="fieldLabel">{h.unitsLabel}</p>
          <div className="formBlock"><Stepper value={units} onChange={setUnits} /></div>

          <p className="fieldLabel">{h.caseType}</p>
          <div className="caseGrid">
            {cases.map((c) => {
              const Icon = c.icon;
              return (
                <button type="button" key={c.id} className={`caseCard case-${c.id} ${urgency === c.id ? 'active' : ''}`} onClick={() => setUrgency(c.id)}>
                  <span className="caseIcon"><Icon size={18} /></span>
                  <strong>{t.priority[c.id]}</strong>
                  <span>{c.hint}</span>
                </button>
              );
            })}
          </div>

          <label className="field">
            <span>{h.patientName}</span>
            <input type="text" value={patient} placeholder={h.patientPh} className={nameError ? 'invalid' : ''} onChange={(e) => { const v = lettersOnly(e.target.value); setNameError(v !== e.target.value ? 'letters' : false); setPatient(v); setDuplicate(false); }} />
          </label>
          {nameError && <p className="formError startAlign">{nameError === 'letters' ? h.nameLetters : h.needName}</p>}
          <label className="field">
            <span>{h.mrn}</span>
            <input type="text" inputMode="numeric" value={mrn} placeholder={h.mrnPh} className={mrnError ? 'invalid' : ''} onChange={(e) => { setMrn(e.target.value.replace(/[^0-9]/g, '')); setMrnError(false); setDuplicate(false); }} />
          </label>
          {mrnError && <p className="formError startAlign">{h.needMrn}</p>}

          {duplicate && (
            <div className="dupWarn">
              <AlertTriangle size={16} />
              <span>{h.duplicate}</span>
              <button className="btn btnSm btnGhost" onClick={() => submit(true)}>{h.sendAnyway}</button>
            </div>
          )}

          {failed && <p className="formError startAlign"><AlertTriangle size={13} /> {t.auth.serverOffline}</p>}
          <button className="btn btnPrimary btnBlock" disabled={busy} onClick={() => submit()}><Send size={15} /> {h.submit}</button>
        </Card>

        <aside className="requestPreview">
          <p className="fieldLabel">{h.summary}</p>
          <div className={`previewDrop urg-${urgency}`}>
            <svg viewBox="0 0 100 100" width="84" height="84"><path d="M50 6 C50 6 84 46 84 68 C84 87 68.5 94 50 94 C31.5 94 16 87 16 68 C16 46 50 6 50 6 Z" /></svg>
            <span key={type} className="previewType">{type}</span>
          </div>
          <p key={units} className="previewUnits"><strong>{units}</strong> {h.units}</p>
          <Badge tone={priorityTone(urgency)}>{t.priority[urgency]}</Badge>
          <p className="previewPatient">{patient.trim() || '—'}</p>
          {mrn && <p className="previewMrn">{h.mrn}: {mrn}</p>}
        </aside>
      </div>
    </div>
  );
}
