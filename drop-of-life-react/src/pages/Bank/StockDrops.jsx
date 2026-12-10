import { AlertTriangle } from 'lucide-react';
import DropGauge from '../../components/DropGauge.jsx';
import { stockStatus } from '../../data.js';

// Stock drops per blood type
export default function StockDrops({ t, inventory, size = 74 }) {
  return (
    <div className="stockDrops">
      {inventory.map((b, i) => {
        const st = stockStatus(b.units, b.target);
        return (
          <div key={b.type} className={`stockDrop st-${st}`} style={{ animationDelay: `${i * 0.06}s` }}>
            <DropGauge percent={Math.min(100, (b.units / b.target) * 100)} label={b.type} tone={st} size={size} low={false} sub={`${b.units} ${t.bank.units}`} />
            <span className="stockLabel">{t.stock[st]}</span>
          </div>
        );
      })}
    </div>
  );
}

export function lowCount(inventory) {
  return inventory.filter((b) => ['low', 'critical'].includes(stockStatus(b.units, b.target))).length;
}

// Low-stock count badge
export function LowBadge({ t, count }) {
  if (!count) return null;
  return <span className="lowBadge"><AlertTriangle size={13} /> {count} {t.bank.lowCount}</span>;
}
