import { useEffect, useState } from 'react';
import { Users, CalendarDays, Clock, AlertTriangle, RefreshCw, Zap, Hand, CheckCircle2, Repeat, Package, Hospital } from 'lucide-react';
import Badge from '../../components/Badge.jsx';
import Modal from '../../components/Modal.jsx';
import { TypeTag, Segmented } from '../../components/Controls.jsx';
import { locale } from '../../utils.js';
import { RESPONSE_TONE } from '../../data.js';

const REFRESH_MS = 5000;   // Refresh interval (ms)

const fmtTime = (iso, lang) => new Date(iso).toLocaleString(locale(lang),
  { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

// Fetch and poll restock calls
export function useRestockCalls(load, params, every = REFRESH_MS) {
  const [calls, setCalls] = useState(null);
  const key = JSON.stringify(params);
  useEffect(() => {
    if (!load) return undefined;
    let alive = true;
    const run = () => load(params).then((d) => alive && setCalls(d)).catch(() => {});
    run();
    const id = setInterval(run, every);
    return () => { alive = false; clearInterval(id); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return calls;
}

// Notified donors table
export function CallDonors({ t, donors }) {
  const b = t.bank;
  const waves = donors.some((d) => d.wave > 1);
  return (
    <div className="tableWrap">
      <table className="table">
        <thead><tr>{waves && <th>{b.waveCol}</th>}<th>{b.donorCol}</th><th>{b.type}</th><th>{b.distanceCol}</th><th>{b.replyCol}</th><th>{b.apptCol}</th></tr></thead>
        <tbody>
          {donors.map((d, i) => (
            <tr key={i}>
              {waves && <td className="mono">{d.wave}</td>}
              <td>{d.name}</td>
              <td><TypeTag type={d.type} /></td>
              <td className="mono">{d.km} {b.km}</td>
              <td><Badge tone={RESPONSE_TONE[d.response]}>{b.response[d.response]}</Badge></td>
              <td className="mono">{d.appt ? <span className="apptMini"><CalendarDays size={12} /> {d.appt.date} · {d.appt.time}</span> : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const summary = (b, donors) => {
  const ok = donors.filter((d) => d.response === 'accepted').length;
  const booked = donors.filter((d) => d.appt).length;
  return b.callSummary.replace('{n}', donors.length).replace('{a}', ok).replace('{b}', booked);
};

// Call status
export function CallStatus({ t, lang, call, children }) {
  const b = t.bank;
  if (!call?.callId) return null;
  const covered = call.status === 'covered';
  return (
    <div className="callStatus">
      {children}
      <Badge tone={call.source === 'auto' ? 'warning' : 'neutral'}>{call.source === 'auto' ? <Zap size={12} /> : <Hand size={12} />} {b.callSource[call.source]}</Badge>
      <Badge tone={covered ? 'success' : 'danger'}>{covered && <CheckCircle2 size={12} />} {b.callProgress.replace('{a}', call.accepted).replace('{n}', call.needed)}</Badge>
      {call.waves > 1 && <span className="muted"><Repeat size={12} /> {b.callWaves.replace('{n}', call.waves)}</span>}
    </div>
  );
}

// Live restock call modal
export function RestockModal({ t, lang, type, result, load, onClose }) {
  const b = t.bank;
  // By call ID, else active/latest call for the type
  const calls = useRestockCalls(load, result?.callId ? { call: result.callId } : { type });
  const call = calls?.[0];
  return (
    <Modal size="lg" title={`${b.restockModalTitle} · ${type}`} onClose={onClose}
      footer={<div className="modalActions"><button className="btn btnGhost btnSm" onClick={onClose}>{t.hospital.close}</button></div>}>
      {result?.reason === 'active' && <p className="mapHint"><RefreshCw size={12} /> {b.callActive}</p>}
      {result?.reason === 'recent' && <p className="safetyNote"><AlertTriangle size={12} /> {b.allContacted}</p>}
      {result?.called === 0 && result?.reason !== 'recent' && <p className="safetyNote"><AlertTriangle size={12} /> {b.noDonors}</p>}
      {result?.called === -1 && <p className="safetyNote"><AlertTriangle size={12} /> {b.actFailed}</p>}
      {call ? (
        <>
          <CallStatus t={t} lang={lang} call={call} />
          <div className="callHead">
            <p className="sectionLabel"><Users size={12} /> {summary(b, call.donors)}</p>
            <span className="liveTag"><RefreshCw size={11} /> {b.liveUpdate}</span>
          </div>
          {call.donors.length > 0 && <CallDonors t={t} donors={call.donors} />}
        </>
      ) : calls && <p className="emptyState">{b.noCallsYet}</p>}
      {!calls && <p className="muted">…</p>}
      {call && <p className="muted callTime"><Clock size={12} /> {b.calledAt}: {fmtTime(call.at, lang)}</p>}
    </Modal>
  );
}

// Calls tab: restock and hospital request calls
export function RestockCallsList({ t, lang, load }) {
  const b = t.bank;
  const [kind, setKind] = useState('all');
  const all = useRestockCalls(load, { all: 1 }, 20000);
  const calls = all?.filter((c) => kind === 'all' || c.kind === kind);
  return (
    <>
      <Segmented value={kind} onChange={setKind} options={['all', 'stock', 'request'].map((id) => ({ id, label: b.callFilter[id] }))} />
      {!calls ? <p className="muted">…</p> : !calls.length ? <p className="emptyState">{b.noCalls}</p> : (
        <div className="callList">
          {calls.map((c) => (
            <div key={`${c.kind}-${c.id}`} className="callGroup">
              <div className="callHead">
                <TypeTag type={c.type} />
                <div className="reqMain">
                  <p className="rowTitle">{summary(b, c.donors)}</p>
                  <p className="muted"><Clock size={12} /> {fmtTime(c.at, lang)}</p>
                </div>
              </div>
              {c.kind === 'request' ? (
                <div className="callStatus">
                  <Badge tone="danger"><Hospital size={12} /> {b.kindRequest} · {c.requestId}</Badge>
                  <Badge tone="neutral">{c.hospital} · {c.units} {t.hospital.units} · {t.priority[c.urgency]}</Badge>
                </div>
              ) : (
                <CallStatus t={t} lang={lang} call={c}><Badge tone="warning"><Package size={12} /> {b.kindStock}</Badge></CallStatus>
              )}
              {c.donors.length > 0 && <CallDonors t={t} donors={c.donors} />}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
