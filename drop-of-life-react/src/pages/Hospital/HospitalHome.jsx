import { useState } from 'react';
import { Plus, Activity, AlertTriangle, PackageCheck, ChevronLeft, ChevronRight } from 'lucide-react';
import Card from '../../components/Card.jsx';
import Badge from '../../components/Badge.jsx';
import StatTile from '../../components/StatTile.jsx';
import { TypeTag } from '../../components/Controls.jsx';
import { priorityTone } from '../../utils.js';
import RequestTracker from './RequestTracker.jsx';
import { progressOf, statusTone } from './requestUtils.js';

export default function HospitalHome({ t, lang, hospitalName, requests, receivedThisMonth, onNewRequest, initialOpen = null, onTrackDone, onConfirmReceived, onConfirmTransfusion, allRequests }) {
  const h = t.hospital;
  const [openId, setOpenId] = useState(initialOpen);
  // Search all requests so the modal stays open after completion
  const open = (allRequests || requests).find((r) => r.id === openId);
  const Chevron = lang === 'ar' ? ChevronLeft : ChevronRight;

  return (
    <div className="dashMain">
      <div className="dashHeader dashHeaderRow">
        <div><h1>{h.welcome} {hospitalName[lang]}</h1></div>
        <button className="btn btnPrimary" onClick={onNewRequest}><Plus size={16} /> {h.newRequest}</button>
      </div>

      <div className="tileRow">
        <StatTile icon={Activity} label={h.active} value={requests.length} />
        <StatTile icon={AlertTriangle} label={h.veryUrgent} value={requests.filter((r) => r.urgency === 'veryUrgent').length} tone="danger" />
        <StatTile icon={PackageCheck} label={h.receivedMonth} value={receivedThisMonth} tone="success" />
      </div>

      <Card title={h.currentTitle} action={<span className="muted">{h.clickHint}</span>}>
        {requests.length === 0 ? <p className="emptyState">{h.empty}</p> : (
          <div className="rowList">
            {requests.map((r) => (
              <button type="button" key={r.id} className="rowItem reqRow" onClick={() => setOpenId(r.id)}>
                <TypeTag type={r.type} />
                <div className="reqMain">
                  <p className="rowTitle">{r.patient}</p>
                  <p className="muted">{r.id} · {r.mrn} · {r.units} {h.units}</p>
                </div>
                <div className="reqStatus">
                  <div className="reqStatusTop">
                    <Badge tone={priorityTone(r.urgency)}>{t.priority[r.urgency]}</Badge>
                    <Badge tone={statusTone(r.status)}>{t.status[r.status]}</Badge>
                  </div>
                  <div className="miniProgress"><span style={{ transform: `scaleX(${progressOf(r)})` }} /></div>
                </div>
                <Chevron size={18} className="reqChevron" />
              </button>
            ))}
          </div>
        )}
      </Card>

      {open && <RequestTracker t={t} lang={lang} req={open} onConfirmReceived={onConfirmReceived} onConfirmTransfusion={onConfirmTransfusion} onClose={() => { setOpenId(null); onTrackDone?.(); }} />}
    </div>
  );
}
