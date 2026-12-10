import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const pinIcon = (cls) => L.divIcon({
  className: `lmPin ${cls}`,
  html: '<svg viewBox="0 0 24 24" width="30" height="30"><path d="M12 2C8 2 5 5.1 5 9c0 5.2 7 13 7 13s7-7.8 7-13c0-3.9-3-7-7-7z"/><circle cx="12" cy="9" r="2.6"/></svg>',
  iconSize: [30, 30], iconAnchor: [15, 29],
});

// Interactive map (Leaflet + OpenStreetMap)
// markers: clickable points; pin: draggable marker
export default function LeafletMap({ center, zoom = 12, markers = [], activeId, onMarkerClick, pin, onPinChange, live, height = 260 }) {
  const box = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);
  const handlers = useRef({});
  handlers.current = { onMarkerClick, onPinChange };

  useEffect(() => {
    const m = L.map(box.current, { zoomControl: true, attributionControl: true, scrollWheelZoom: false });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(m);
    m.on('click', (e) => handlers.current.onPinChange?.({ lat: +e.latlng.lat.toFixed(5), lng: +e.latlng.lng.toFixed(5) }));
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    return () => { m.remove(); map.current = null; };
  }, []);

  // Recenter on change
  useEffect(() => {
    if (map.current && center) map.current.setView([center.lat, center.lng], zoom, { animate: true });
  }, [center?.lat, center?.lng, zoom]);

  useEffect(() => {
    const g = layer.current;
    if (!g) return;
    g.clearLayers();
    markers.forEach((mk) => {
      L.marker([mk.lat, mk.lng], { icon: pinIcon(mk.id === activeId ? 'active' : ''), title: mk.title, zIndexOffset: mk.id === activeId ? 500 : 0 })
        .on('click', () => handlers.current.onMarkerClick?.(mk.id))
        .addTo(g);
    });
    if (pin) {
      L.marker([pin.lat, pin.lng], { icon: pinIcon('active'), draggable: !!onPinChange, zIndexOffset: 800 })
        .on('dragend', (e) => { const p = e.target.getLatLng(); handlers.current.onPinChange?.({ lat: +p.lat.toFixed(5), lng: +p.lng.toFixed(5) }); })
        .addTo(g);
    }
    if (live) {
      L.circle([live.lat, live.lng], { radius: Math.max(30, live.accuracy || 0), color: '#2A4E4B', weight: 1, fillOpacity: 0.12 }).addTo(g);
      L.circleMarker([live.lat, live.lng], { radius: 7, color: '#fff', weight: 2, fillColor: '#2A4E4B', fillOpacity: 1 }).addTo(g);
    }
  }, [markers, activeId, pin?.lat, pin?.lng, live?.lat, live?.lng, live?.accuracy, !!onPinChange]);

  return <div ref={box} className="leafletMap" dir="ltr" style={{ height }} />;
}
