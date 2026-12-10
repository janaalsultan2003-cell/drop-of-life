import { useState } from 'react';
import { Hospital, Clock, AlertTriangle, CheckCircle2, PackageCheck, Send, Users, Hash, ChevronLeft, ChevronRight, Check, Timer } from 'lucide-react';
import Card from '../../components/Card.jsx';
import Badge from '../../components/Badge.jsx';
import Modal from '../../components/Modal.jsx';
import { TypeTag, Segmented } from '../../components/Controls.jsx';
import { priorityTone, ltr } from '../../utils.js';
import { RESPONSE_TONE } from '../../data.js';
import { statusTone } from '../Hospital/requestUtils.js';

const WAITING = ['sent', 'searching', 'donorCall'];
// Pending = not yet received by the hospital
const PENDING = [...WAITING, 'reserved', 'preparing', 'onTheWay'];
// Steps completed per status
const ORDER = { sent: 1, searching: 1, donorCall: 1, reserved: 2, preparing: 3, onTheWay: 4, received: 5, transfused: 5 };
// Next bank action
const ACTION = { reserved: ['prepare', PackageCheck], preparing: ['dispatch', Send] };
// Donor calls allowed until the request is received
const CALLABLE = [...WAITING, 'reserved', 'preparing', 'onTheWay'];
const SOON_DAYS = 7;   // Expires within a week

const daysLeft = (d) => Math.round((new Date(`${d}T00:00:00`) - new Date(new Date().toDateString())) / 86400000);

// Incoming hospital requests
export default function BankRequests({ t, lang, rows: all, onAdvance, onCallDonors }) {
  const b = t.bank;
  const [filter, setFilter] = useState('all');
  const [openId, setOpenId] = useState(null);
  const rows = all.filter((r) => filter === 'all' || (filter === 'pending' ? PENDING.includes(r.status) : r.urgency === filter));
  const open = all.find((r) => r.id === openId);
  const pendingCount = all.filter((r) => PENDING.includes(r.status)).length;
  const Chevron = lang === 'ar' ? ChevronLeft : ChevronRight;

  return (
    <div className="dashMain dashWide">
      <div className="dashHeader"><h1>{b.requestsTitle}</h1><p className="muted">{b.requestsSub}</p></div>
      <div className="filterRow">
        <Segmented value={filter} onChange={setFilter} options={[
          { id: 'all', label: b.all },
          { id: 'veryUrgent', label: t.priority.veryUrgent },
          { id: 'urgent', label: t.priority.urgent },
          { id: 'pending', label: `${b.pendingFilter}${pendingCount ? ` (${pendingCount})` : ''}` },
        ]} />
      </div>
      <Card>
        <div className="reqHead" aria-hidden="true">
          <span>{b.type}</span><span>{b.hospital}</span><span>{b.unitsCol}</span><span>{b.priorityLabel}</span><span>{b.status}</span><span />
        </div>
        <div className="rowList" key={filter}>
          {rows.map((r) => {
            const waiting = WAITING.includes(r.status);
            return (
              <button key={r.id} type="button" className={`rowItem reqRow ${r.urgency === 'veryUrgent' ? 'isVeryUrgent' : ''}`} onClick={() => setOpenId(r.id)}>
                <TypeTag type={r.type} />
                <span className="reqMain">
                  <span className="rowTitle">{r.hospital[lang]}</span>
                  <span className="muted"><Clock size={12} /> {r.date ? `${r.date} · ` : ''}{r.time} · {r.id}</span>
                </span>
                <span className="reqUnits"><strong>{r.units}</strong> {b.units}</span>
                <span><Badge tone={priorityTone(r.urgency)}>{t.priority[r.urgency]}</Badge></span>
                <span className="reqStatusCell">
                  <Badge tone={statusTone(r.status)}>{waiting && onAdvance ? b.awaiting : t.status[r.status]}</Badge>
                  <span className="trackDots">{[1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= (ORDER[r.status] || 0) ? 'on' : ''} />)}</span>
                </span>
                <span className="reqOpen">{b.details} <Chevron size={15} /></span>
              </button>
            );
          })}
          {rows.length === 0 && <p className="emptyState">{b.noRequests}</p>}
        </div>
      </Card>
      {open && <RequestDetails t={t} lang={lang} r={open} onAdvance={open.otherBank ? null : onAdvance}
        onCallDonors={onCallDonors && !open.otherBank && CALLABLE.includes(open.status) && !(open.donors || []).length ? onCallDonors : null} onClose={() => setOpenId(null)} />}
    </div>
  );
}

// Request details: steps, reserved units, donor calls
function RequestDetails({ t, lang, r, onAdvance, onCallDonors, onClose }) {
  const b = t.bank;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [calling, setCalling] = useState(false);
  const [result, setResult] = useState(null);
  const donors = r.donors || [];
  const ok = donors.filter((d) => d.response === 'accepted').length;
  const done = ORDER[r.status] || 0;
  const waiting = WAITING.includes(r.status);
  const action = onAdvance && ACTION[r.status];
  const ActionIcon = action?.[1];
  const units = [...(r.unitIds || [])].sort((x, y) => x.expiry.localeCompare(y.expiry));
  const soon = units.filter((u) => daysLeft(u.expiry) <= SOON_DAYS).length;

  async function advance() {
    setBusy(true); setFailed(false);
    try { await onAdvance(r); } catch { setFailed(true); }
    setBusy(false);
  }
  async function call() {
    setCalling(true);
    try { setResult(await onCallDonors(r)); } catch (e) { setResult(e.message === 'alreadyCalled' ? -2 : -1); }
    setCalling(false);
  }

  const steps = [
    { title: b.step.received, sub: `${r.date || ''} ${r.time}`.trim() },
    { title: b.step.reserve, sub: waiting ? b.step.reserveWait.replace('{a}', r.available ?? '—').replace('{n}', r.units) : b.step.reserveDone.replace('{n}', units.length || r.units) },
    { title: b.step.prepare, sub: b.step.prepareSub },
    { title: b.step.dispatch, sub: b.step.dispatchSub },
    { title: b.step.arrived, sub: b.step.arrivedSub },
  ];

  return (
    <Modal size="lg" title={`${b.reqDetailsTitle} · ${r.id}`} onClose={onClose} footer={
      <div className="modalActions"><button className="btn btnGhost btnSm" onClick={onClose}>{t.hospital.close}</button></div>
    }>
      {/* Summary */}
      <div className="reqSummary">
        <TypeTag type={r.type} />
        <div className="reqSummaryMain">
          <p className="rowTitle"><Hospital size={14} /> {r.hospital[lang]}</p>
          <p className="muted"><Clock size={12} /> {r.date ? `${r.date} · ` : ''}{r.time}</p>
        </div>
        <div className="reqSummaryFacts">
          <span><small>{b.unitsCol}</small><strong>{r.units}</strong></span>
          <span><small>{b.priorityLabel}</small><Badge tone={priorityTone(r.urgency)}>{t.priority[r.urgency]}</Badge></span>
        </div>
      </div>
      {r.belowSafety && <p className="safetyNote"><AlertTriangle size={12} /> {b.belowSafety}</p>}
      {r.otherBank && <p className="mapHint"><Hospital size={12} /> {b.otherBank}</p>}

      {/* Steps */}
      <p className="sectionLabel">{b.stepsTitle}</p>
      <ol className="stepList">
        {steps.map((s, i) => {
          const n = i + 1;
          const state = n <= done ? 'done' : n === done + 1 ? 'current' : 'todo';
          return (
            <li key={i} className={`step is-${state}`}>
              <span className="stepBox">{state === 'done' && <Check size={13} strokeWidth={3} />}</span>
              <div className="stepText">
                <p className="stepTitle">{s.title}</p>
                <p className="muted">{s.sub}</p>
                {state === 'current' && action && ((i === 2 && r.status === 'reserved') || (i === 3 && r.status === 'preparing')) && (
                  <button className="btn btnPrimary btnSm stepBtn" disabled={busy} onClick={advance}><ActionIcon size={14} /> {b.act[action[0]]}</button>
                )}
                {state === 'current' && i === 1 && waiting && <p className="stepHint"><AlertTriangle size={12} /> {b.step.reserveHint}</p>}
              </div>
            </li>
          );
        })}
      </ol>
      {failed && <p className="safetyNote"><AlertTriangle size={12} /> {b.actFailed}</p>}

      {/* Reserved units */}
      {units.length > 0 && (
        <>
          <p className="sectionLabel"><Hash size={12} /> {b.unitIdsTitle} · {b.unitIdsHint}</p>
          {soon > 0 && <p className="expNote"><Timer size={13} /> {b.soonNote.replace('{n}', soon)}</p>}
          <div className="unitIdList">
            {units.map((u) => {
              const d = daysLeft(u.expiry);
              return (
                <span key={u.id} className={`unitId ${u.type !== r.type ? 'isCompat' : ''} ${d <= SOON_DAYS ? 'isSoon' : ''}`}>
                  <strong className="mono">#{u.id}</strong>
                  {u.type !== r.type && <small className="compatTag">{b.compatible}: {ltr(u.type)}</small>}
                  <small>{b.expiryCol}: {u.expiry}</small>
                  {d <= SOON_DAYS && <small className="soonTag">{b.expiresIn} {d} {d === 1 ? b.day : b.days}</small>}
                </span>
              );
            })}
          </div>
        </>
      )}

      {/* Donor calls */}
      {(onCallDonors || donors.length > 0) && (
        <div className="callBox">
          <div className="callBoxHead">
            <p className="sectionLabel"><Users size={12} /> {b.callTitle}</p>
            {onCallDonors && <button className="btn btnPrimary btnSm" disabled={calling || result > 0} onClick={call}><Users size={14} /> {b.callDonors}</button>}
          </div>
          {onCallDonors && !donors.length && <p className="mapHint">{b.callBasis.replace('{n}', r.callCount || 10)}</p>}
          {result === -2 && <p className="safetyNote"><AlertTriangle size={12} /> {b.alreadyCalled}</p>}
          {result === 0 && <p className="safetyNote"><AlertTriangle size={12} /> {b.noDonorsCall}</p>}
          {result > 0 && <p className="savedNote"><CheckCircle2 size={14} /> {b.called.replace('{n}', result)}</p>}
          {result === -1 && <p className="safetyNote"><AlertTriangle size={12} /> {b.actFailed}</p>}
          {donors.length > 0 ? (
            <>
              <p className="matchedHead">{b.matchedTitle.replace('{ok}', ok).replace('{n}', donors.length)}</p>
              <div className="tableWrap">
                <table className="table">
                  <thead><tr><th>{b.donorCol}</th><th>{b.type}</th><th>{b.distanceCol}</th><th>{b.score}</th><th>{b.replyCol}</th></tr></thead>
                  <tbody>
                    {donors.map((d, i) => (
                      <tr key={i}>
                        <td>{d.name}</td><td><TypeTag type={d.type} /></td><td className="mono">{d.km} {b.km}</td><td className="mono">{d.score.toFixed(2)}</td>
                        <td><Badge tone={RESPONSE_TONE[d.response]}>{b.response[d.response]}</Badge></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}
        </div>
      )}
    </Modal>
  );
}
