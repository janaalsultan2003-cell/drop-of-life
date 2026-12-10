import { useScroll } from '../hooks.js';

// Scroll progress bar
export default function ScrollProgress() {
  const { progress } = useScroll();
  return <div className="scrollProgress" style={{ transform: `scaleX(${progress})` }} aria-hidden="true" />;
}
