import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import './Modal.css';

// Modal (closes on X, Esc or backdrop click)
// Rendered via portal
export default function Modal({ title, onClose, children, footer, size = 'md' }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [onClose]);

  return createPortal(
    <div className="modalBackdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modalCard modal-${size}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modalHead">
          <h3>{title}</h3>
          <button type="button" className="modalClose" onClick={onClose} aria-label="close"><X size={18} /></button>
        </div>
        <div className="modalBody">{children}</div>
        {footer && <div className="modalFoot">{footer}</div>}
      </div>
    </div>,
    document.querySelector('.dolApp') || document.body,
  );
}
