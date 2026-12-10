import { useEffect, useState } from 'react';
import { Droplet } from 'lucide-react';
import { useReveal, useCountUp } from '../../hooks.js';
import Reveal from '../../components/Reveal.jsx';
import Ambient from '../../components/Ambient.jsx';
import { DROP_PATH } from '../../data.js';
import DropGauge from '../../components/DropGauge.jsx';
import { BLOOD_TYPES } from '../../data.js';
import { api } from '../../api.js';
import './Home.css';

const PULSE_PATH = 'M0,45 L180,45 L205,45 L222,12 L242,78 L262,45 L290,45 L305,30 L318,58 L332,45 L640,45';

// Count-up stat
function Stat({ value, suffix = '', label, start }) {
  const n = useCountUp(value, start);
  return <div className="stat"><strong>{n.toLocaleString('en-US')}{suffix}</strong><span>{label}</span></div>;
}

export default function Home({ t, lang, go }) {
  // Stats from the API
  const [stats, setStats] = useState(null);
  useEffect(() => { api.stats().then(setStats).catch(() => {}); }, []);
  const donors = stats?.donors || 0;
  const response = stats?.response || 0;
  const partners = stats?.partners || 0;
  const stock = stats?.stock || BLOOD_TYPES.map((type) => ({ type, units: 0, percent: 0 }));
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const [statsRef, statsIn] = useReveal(0.4);

  function onMove(e) {
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width - 0.5) * 26;
    const y = ((e.clientY - r.top) / r.height - 0.5) * 26;
    setTilt({ x, y });
  }

  return (
    <div className="pagePublic" onMouseMove={onMove} onMouseLeave={() => setTilt({ x: 0, y: 0 })}>
      <Ambient tilt={tilt} />

      <section className="hero">
        <h1>{t.hero.words.map((w, i) => <span key={`${lang}-${i}`} style={{ animationDelay: `${0.25 + i * 0.12}s` }} className={i >= t.hero.words.length - 2 ? 'accent' : ''}>{w}</span>)}</h1>
        <p className="heroSub">{t.hero.sub}</p>
        <div className="heroCta">
          <span className="ctaWrap">
            <span className="ctaRing" aria-hidden="true" /><span className="ctaRing" aria-hidden="true" />
            <button className="btn btnPrimary btnGlow btnLg" onClick={() => go('auth', 'donor')}>{t.hero.donate} <Droplet size={16} /></button>
          </span>
        </div>

        <div className="pulseWrap">
          <svg className="pulseLine" viewBox="0 0 640 90" preserveAspectRatio="none">
            <path className="pulseTrack" d={PULSE_PATH} />
            <path className="pulsePath" d={PULSE_PATH} />
            <circle r="4.5" className="pulseDot">
              <animateMotion dur="3.6s" repeatCount="indefinite" path={PULSE_PATH} keyPoints="0;1;1" keyTimes="0;0.55;1" calcMode="spline" keySplines=".42 0 .58 1;0 0 1 1" />
            </circle>
          </svg>
          <svg className="pulseDrop" width="22" height="22" viewBox="0 0 24 24" fill="var(--primary)"><path d={DROP_PATH} /></svg>
        </div>

        <div className={`stats stagger ${statsIn ? 'in' : ''}`} ref={statsRef}>
          <Stat value={donors} label={t.stats.donors} start={statsIn} />
          <Stat value={response} suffix="%" label={t.stats.response} start={statsIn} />
          <Stat value={partners} label={t.stats.partners} start={statsIn} />
        </div>
      </section>

      <div className="tint">
        <Reveal className="section">
          <h2 className="sectionTitle">{t.needs.title}</h2>
          <p className="sectionNote">{t.needs.note}</p>
          <Reveal className="gaugeRow" stagger>
            {/* National stock = available / target across all banks */}
            {stock.map((b) => (
              <div className="bloodCard" key={b.type}>
                <DropGauge percent={b.percent} label={b.type} low={b.percent < 30} sub={`${b.units} ${t.needs.units}`} />
              </div>
            ))}
          </Reveal>
        </Reveal>
      </div>

      <footer className="siteFooter">{t.footer}</footer>
    </div>
  );
}
