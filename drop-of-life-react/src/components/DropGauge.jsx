import { useEffect, useMemo, useState } from 'react';
import { useReveal } from '../hooks.js';
import './DropGauge.css';

const DROP = 'M50 6 C50 6 84 46 84 68 C84 87 68.5 94 50 94 C31.5 94 16 87 16 68 C16 46 50 6 50 6 Z';
// Seamless wave path (period 50)
const WAVE = 'M0 4 Q12.5 0 25 4 T50 4 T75 4 T100 4 T125 4 T150 4 T175 4 T200 4 V120 H0 Z';

// Colors by stock status
const TONES = {
  brand: [['15%', '#7FB1A9'], ['60%', '#2A4E4B'], ['100%', '#9C3247']],
  excellent: [['15%', '#7CCB9F'], ['100%', '#2F7D5A']],
  good: [['15%', '#8FBDB6'], ['100%', '#2A4E4B']],
  low: [['15%', '#EDBB73'], ['100%', '#B4711E']],
  critical: [['15%', '#DB7489'], ['100%', '#7A2739']],
};

export default function DropGauge({ percent, label, sub, size = 82, low: lowProp, tone = 'brand' }) {
  const [ref, inView] = useReveal(0.3);
  const [animated, setAnimated] = useState(0);
  const uid = useMemo(() => `${label}-${Math.random().toString(36).slice(2, 8)}`, [label]);
  const clipId = `clip-${uid}`;
  const gradId = `grad-${uid}`;
  // Fill when visible
  useEffect(() => {
    if (!inView) return;
    const t = setTimeout(() => setAnimated(percent), 150);
    return () => clearTimeout(t);
  }, [percent, inView]);
  const low = lowProp ?? percent < 30;
  // Liquid level within the drop shape (y: 94 -> 12)
  const level = 94 - (animated / 100) * 82;
  const fill = low && tone === 'brand' ? 'var(--primary)' : `url(#${gradId})`;

  return (
    <div className={`dg ${inView ? 'in' : ''}`} ref={ref}>
      <svg viewBox="0 0 100 100" width={size} height={size} className="dgSvg">
        <defs>
          <clipPath id={clipId}><path d={DROP} /></clipPath>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="100" gradientUnits="userSpaceOnUse">
            {TONES[tone].map(([o, c]) => <stop key={o} offset={o} stopColor={c} />)}
          </linearGradient>
        </defs>
        <path className="dgOutline" d={DROP} />
        <g clipPath={`url(#${clipId})`}>
          <g className="dgLevel" style={{ transform: `translateY(${level}px)` }}>
            <path className="dgWave dgWaveBack" d={WAVE} fill={fill} />
            <path className="dgWave dgWaveFront" d={WAVE} fill={fill} />
          </g>
          <ellipse className="dgShine" cx="36" cy="58" rx="5" ry="11" />
        </g>
      </svg>
      <div className="dgLabel">{label}</div>
      {sub && <div className={`dgSub ${low ? 'low' : ''}`}>{sub}</div>}
    </div>
  );
}
