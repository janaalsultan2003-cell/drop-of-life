import { useState } from 'react';
import { Check, Building2, HeartPulse, PackageCheck } from 'lucide-react';
import Modal from '../../components/Modal.jsx';
import Badge from '../../components/Badge.jsx';
import { TypeTag } from '../../components/Controls.jsx';
import { priorityTone } from '../../utils.js';
import { stepsFor, formatTime } from './requestUtils.js';

// Request tracking modal
export default function RequestTracker({ t, lang, req, onClose, onConfirmReceived, onConfirmTransfusion }) {
  const h = t.hospital;
  const [busy, setBusy] = useState(false);
  const run = (fn) => async () => { setBusy(true); try { await fn(req.id); } finally { setBusy(false); } };
  const steps = stepsFor(req);
  const current = steps.indexOf(req.status);

  return (
    <Modal title={`${h.trackTitle} · ${req.id}`} onClose={onClose} footer={<button className="btn btnGhost" onClick={onClose}>{h.close}</button>}>
      <div className="trackSummary">
        <TypeTag type={req.type} />
        <div>
          <p className="rowTitle">{req.patient}</p>
          <p className="muted">{req.mrn && <>{h.mrn}: {req.mrn} · </>}{req.units} {h.units} · {h.created}: {formatTime(req.createdAt, lang)}</p>
        </div>
        <Badge tone={priorityTone(req.urgency)}>{t.priority[req.urgency]}</Badge>
      </div>

      <ol className="tracker" style={{ '--steps': steps.length }}>
        {steps.map((s, i) => {
          // Final stage counts as complete
          const finished = current === steps.length - 1;
          const state = i < current || (finished && i === current) ? 'done' : i === current ? 'current' : 'todo';
          return (
            <li key={s} className={`trackStep ${state}`} style={{ animationDelay: `${0.08 * i + 0.15}s` }}>
              <span className="trackDot">{state === 'done' ? <Check size={13} strokeWidth={3} /> : i + 1}</span>
              <div className="trackText">
                <strong>{t.status[s]}</strong>
                {s === 'donorCall' && state !== 'todo' && <span>{h.donorCallNote}</span>}
              </div>
            </li>
          );
        })}
      </ol>

      {req.bank && (
        <div className="trackBanks">
          <p className="fieldLabel">{h.suppliedBy}</p>
          <p className="trackBank"><Building2 size={14} /> {req.bankName}</p>
        </div>
      )}

      {/* In transit: confirm receipt */}
      {req.status === 'onTheWay' && onConfirmReceived && (
        <div className="transfuseBox">
          <p>{h.receivedHint}</p>
          <button className="btn btnBlock btnPrimary" disabled={busy} onClick={run(onConfirmReceived)}><PackageCheck size={16} /> {h.confirmReceived}</button>
        </div>
      )}
      {/* Received: confirm transfusion */}
      {req.status === 'received' && onConfirmTransfusion && (
        <div className="transfuseBox">
          <p>{h.transfusionHint}</p>
          <button className="btn btnBlock transfuseBtn" disabled={busy} onClick={run(onConfirmTransfusion)}><HeartPulse size={16} /> {h.confirmTransfusion}</button>
        </div>
      )}
      {req.status === 'transfused' && req.transfusedAt && (
        <p className="transfusedNote"><HeartPulse size={15} /> {h.transfusedAt}: {formatTime(req.transfusedAt, lang)}</p>
      )}
    </Modal>
  );
}
