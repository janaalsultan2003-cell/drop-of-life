import { Minus, Plus } from 'lucide-react';
import { BLOOD_TYPES } from '../data.js';
import './Controls.css';

// Blood type selector
export function BloodTypePicker({ value, onChange }) {
  return (
    <div className="chipRow chipGrid">
      {BLOOD_TYPES.map((bt) => <button type="button" key={bt} className={`chip ${value === bt ? 'active' : ''}`} onClick={() => onChange(bt)}>{bt}</button>)}
    </div>
  );
}

// Stepper
export function Stepper({ value, onChange, min = 1, max = 20 }) {
  return (
    <div className="stepper">
      <button type="button" onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min} aria-label="-"><Minus size={16} /></button>
      <span key={value} className="stepperValue">{value}</span>
      <button type="button" onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} aria-label="+"><Plus size={16} /></button>
    </div>
  );
}

// Segmented toggle
export function Segmented({ options, value, onChange }) {
  return (
    <div className="segmented" role="tablist">
      {options.map((o) => (
        <button type="button" role="tab" aria-selected={value === o.id} key={o.id} className={value === o.id ? 'active' : ''} onClick={() => onChange(o.id)}>{o.label}</button>
      ))}
    </div>
  );
}

// Blood type badge
export function TypeTag({ type }) {
  return <span className="typeTag">{type}</span>;
}
