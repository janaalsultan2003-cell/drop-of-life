import { Hospital, Building2 } from 'lucide-react';
import Badge from './Badge.jsx';
import { priorityTone } from '../utils.js';
import { distanceKm, formatKm } from '../geo/locations.js';

// Calling bank
export const banksOf = (m) => m.banks || [];

// Urgent calls matched to the donor (top 10 by matching score)
export default function MatchesList({ t, lang, onAvailable, onDecline, point, matches = [], eligible = true }) {
  if (!matches.length) return <p className="emptyState">{t.donor.noMatches}</p>;
  return (
    <div className="rowList">
      {matches.map((m) => {
        const fromBank = m.source === 'bank';
        const banks = banksOf(m);
        const km = point && banks.length ? Math.min(...banks.map((b) => distanceKm(point, b))) : null;
        return (
          <div className="rowItem" key={m.id}>
            <div>
              <p className="rowTitle">
                {fromBank ? <Building2 size={14} /> : <Hospital size={14} />}
                {fromBank ? t.requests.fromBank : t.requests.fromHospital}
              </p>
              <p className="muted">{fromBank ? t.requests.restock : t.requests.patientNeed} · {banks[0]?.[lang]} · {km != null ? formatKm(km, lang) : m.distance?.[lang] || '—'}</p>
            </div>
            <div className="rowActions">
              <Badge tone={priorityTone(m.urgency)}>{t.priority[m.urgency]}</Badge>
              {m.accepted && <Badge tone="success">{t.donor.acceptedNotBooked}</Badge>}
              <button className="btn btnSm btnPrimary" disabled={!eligible} title={eligible ? undefined : t.appointment.notEligibleTitle} onClick={() => onAvailable(m)}>
                {m.accepted ? t.donor.continueBooking : t.donor.available}
              </button>
              {onDecline && <button className="btn btnSm btnGhost" onClick={() => onDecline(m)}>{t.donor.cantDonate}</button>}
            </div>
          </div>
        );
      })}
    </div>
  );
}
