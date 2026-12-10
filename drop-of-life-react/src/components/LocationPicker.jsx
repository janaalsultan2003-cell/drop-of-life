import { useMemo, useState } from 'react';
import { MapPinned, CheckCircle2, AlertTriangle, ChevronDown, Info } from 'lucide-react';
import LeafletMap from './LeafletMap.jsx';
import { nearestPlace, addressPoint } from '../geo/locations.js';
import './LocationPicker.css';

const LOCATE_MS = 30000;      // Max locating time
const GOOD_ACCURACY_M = 20;   // Target accuracy (m)

// Normalize Arabic for search
function norm(s) {
  return (s || '').toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/^حي\s+/, '').replace(/[ً-ْ]/g, '').trim();
}

// Searchable dropdown for long lists
export function SearchSelect({ value, options, onChange, placeholder, invalid, disabled, noResults }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const selected = options.find((o) => o.value === value);
  const list = useMemo(() => {
    const n = norm(q);
    const hits = n ? options.filter((o) => norm(o.label).includes(n) || norm(o.alt).includes(n)) : options;
    return hits.slice(0, 80);
  }, [q, options]);

  return (
    <div className={`searchSelect ${open ? 'open' : ''}`}>
      <input
        type="text" value={open ? q : selected?.label || ''} placeholder={selected?.label || placeholder} disabled={disabled}
        className={invalid ? 'invalid' : ''} autoComplete="off"
        onFocus={() => { setQ(''); setOpen(true); }} onBlur={() => setOpen(false)} onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && list[0]) { e.preventDefault(); onChange(list[0].value); e.currentTarget.blur(); } }}
      />
      <ChevronDown size={15} className="searchSelectIcon" />
      {open && (
        <ul className="searchSelectList">
          {list.length === 0 && <li className="empty">{noResults}</li>}
          {list.map((o) => (
            <li key={o.value} className={o.value === value ? 'active' : ''} onMouseDown={(e) => { e.preventDefault(); onChange(o.value); e.currentTarget.closest('.searchSelect').querySelector('input').blur(); }}>
              {o.label}{o.sub && <span>{o.sub}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Address complete?
export function addressErrors(data, v) {
  const hasDistricts = !!data?.districtsByCity.get(v.cityId)?.length;
  return { city: !v.cityId, district: hasDistricts && !v.district, street: !v.street?.trim() };
}

// Address form: region -> city -> district -> street, with GPS and map pin
export function AddressFields({ t, lang, data, value, onChange, showErrors = false }) {
  const a = t.auth;
  const [mode, setMode] = useState('idle'); // idle | locating | auto | denied
  const [fix, setFix] = useState(null); // Latest GPS fix
  const [reading, setReading] = useState(null); // Best fix so far
  const set = (patch) => onChange({ ...value, ...patch });

  const cityOptions = useMemo(() => (data ? data.cities.filter((c) => c.regionId === value.regionId).map((c) => ({
    value: c.id, label: c[lang], alt: c[lang === 'ar' ? 'en' : 'ar'],
    sub: data.districtsByCity.get(c.id)?.length ? `${data.districtsByCity.get(c.id).length} ${a.districtsCount}` : null,
  })) : []), [data, value.regionId, lang]);
  const districts = data?.districtsByCity.get(value.cityId) || [];
  const districtOptions = useMemo(() => districts.map((d) => ({ value: d.ar, label: d[lang], alt: d[lang === 'ar' ? 'en' : 'ar'] })), [districts, lang]);

  const errors = addressErrors(data, value);
  const point = addressPoint(data, value);
  // Map follows district/city; the pin moves freely
  const auto = mode === 'auto' && fix;
  const center = auto ? fix : addressPoint(data, { ...value, pin: null });
  const zoom = auto ? 17 : value.district ? 14 : districts.length ? 11 : 13;

  // Watch GPS up to 30s, keep the most accurate fix, stop at 20 m
  function detectLocation() {
    if (!navigator.geolocation || !data) { setMode('denied'); return; }
    setMode('locating');
    setReading(null);
    let best = null;
    const finish = () => {
      navigator.geolocation.clearWatch(id); clearTimeout(timer);
      if (!best) { setMode('denied'); return; }
      const p = { lat: +best.latitude.toFixed(6), lng: +best.longitude.toFixed(6) };
      onChange({ ...value, ...nearestPlace(data, p), pin: p });
      setFix({ ...p, accuracy: Math.round(best.accuracy) });
      setMode('auto');
    };
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        if (!best || pos.coords.accuracy < best.accuracy) { best = pos.coords; setReading(Math.round(best.accuracy)); }
        if (best.accuracy <= GOOD_ACCURACY_M) finish();
      },
      () => { if (!best) { navigator.geolocation.clearWatch(id); clearTimeout(timer); setMode('denied'); } },
      { enableHighAccuracy: true, maximumAge: 0, timeout: LOCATE_MS }
    );
    const timer = setTimeout(finish, LOCATE_MS);
  }

  if (!data) return <div className="addressFields"><p className="fieldLabel">{a.locationTitle}</p><p className="mapHint">{a.loadingPlaces}</p></div>;

  return (
    <div className="addressFields">
      <p className="fieldLabel">{a.locationTitle}</p>
      <div className="formGrid">
        <label className="field">
          <span>{a.region}</span>
          <select value={value.regionId || ''} onChange={(e) => { const r = data.regions.find((x) => x.id === +e.target.value); set({ regionId: r.id, cityId: r.capital, district: '', pin: null }); setMode('idle'); }}>
            {data.regions.map((r) => <option key={r.id} value={r.id}>{r[lang]}</option>)}
          </select>
        </label>
        <div className="field">
          <span>{a.city}</span>
          <SearchSelect value={value.cityId} options={cityOptions} placeholder={a.selectCity} noResults={a.noPlace} invalid={showErrors && errors.city}
            onChange={(id) => { set({ cityId: id, district: '', pin: null }); setMode('idle'); }} />
        </div>
      </div>
      <div className="formGrid">
        <div className="field">
          <span>{a.district}</span>
          {districts.length ? (
            <SearchSelect value={value.district} options={districtOptions} placeholder={a.selectDistrict} noResults={a.noPlace} invalid={showErrors && errors.district}
              onChange={(d) => set({ district: d, pin: null })} />
          ) : <input type="text" disabled placeholder={a.noDistricts} />}
        </div>
        <label className="field">
          <span>{a.street}</span>
          <input type="text" value={value.street || ''} className={showErrors && errors.street ? 'invalid' : ''} onChange={(e) => set({ street: e.target.value })} />
        </label>
      </div>
      {showErrors && (errors.city || errors.district || errors.street) && <p className="formError startAlign">{a.addressRequired}</p>}

      <button type="button" className="btn btnGhost btnBlock locateBtn" onClick={detectLocation} disabled={mode === 'locating'}>
        <MapPinned size={15} /> {mode === 'locating' ? `${a.locating}${reading ? ` (±${reading} ${a.meters})` : ''}` : a.detectLocation}
      </button>
      {mode === 'auto' && <p className="locationNote success"><CheckCircle2 size={13} /> {a.locationAuto}{fix ? ` (±${fix.accuracy} ${a.meters})` : ''}</p>}
      {mode === 'denied' && <p className="locationNote warning"><AlertTriangle size={13} /> {a.locationDenied}</p>}

      {point && (
        <div className="mapCard">
          <p className="mapHint">{!districts.length && <><Info size={12} /> {a.villageNote} </>}{a.mapNote}</p>
          <LeafletMap center={center} zoom={zoom} pin={point} live={auto ? fix : null} onPinChange={(p) => set({ pin: p })} height={260} />
        </div>
      )}
    </div>
  );
}
