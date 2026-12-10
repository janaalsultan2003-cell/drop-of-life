import './Ambient.css';
import { DROP_PATH } from '../data.js';


// Animated background (home and auth pages)
export default function Ambient({ tilt = { x: 0, y: 0 }, drops = [8, 20, 34, 50, 64, 76, 90] }) {
  return (
    <div className="ambient" aria-hidden="true">
      <div className="blobLayer" style={{ transform: `translate(${tilt.x}px, ${tilt.y}px)` }}>
        <div className="blob blob1" /><div className="blob blob2" /><div className="blob blob3" />
      </div>
      {drops.map((left, i) => (
        <svg key={i} className="dropFloat" style={{ left: `${left}%`, width: 9 + (i % 3) * 4, animationDuration: `${11 + (i % 4) * 2.5}s`, animationDelay: `${i * 1.3}s` }} viewBox="0 0 24 24" fill={i % 2 ? 'var(--teal)' : 'var(--primary)'}>
          <path d={DROP_PATH} />
        </svg>
      ))}
    </div>
  );
}
