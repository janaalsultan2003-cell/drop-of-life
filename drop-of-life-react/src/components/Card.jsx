import './Card.css';

export default function Card({ title, action, children }) {
  return (
    <div className="card">
      {(title || action) && <div className="cardHead">{title && <h3>{title}</h3>}{action}</div>}
      {children}
    </div>
  );
}
