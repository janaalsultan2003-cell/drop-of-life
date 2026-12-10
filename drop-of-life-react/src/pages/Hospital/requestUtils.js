import { REQUEST_FLOW } from '../../data.js';
import { locale } from '../../utils.js';

// Displayed stages; 'awaiting units' only when no nearby bank had stock
export function stepsFor(req) {
  return REQUEST_FLOW.filter((s) => (s !== 'donorCall' || req.donorCall) && (s !== 'searching' || req.status === 'searching'));
}

export function progressOf(req) {
  const steps = stepsFor(req);
  const i = steps.indexOf(req.status);
  return i < 0 ? 0 : i / (steps.length - 1);
}

export function statusTone(status) {
  if (status === 'received' || status === 'transfused') return 'success';
  if (status === 'escalated') return 'danger';
  if (status === 'donorCall') return 'warning';
  if (status === 'sent' || status === 'searching') return 'info';
  return 'neutral';
}

export function formatTime(iso, lang) {
  const d = new Date(iso);
  return d.toLocaleString(locale(lang), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
