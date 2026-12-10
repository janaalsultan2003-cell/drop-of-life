import { useEffect, useState } from 'react';
import { loadLocations, addressPoint, distanceKm } from './locations.js';
import { readStore, writeStore } from '../utils.js';

// Location data (loaded once)
export function useLocations() {
  const [data, setData] = useState(null);
  useEffect(() => { let on = true; loadLocations().then((d) => { if (on) setData(d); }); return () => { on = false; }; }, []);
  return data;
}

const FIXED_KEY = 'dol.donor.fixedLocation';
const TRACK_KEY = 'dol.donor.tracking';
const MAX_ACCURACY_M = 1000;   // Ignore fixes worse than 1 km
const KEEP_BEST_MS = 2 * 60 * 1000;   // Keep best fix for 2 minutes unless the donor moved

export const DEFAULT_ADDRESS = { regionId: 1, cityId: 3, district: 'حي العليا', street: 'شارع العليا العام', pin: null };

const read = readStore;
const write = writeStore;

// Used at registration
export const writeFixed = (v) => write(FIXED_KEY, v);

// Donor location: live GPS with fixed-address fallback
export function useDonorLocation(active) {
  const data = useLocations();
  const [fixed, setFixedState] = useState(() => read(FIXED_KEY, DEFAULT_ADDRESS));
  const [tracking, setTrackingState] = useState(() => read(TRACK_KEY, true));
  const [live, setLive] = useState(null);
  const [status, setStatus] = useState('off'); // off | locating | live | denied | unavailable | unsupported
  const [permission, setPermission] = useState('prompt'); // Permission state

  const setFixed = (v) => { setFixedState(v); write(FIXED_KEY, v); };
  const setTracking = (v) => { setTrackingState(v); write(TRACK_KEY, v); };

  // Load saved address
  useEffect(() => { if (active) setFixedState(read(FIXED_KEY, DEFAULT_ADDRESS)); }, [active]);

  // Track permission changes
  useEffect(() => {
    let perm;
    navigator.permissions?.query({ name: 'geolocation' }).then((p) => {
      perm = p; setPermission(p.state);
      p.onchange = () => setPermission(p.state);
    }).catch(() => {});
    return () => { if (perm) perm.onchange = null; };
  }, []);

  useEffect(() => {
    if (!active || !tracking) { setStatus('off'); setLive(null); return; }
    if (!navigator.geolocation) { setStatus('unsupported'); return; }
    setStatus('locating');
    let gotGood = false;
    let cur = null;
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        // Ignore coarse fixes; keep last accurate fix or fall back to fixed address
        if (pos.coords.accuracy > MAX_ACCURACY_M) {
          if (!gotGood) setStatus('unavailable');
          return;
        }
        gotGood = true;
        const next = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy, at: Date.now() };
        // Replace only with a more accurate or newer fix
        const moved = cur && distanceKm(cur, next) * 1000 > cur.accuracy + next.accuracy;
        if (cur && next.accuracy > cur.accuracy && !moved && next.at - cur.at < KEEP_BEST_MS) return;
        cur = next;
        setLive(next); setStatus('live');
      },
      (err) => {
        // Transient error keeps last fix; denied falls back to fixed address
        if (err.code !== 1 && cur) return;
        setLive(null); setStatus(err.code === 1 ? 'denied' : 'unavailable');
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 }
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [active, tracking, permission]);

  const usingLive = tracking && status === 'live' && live;
  const point = usingLive ? live : addressPoint(data, fixed);

  return { data, fixed, setFixed, tracking, setTracking, live, status, permission, point, source: usingLive ? 'live' : 'fixed' };
}
