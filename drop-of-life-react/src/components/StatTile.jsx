import { useCountUp } from '../hooks.js';

// Stat tile with count-up
export default function StatTile({ icon: Icon, label, value, suffix = '', tone = 'teal', highlight = false }) {
  const n = useCountUp(value);
  return (
    <div className={`statTile tone-${tone} ${highlight ? 'highlight' : ''}`}>
      <span className="statIcon"><Icon size={19} /></span>
      <div>
        <strong>{n.toLocaleString('en-US')}{suffix}</strong>
        <span>{label}</span>
      </div>
    </div>
  );
}
