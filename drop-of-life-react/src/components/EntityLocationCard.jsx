import { MapPin, Lock } from 'lucide-react';
import Card from './Card.jsx';
import LeafletMap from './LeafletMap.jsx';

// Bank / hospital location (read-only, from the database)
// All distance calculations use this point
export default function EntityLocationCard({ t, point }) {
  const l = t.location;
  return (
    <Card title={l.title} action={<span className="muted"><MapPin size={13} /> {point ? `${point.lat.toFixed(4)}, ${point.lng.toFixed(4)}` : '—'}</span>}>
      <p className="muted"><Lock size={13} /> {l.hint}</p>
      <div className="mapCard">
        <LeafletMap center={point} zoom={15} pin={point} height={240} />
      </div>
    </Card>
  );
}
