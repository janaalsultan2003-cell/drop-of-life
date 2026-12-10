import { useEffect, useState } from 'react';
import { Check, X, Clock, Pencil, CalendarClock, UserCheck, UserX, BellRing, CalendarDays } from 'lucide-react';
import Card from '../../components/Card.jsx';
import StatTile from '../../components/StatTile.jsx';
import { TypeTag, Segmented } from '../../components/Controls.jsx';
import { RestockCallsList } from './RestockCalls.jsx';
import { formatDate } from '../../utils.js';

// Appointment slot length (minutes)
export const SLOT_MINUTES = 30;

const toMinutes = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

// Status by local time: waiting -> due -> no-show
// 'Donated' allowed all day; 'no-show' only after the slot starts
function autoStatus(appt, nowMin) {
  if (appt.status) return appt.status;
  const start = toMinutes(appt.time);
  if (nowMin < start) return 'waiting';
  if (nowMin < start + SLOT_MINUTES) return 'due';
  return 'noShow';
}

export default function BankAppointments({ t, lang, appointments, upcoming, setStatus, loadCalls }) {
  const b = t.bank;
  const [tab, setTab] = useState('today');
  const [editing, setEditing] = useState(null);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const id = setInterval(() => setNow(new Date()), 15000); return () => clearInterval(id); }, []);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const rows = appointments.map((a) => ({ ...a, shown: autoStatus(a, nowMin), auto: !a.status }));
  const count = (s) => rows.filter((r) => r.shown === s).length;
  const labels = { waiting: b.waiting, due: b.due, donated: b.donated, noShow: b.noShow };
  const pillIcon = { waiting: Clock, due: BellRing, donated: Check, noShow: X };

  function mark(id, status) { setStatus(id, status); setEditing(null); }

  return (
    <div className="dashMain dashWide">
      <div className="dashHeader dashHeaderRow">
        <div><h1>{b.apptTitle}</h1><p>{b.apptSub}</p></div>
        <Segmented value={tab} onChange={setTab} options={[{ id: 'today', label: b.todayTab }, { id: 'upcoming', label: b.upcomingTab }, ...(loadCalls ? [{ id: 'calls', label: b.callsTab }] : [])]} />
      </div>

      {tab === 'today' ? (
        <>
          <div className="tileRow">
            <StatTile icon={CalendarClock} label={b.waiting} value={count('waiting') + count('due')} tone="warning" />
            <StatTile icon={UserCheck} label={b.donated} value={count('donated')} tone="success" />
            <StatTile icon={UserX} label={b.noShow} value={count('noShow')} tone="danger" />
          </div>
          <Card>
            {rows.length === 0 ? <p className="emptyState">{b.noAppts}</p> : (
              <div className="rowList">
                {rows.map((r) => {
                  const Icon = pillIcon[r.shown];
                  const canDonate = r.shown !== 'donated' || editing === r.id;
                  const canNoShow = r.shown === 'due' || editing === r.id;
                  return (
                    <div key={r.id} className={`rowItem apptRow st-${r.shown}`}>
                      <span className="apptTime"><Clock size={13} /> {r.time}</span>
                      <div className="reqMain"><p className="rowTitle">{r.name}</p></div>
                      <TypeTag type={r.type} />
                      <div className="apptActions">
                        <span key={r.shown} className={`apptPill pill-${r.shown}`}>
                          <Icon size={13} /> {labels[r.shown]}{r.auto && r.shown === 'noShow' && <em className="autoTag">{b.autoNoShow}</em>}
                        </span>
                        {canDonate || canNoShow ? (
                          <>
                            {canDonate && <button className="btn btnSm apptBtn ok" onClick={() => mark(r.id, 'donated')}><Check size={14} /> {b.donated}</button>}
                            {canNoShow && <button className="btn btnSm apptBtn no" onClick={() => mark(r.id, 'noShow')}><X size={14} /> {b.noShow}</button>}
                          </>
                        ) : r.shown === 'donated' && (
                          <button className="iconAction" onClick={() => setEditing(r.id)} title={b.edit} aria-label={b.edit}><Pencil size={14} /></button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </>
      ) : tab === 'calls' ? (
        <>
          <Card><RestockCallsList t={t} lang={lang} load={loadCalls} /></Card>
        </>
      ) : (
        <Card>
          {upcoming.length === 0 ? <p className="emptyState">{b.noAppts}</p> : (
            <div className="rowList">
              {upcoming.map((u) => (
                <div key={u.id} className="rowItem apptRow upcomingRow">
                  <span className="apptDate"><CalendarDays size={13} /> {u.dayOffset === 1 ? b.tomorrow : formatDate(u.date, lang, { weekday: 'long', day: 'numeric', month: 'short' })}</span>
                  <div className="reqMain"><p className="rowTitle">{u.name}</p><p className="muted"><Clock size={12} /> <bdi>{u.time}</bdi></p></div>
                  <TypeTag type={u.type} />
                  <div className="apptActions"><span className="apptPill pill-waiting"><Clock size={13} /> {b.waiting}</span></div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
