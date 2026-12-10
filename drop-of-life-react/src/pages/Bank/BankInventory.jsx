import { useState } from 'react';
import { Plus, TrendingDown, TrendingUp, Hourglass, CheckCircle2, AlertTriangle, CircleDot, Users, ChevronLeft, ChevronRight, BellRing } from 'lucide-react';
import Card from '../../components/Card.jsx';
import Badge from '../../components/Badge.jsx';
import Modal from '../../components/Modal.jsx';
import { BloodTypePicker, Stepper, Segmented, TypeTag } from '../../components/Controls.jsx';
import { stockStatus } from '../../data.js';
import StockDrops, { lowCount, LowBadge } from './StockDrops.jsx';
import { RestockModal, CallStatus } from './RestockCalls.jsx';
import { formatDate } from '../../utils.js';

const STATUS_TONE = { excellent: 'success', good: 'neutral', low: 'warning', critical: 'danger' };
const STATUS_ICON = { excellent: CheckCircle2, good: CircleDot, low: TrendingDown, critical: AlertTriangle };

export default function BankInventory({ t, lang, inventory, onAdd, forecasts, expiring, onRestock, loadCalls }) {
  const b = t.bank;
  const [period, setPeriod] = useState('week');
  const [adding, setAdding] = useState(false);
  const [toast, setToast] = useState(false);
  const [called, setCalled] = useState({}); // Sending state per type
  const [callOpen, setCallOpen] = useState(null); // Call modal
  const [wasteOpen, setWasteOpen] = useState(null); // Expanded type
  async function restock(type) {
    setCalled((x) => ({ ...x, [type]: 'busy' }));
    let result;
    try { result = await onRestock(type); } catch { result = { called: -1 }; }
    setCalled((x) => ({ ...x, [type]: null }));
    setCallOpen({ type, result });   // Live donor list
  }
  const forecast = forecasts[period];
  const maxDemand = Math.max(1, ...Object.values(forecast.demand));
  const note = forecasts.asOf ? b.modelNote.replace('{d}', fmtDateLong(forecasts.asOf, lang)) : b.estimate;
  const fmtDate = (iso) => formatDate(iso, lang, { day: 'numeric', month: 'short' });

  function add(data) {
    onAdd(data);
    setAdding(false);
    setToast(true);
    setTimeout(() => setToast(false), 2600);
  }

  return (
    <div className="dashMain dashWide">
      <div className="dashHeader dashHeaderRow">
        <div><h1>{b.invTitle}</h1><p>{b.invSub}</p></div>
        <button className="btn btnPrimary" onClick={() => setAdding(true)}><Plus size={16} /> {b.addUnits}</button>
      </div>

      <Card title={b.quickStock} action={<LowBadge t={t} count={lowCount(inventory)} />}>
        <StockDrops t={t} inventory={inventory} />
        <div className="stockLegend">
          <span className="fieldLabel">{b.legend}:</span>
          {['excellent', 'good', 'low', 'critical'].map((s) => <span key={s} className={`legendItem st-${s}`}><i />{t.stock[s]}</span>)}
        </div>
      </Card>

      <div className="grid2">
        <Card title={b.forecastShortage} action={<Segmented value={period} onChange={setPeriod} options={[{ id: 'week', label: b.nextWeek }, { id: 'month', label: b.nextMonth }]} />}>
          <div className="rowList" key={period}>
            {forecast.shortage.map((s) => (
              <div key={s.type} className="rowItem shortageRow">
                <TypeTag type={s.type} />
                <div className="reqMain">
                  <p className="rowTitle"><TrendingDown size={14} /> {b.inDays} {s.days} {s.days === 1 ? b.day : b.days}<span className="confTag">{b.confidence} {s.confidence}%</span></p>
                  <div className="miniProgress danger"><span style={{ transform: `scaleX(${Math.max(0.08, 1 - s.days / 30)})` }} /></div>
                  {/* Forecast is advisory; donors are only called on button press */}
                  {onRestock && !s.call && <p className="mapHint">{b.alertOnly}</p>}
                  {s.remind && <p className="safetyNote remindNote"><BellRing size={12} /> {b.remindNote.replace('{h}', forecasts.remindHours || 6)}</p>}
                  {s.call && <CallStatus t={t} lang={lang} call={s.call} />}
                  {onRestock && (
                    <div className="reqAction">
                      {s.call?.status === 'active'
                        ? <button className="btn btnGhost btnSm" onClick={() => setCallOpen({ type: s.type, result: { callId: s.call.callId } })}><Users size={13} /> {b.viewCalls}</button>
                        : <button className="btn btnPrimary btnSm" disabled={called[s.type] === 'busy'} onClick={() => restock(s.type)}><Users size={13} /> {b.callDonors}</button>}
                      {s.call?.status === 'covered' && loadCalls && <button className="donorChip" onClick={() => setCallOpen({ type: s.type, result: { callId: s.call.callId } })}><Users size={13} /> {b.viewCalls}</button>}
                    </div>
                  )}
                </div>
              </div>
            ))}
            {forecast.shortage.length === 0 && forecasts.asOf && <p className="muted"><CheckCircle2 size={14} /> {b.noShortage}</p>}
          </div>
          <p className="mapHint estimateNote">{note}</p>
        </Card>

        <Card title={b.forecastDemand} action={<span className="muted"><TrendingUp size={13} /> {period === 'week' ? b.nextWeek : b.nextMonth}</span>}>
          <div className="demandBars" key={period}>
            {Object.entries(forecast.demand).map(([type, v], i) => (
              <div key={type} className="demandRow">
                <span className="demandType">{type}</span>
                <div className="demandTrack"><span style={{ width: `${(v / maxDemand) * 100}%`, animationDelay: `${i * 0.05}s` }} /></div>
                <span className="demandVal">{v}</span>
              </div>
            ))}
          </div>
          <p className="mapHint estimateNote">{note}</p>
        </Card>
      </div>

      <div className="grid2 invBottom">
        <Card title={b.detailsTitle}>
          <div className="tableWrap">
            <table className="table">
              <thead><tr><th>{b.type}</th><th>{b.unitsCol}</th><th>{b.status}</th><th>{b.lastSupply}</th>{onRestock && <th>{b.restockCol}</th>}</tr></thead>
              <tbody>
                {inventory.map((x) => {
                  const st = stockStatus(x.units, x.target);
                  const Icon = STATUS_ICON[st];
                  return (
                    <tr key={x.type}>
                      <td><TypeTag type={x.type} /></td>
                      <td><strong key={x.units} className="unitsCell">{x.units}</strong>{x.reserved > 0 && <small className="muted reservedTag">{b.reservedN.replace('{n}', x.reserved)}</small>}</td>
                      <td><Badge tone={STATUS_TONE[st]}><Icon size={12} /> {t.stock[st]}</Badge></td>
                      <td className="mono">{x.lastSupply ? fmtDate(x.lastSupply) : '—'}</td>
                      {onRestock && (
                        // Shortage and restock outreach (last 7 days)
                        <td className="restockCell">
                          {x.gap > 0 ? <Badge tone="warning">{b.gap.replace('{n}', x.gap)}</Badge> : <Badge tone="success">{b.noGap}</Badge>}
                          <span className="muted">{b.contactStats.replace('{c}', x.contacted || 0).replace('{a}', x.accepted || 0).replace('{b}', x.booked || 0)}</span>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>

        <Card title={b.wasteTitle} action={<Hourglass size={16} className="wasteIcon" />}>
          <p className="mapHint">{b.wasteSub}</p>
          <div className="rowList">
            {expiring.map((w) => {
              const Chevron = lang === 'ar' ? ChevronLeft : ChevronRight;
              const Row = w.ids ? 'button' : 'div';
              return (
                <Row key={w.type} className={`rowItem wasteRow ${w.days <= 2 ? 'soon' : ''} ${w.ids ? 'clickable' : ''}`} onClick={w.ids ? () => setWasteOpen(w.type) : undefined}>
                  <TypeTag type={w.type} />
                  <div className="reqMain"><p className="rowTitle">{w.units} {b.units}</p></div>
                  <Badge tone={w.days <= 2 ? 'danger' : 'warning'}>{b.expiresIn} {w.days} {b.days}</Badge>
                  {w.ids && <Chevron size={16} className="muted" />}
                </Row>
              );
            })}
          </div>
        </Card>
      </div>

      {wasteOpen && <WasteUnitsModal t={t} w={expiring.find((w) => w.type === wasteOpen)} fmt={(iso) => fmtDateLong(iso, lang)} onClose={() => setWasteOpen(null)} />}
      {adding && <AddUnitsModal t={t} lang={lang} onClose={() => setAdding(false)} onAdd={add} />}
      {toast && <div className="toast"><CheckCircle2 size={16} /> {b.added}</div>}
      {callOpen && <RestockModal t={t} lang={lang} type={callOpen.type} result={callOpen.result} load={loadCalls} onClose={() => setCallOpen(null)} />}
    </div>
  );
}

// Units nearing expiry (earliest first)
function WasteUnitsModal({ t, w, fmt, onClose }) {
  const b = t.bank;
  if (!w) return null;
  return (
    <Modal size="lg" title={b.unitsListTitle.replace('{type}', w.type)} onClose={onClose} footer={<button className="btn btnGhost btnSm" onClick={onClose}>{t.hospital.close}</button>}>
      <p className="mapHint">{b.wasteSub}</p>
      <div className="tableWrap">
        <table className="table">
          <thead><tr><th>{b.unitIdCol}</th><th>{b.donatedCol}</th><th>{b.expiryCol}</th><th>{b.leftCol}</th></tr></thead>
          <tbody>
            {w.ids.map((u) => (
              <tr key={u.id}>
                <td className="mono"><strong>#{u.id}</strong></td>
                <td className="mono">{fmt(u.donated)}</td>
                <td className="mono">{fmt(u.expiry)}</td>
                <td><Badge tone={u.days <= 2 ? 'danger' : 'warning'}>{u.days} {u.days === 1 ? b.day : b.days}</Badge></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

// Add units modal
function AddUnitsModal({ t, lang, onClose, onAdd }) {
  const b = t.bank;
  const [type, setType] = useState('O+');
  const [count, setCount] = useState(1);
  const [donor, setDonor] = useState('');
  const today = new Date();
  const todayLabel = formatDate(today, lang, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <Modal title={b.addTitle} onClose={onClose} footer={<>
      <button className="btn btnGhost" onClick={onClose}>{b.cancel}</button>
      <button className="btn btnPrimary" onClick={() => onAdd({ type, count, donor: donor.trim(), date: today.toISOString().slice(0, 10) })}><Plus size={15} /> {b.add}</button>
    </>}>
      <p className="fieldLabel">{b.type}</p>
      <BloodTypePicker value={type} onChange={setType} />
      <p className="fieldLabel">{b.count}</p>
      <div className="formBlock"><Stepper value={count} onChange={setCount} max={50} /></div>
      <label className="field"><span>{b.donorName}</span><input type="text" value={donor} onChange={(e) => setDonor(e.target.value)} placeholder={b.donorNamePh} /></label>
      <div className="autoDate"><span className="fieldLabel">{b.dateAuto}</span><strong>{todayLabel}</strong><small>{b.dateAutoNote}</small></div>
    </Modal>
  );
}

const fmtDateLong = (iso, lang) => formatDate(`${iso}T00:00:00`, lang, { day: 'numeric', month: 'short', year: 'numeric' });
