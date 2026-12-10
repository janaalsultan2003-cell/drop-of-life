import { useState } from 'react';

const W = 640, H = 220, PAD = { top: 16, right: 12, bottom: 28, left: 34 };

// Bar chart of fulfilled requests
export default function DonationsChart({ labels, values, unit }) {
  const [hover, setHover] = useState(null);
  const max = Math.max(...values);
  const step = niceStep(max);
  const top = Math.ceil(max / step) * step || 1;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const slot = innerW / values.length;
  const barW = Math.min(38, slot * 0.56);
  const y = (v) => PAD.top + innerH - (v / top) * innerH;

  return (
    <div className="chartBox" dir="ltr">
      <svg viewBox={`0 0 ${W} ${H}`} className="chartSvg" role="img" aria-label={labels.map((l, i) => `${l}: ${values[i]}`).join(', ')}>
        {ticks.map((tk) => (
          <g key={tk}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(tk)} y2={y(tk)} className="chartGrid" />
            <text x={PAD.left - 8} y={y(tk)} className="chartTick" textAnchor="end" dominantBaseline="middle">{tk}</text>
          </g>
        ))}
        {values.map((v, i) => {
          const x = PAD.left + slot * i + (slot - barW) / 2;
          const h = Math.max(0, y(0) - y(v));
          return (
            <g key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              {/* Larger hover target */}
              <rect x={PAD.left + slot * i} y={PAD.top} width={slot} height={innerH} fill="transparent" />
              <path className={`chartBar ${hover === i ? 'on' : ''}`} style={{ animationDelay: `${i * 0.05}s` }} d={roundTop(x, y(v), barW, h, 4)} />
              <text x={x + barW / 2} y={H - 8} className="chartTick" textAnchor="middle">{labels[i]}</text>
            </g>
          );
        })}
      </svg>
      {hover !== null && (
        <div className="chartTip" style={{ left: `${((PAD.left + slot * hover + slot / 2) / W) * 100}%`, top: `${(y(values[hover]) / H) * 100}%` }}>
          <strong>{values[hover]}</strong> {unit}<span>{labels[hover]}</span>
        </div>
      )}
    </div>
  );
}

function niceStep(max) {
  const raw = max / 4;
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  return [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) || mag;
}

// Bar with rounded top
function roundTop(x, y, w, h, r) {
  const rr = Math.min(r, h, w / 2);
  return `M${x},${y + h} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h} Z`;
}
