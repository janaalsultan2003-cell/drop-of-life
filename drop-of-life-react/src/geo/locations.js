// Saudi regions, cities and districts (lazy-loaded, ~470KB)
// Source: github.com/homaily/Saudi-Arabia-Regions-Cities-and-Districts

let cache = null;

export function loadLocations() {
  if (!cache) {
    cache = import('./sa-locations.json').then(({ default: raw }) => {
      const regions = raw.regions.map(([id, ar, en, capital]) => ({ id, ar, en, capital }));
      const cities = raw.cities.map(([id, regionId, ar, en, lat, lng]) => ({ id, regionId, ar, en: en || ar, lat, lng }));
      const cityById = new Map(cities.map((c) => [c.id, c]));
      const districtsByCity = new Map();
      const districts = raw.districts.map(([cityId, ar, en, lat, lng]) => {
        const d = { cityId, ar, en: en || ar, lat, lng };
        if (!districtsByCity.has(cityId)) districtsByCity.set(cityId, []);
        districtsByCity.get(cityId).push(d);
        return d;
      });
      return { regions, cities, cityById, districts, districtsByCity };
    });
  }
  return cache;
}

// Haversine distance (km)
export function distanceKm(a, b) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function formatKm(km, lang) {
  const v = km < 10 ? km.toFixed(1) : Math.round(km);
  return lang === 'ar' ? `${v} كم` : `${v} km`;
}

// Reverse geocode to nearest district or city
export function nearestPlace(data, point) {
  let city = null, cityD = Infinity;
  for (const c of data.cities) {
    const d = distanceKm(point, c);
    if (d < cityD) { cityD = d; city = c; }
  }
  let district = null, distD = Infinity;
  for (const d of data.districts) {
    const k = distanceKm(point, d);
    if (k < distD) { distD = k; district = d; }
  }
  // Accept district within 3 km
  if (district && distD <= 3) {
    return { regionId: data.cityById.get(district.cityId)?.regionId, cityId: district.cityId, district: district.ar };
  }
  return { regionId: city?.regionId, cityId: city?.id, district: '' };
}

// Fixed address coordinates: pin -> district -> city
export function addressPoint(data, addr) {
  if (!data || !addr) return null;
  if (addr.pin) return addr.pin;
  const d = addr.district && data.districtsByCity.get(addr.cityId)?.find((x) => x.ar === addr.district);
  if (d) return { lat: d.lat, lng: d.lng };
  const c = data.cityById.get(addr.cityId);
  return c ? { lat: c.lat, lng: c.lng } : null;
}

export function addressLabel(data, addr, lang) {
  if (!data || !addr) return '';
  const c = data.cityById.get(addr.cityId);
  const d = addr.district && data.districtsByCity.get(addr.cityId)?.find((x) => x.ar === addr.district);
  return [d?.[lang], c?.[lang]].filter(Boolean).join('، ');
}
