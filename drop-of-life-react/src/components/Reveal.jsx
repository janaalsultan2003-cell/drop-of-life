import { useReveal } from '../hooks.js';

// Fade in on scroll
// stagger: reveal children one by one
export default function Reveal({ children, className = '', stagger = false, as: Tag = 'div' }) {
  const [ref, inView] = useReveal();
  return <Tag ref={ref} className={`reveal ${stagger ? 'stagger' : ''} ${inView ? 'in' : ''} ${className}`}>{children}</Tag>;
}
