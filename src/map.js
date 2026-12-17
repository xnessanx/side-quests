// A9: Leaflet laddas lazy (egen chunk). Inga standardikoner (bildsökvägar) – divIcon + CSS.
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

export const BOUNDS = [[58.7, 17.2], [60.2, 19.5]]; // Stockholms län
const CENTER = [59.33, 18.07];
export const inside = g => g.lat >= BOUNDS[0][0] && g.lat <= BOUNDS[1][0] && g.lng >= BOUNDS[0][1] && g.lng <= BOUNDS[1][1];
const pin = i => L.divIcon({ className: 'mpin', html: `<span>${i}</span>`, iconSize: [34, 34], iconAnchor: [17, 17], popupAnchor: [0, -16] });

function base(el, view) {
  const m = L.map(el, { maxBounds: BOUNDS, maxBoundsViscosity: 1, minZoom: 8 }).setView(view?.c || CENTER, view?.z || 11);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(m);
  return m;
}

// pins: [{lat, lng, i (emoji), html (redan escapad)}]
export function showMap(el, pins, view, onMove) {
  const m = base(el, view);
  pins.forEach(p => L.marker([p.lat, p.lng], { icon: pin(p.i) }).addTo(m).bindPopup(p.html));
  m.on('moveend', () => onMove({ c: m.getCenter(), z: m.getZoom() }));
  return m;
}

export function pickMap(el, geo, onPick) {
  const m = base(el, geo ? { c: [geo.lat, geo.lng], z: 14 } : null);
  let mk = geo ? L.marker([geo.lat, geo.lng], { icon: pin('📍') }).addTo(m) : null;
  const set = ll => { if (mk) mk.setLatLng(ll); else mk = L.marker(ll, { icon: pin('📍') }).addTo(m); };
  m.on('click', e => {
    const g = { lat: +e.latlng.lat.toFixed(5), lng: +e.latlng.lng.toFixed(5) };
    if (!inside(g)) return;
    set(e.latlng); onPick(g);
  });
  setTimeout(() => m.invalidateSize(), 50);
  // Adressökning: flytta nålen dit och zooma in (anroparen sparar g själv).
  m.place = g => { set([g.lat, g.lng]); m.setView([g.lat, g.lng], 16); };
  return m;
}
