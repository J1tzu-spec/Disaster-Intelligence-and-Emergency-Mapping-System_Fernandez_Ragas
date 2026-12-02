/* NORMIN DISASTER WATCH — static front-end, no backend. */
(() => {
'use strict';

/* ---------- config & constants ---------- */
const CFG = window.NDW_CONFIG || {};
const OW_KEY = CFG.OPENWEATHER_API_KEY && CFG.OPENWEATHER_API_KEY !== 'fba30f4db8d368dc1ad238a79e823007' ? CFG.OPENWEATHER_API_KEY : null;
const REGION = { center: [8.45, 124.7], zoom: 9, bounds: [[7.2, 123.2], [9.5, 125.9]], limit: [[7.1, 123.1], [9.6, 126.0]] };
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const LINKS = {
  pagasa: 'https://www.pagasa.dost.gov.ph/', phivolcs: 'https://www.phivolcs.dost.gov.ph/', mgb: 'https://mgb.gov.ph/',
  ndrrmc: 'https://ndrrmc.gov.ph/', ocd: 'https://ocd.gov.ph/', usgs: 'https://earthquake.usgs.gov/earthquakes/map/'
};
const PLACES = [
  { n: 'Cagayan de Oro City', p: 'Misamis Oriental', lat: 8.4542, lon: 124.6319 },
  { n: 'Iligan City', p: 'Lanao del Norte', lat: 8.2280, lon: 124.2452 },
  { n: 'Malaybalay City', p: 'Bukidnon', lat: 8.1575, lon: 125.1278 },
  { n: 'Valencia City', p: 'Bukidnon', lat: 7.9064, lon: 125.0940 },
  { n: 'Gingoog City', p: 'Misamis Oriental', lat: 8.8261, lon: 125.1011 },
  { n: 'El Salvador City', p: 'Misamis Oriental', lat: 8.5603, lon: 124.5167 },
  { n: 'Ozamiz City', p: 'Misamis Occidental', lat: 8.1481, lon: 123.8444 },
  { n: 'Oroquieta City', p: 'Misamis Occidental', lat: 8.4858, lon: 123.8044 },
  { n: 'Tangub City', p: 'Misamis Occidental', lat: 8.0678, lon: 123.7500 },
  { n: 'Manolo Fortich', p: 'Bukidnon', lat: 8.3697, lon: 124.8636 },
  { n: 'Maramag', p: 'Bukidnon', lat: 7.7617, lon: 125.0050 },
  { n: 'Don Carlos', p: 'Bukidnon', lat: 7.6733, lon: 124.9983 },
  { n: 'Mambajao', p: 'Camiguin', lat: 9.2500, lon: 124.7167 },
  { n: 'Tubod', p: 'Lanao del Norte', lat: 8.0500, lon: 123.9833 }
];
const FTYPES = {
  hospital: { l: 'Hospital', e: '🏥', c: '#e11d48' }, fire: { l: 'Fire station', e: '🚒', c: '#ea580c' },
  police: { l: 'Police station', e: '🚓', c: '#2563eb' }, evac: { l: 'Evacuation / assembly point', e: '⛺', c: '#16a34a' },
  drrm: { l: 'Disaster risk reduction office', e: '🛡️', c: '#0a2347' }
};
const LAYERS = [
  { id: 'weather', name: 'Weather', ico: '🌡️', tag: 'Derived', cls: 'derived', on: true, d: 'Current conditions at monitored places' },
  { id: 'rain', name: 'Rainfall (radar)', ico: '🌧️', tag: 'Live', cls: 'live', d: 'RainViewer radar, latest frame' },
  { id: 'flood', name: 'Flood Hazard', ico: '🌊', tag: 'Estimate', cls: 'derived', d: 'Rainfall-based estimate at monitored places' },
  { id: 'thunder', name: 'Thunderstorm', ico: '⛈️', tag: 'Derived', cls: 'derived', d: 'Forecast-model indication, not an advisory' },
  { id: 'cyclone', name: 'Tropical Cyclone', ico: '🌀', tag: 'Estimate', cls: 'derived', d: 'Strong-wind indicator, not a cyclone track' },
  { id: 'quake', name: 'Earthquake', ico: '📳', tag: 'Live · USGS', cls: 'live', on: true, d: 'M2.5+, last 30 days · USGS' },
  { id: 'landslide', name: 'Landslide', ico: '⛰️', tag: 'Estimate', cls: 'derived', d: 'Rain-triggered potential; terrain not considered' },
  { id: 'facilities', name: 'Emergency Facilities', ico: '🏥', tag: 'OSM', cls: 'osm', d: 'Hospitals, fire, police, DRR offices' },
  { id: 'evac', name: 'Evacuation Centers', ico: '⛺', tag: 'OSM · unofficial', cls: 'osm', d: 'Tagged in OpenStreetMap only' }
];
const WMO = { 0: ['Clear sky', '☀️'], 1: ['Mainly clear', '🌤️'], 2: ['Partly cloudy', '⛅'], 3: ['Overcast', '☁️'], 45: ['Fog', '🌫️'], 48: ['Rime fog', '🌫️'],
  51: ['Light drizzle', '🌦️'], 53: ['Drizzle', '🌦️'], 55: ['Dense drizzle', '🌧️'], 56: ['Freezing drizzle', '🌧️'], 57: ['Freezing drizzle', '🌧️'],
  61: ['Light rain', '🌧️'], 63: ['Rain', '🌧️'], 65: ['Heavy rain', '🌧️'], 66: ['Freezing rain', '🌧️'], 67: ['Freezing rain', '🌧️'],
  80: ['Light showers', '🌦️'], 81: ['Showers', '🌧️'], 82: ['Violent showers', '⛈️'], 95: ['Thunderstorm', '⛈️'], 96: ['Thunderstorm, slight hail', '⛈️'], 99: ['Thunderstorm, heavy hail', '⛈️'] };
const wmo = c => WMO[c] || ['Unknown', '🌡️'];
const inRegion = (lat, lon) => lat >= REGION.limit[0][0] && lat <= REGION.limit[1][0] && lon >= REGION.limit[0][1] && lon <= REGION.limit[1][1];
const OM_PARAMS = 'current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m' +
  '&hourly=temperature_2m,precipitation,precipitation_probability,weather_code,visibility,wind_speed_10m' +
  '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max&forecast_days=5&timezone=Asia%2FManila';

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtTime = d => new Date(d).toLocaleTimeString('en-PH', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Asia/Manila' });
const fmtDT = d => new Date(d).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' });
const DIRS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const compass = d => d == null ? '—' : `${DIRS[Math.round(d / 22.5) % 16]} (${Math.round(d)}°)`;
const num = (v, d = 0, u = '') => v == null || isNaN(v) ? '—' : `${(+v).toFixed(d)}${u}`;
const km = (a, b, c, d) => { const R = 6371, r = x => x * Math.PI / 180, dl = r(c - a), dn = r(d - b);
  const h = Math.sin(dl / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
async function fetchJSON(url, opts = {}, ms = 15000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { ...opts, signal: opts.signal || ctl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } catch (e) { throw new Error(e.name === 'AbortError' ? 'Request timed out' : e.message); }
  finally { clearTimeout(t); }
}
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, 3800); }
const icons = () => window.lucide && window.lucide.createIcons();

/* ---------- state ---------- */
const state = { map: null, pin: null, sel: null, token: 0, mon: [], quakes: [], monOK: null, quakeOK: null, facOK: null, rainOK: null,
  fac: new Map(), lastOK: null, active: new Set(LAYERS.filter(l => l.on).map(l => l.id)), hzFilter: null, resFilter: new Set(Object.keys(FTYPES)), rainLayer: null };
function markOK() { state.lastOK = Date.now(); $('#lastUpdate').textContent = fmtTime(state.lastOK); }

/* ---------- weather ---------- */
const isTh = c => c >= 95;
function normOM(j) {
  const c = j.current, h = j.hourly, d = j.daily, cur = c.time.slice(0, 13);
  let i = h.time.findIndex(t => t.slice(0, 13) >= cur); if (i < 0) i = 0;
  const hourly = h.time.slice(i, i + 24).map((t, k) => ({ label: t.slice(11, 16), temp: h.temperature_2m[i + k], pop: h.precipitation_probability[i + k],
    rain: h.precipitation[i + k] || 0, wind: h.wind_speed_10m ? h.wind_speed_10m[i + k] : null, thunder: isTh(h.weather_code[i + k]), icon: wmo(h.weather_code[i + k])[1] }));
  const [desc, icon] = wmo(c.weather_code);
  return { source: 'Open-Meteo', fetched: Date.now(), stepH: 1, temp: c.temperature_2m, feels: c.apparent_temperature, desc, icon, humidity: c.relative_humidity_2m,
    wind: c.wind_speed_10m, windDir: c.wind_direction_10m, pressure: c.pressure_msl, cloud: c.cloud_cover, rain: c.precipitation,
    vis: h.visibility && h.visibility[i] != null ? h.visibility[i] / 1000 : null, thunderNow: isTh(c.weather_code), hourly,
    daily: d.time.map((t, k) => ({ date: t, max: d.temperature_2m_max[k], min: d.temperature_2m_min[k], rain: d.precipitation_sum[k], pop: d.precipitation_probability_max[k],
      icon: wmo(d.weather_code[k])[1], thunder: isTh(d.weather_code[k]) })) };
}
async function fetchOW(lat, lon) {
  const b = 'https://api.openweathermap.org/data/2.5/', q = `lat=${lat}&lon=${lon}&units=metric&appid=${OW_KEY}`;
  const [c, f] = await Promise.all([fetchJSON(b + 'weather?' + q), fetchJSON(b + 'forecast?' + q)]);
  if (!c || !c.main || !c.weather || !f || !Array.isArray(f.list)) throw new Error('Unexpected OpenWeather response');
  const th = id => id >= 200 && id < 300;
  const ico = id => id < 300 ? '⛈️' : id < 400 ? '🌦️' : id < 600 ? '🌧️' : id < 700 ? '❄️' : id < 800 ? '🌫️' : id === 800 ? '☀️' : id === 801 ? '🌤️' : id === 802 ? '⛅' : '☁️';
  const w = c.weather[0], tz = 8 * 3600000;
  const hourly = f.list.slice(0, 8).map(x => ({ label: new Date(x.dt * 1000).toLocaleTimeString('en-PH', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Manila' }),
    temp: x.main.temp, pop: Math.round((x.pop || 0) * 100), rain: ((x.rain && x.rain['3h']) || 0) / 3, wind: (x.wind && x.wind.speed != null ? x.wind.speed * 3.6 : null), thunder: th(x.weather[0].id), icon: ico(x.weather[0].id) }));
  const days = {};
  f.list.forEach(x => { const k = new Date(x.dt * 1000 + tz).toISOString().slice(0, 10);
    const o = days[k] || (days[k] = { date: k, max: -99, min: 99, rain: 0, pop: 0, thunder: false, icon: ico(x.weather[0].id) });
    o.max = Math.max(o.max, x.main.temp_max); o.min = Math.min(o.min, x.main.temp_min); o.rain += (x.rain && x.rain['3h']) || 0;
    o.pop = Math.max(o.pop, Math.round((x.pop || 0) * 100)); o.thunder = o.thunder || th(x.weather[0].id); });
  return { source: 'OpenWeather', fetched: Date.now(), stepH: 3, temp: c.main.temp, feels: c.main.feels_like, desc: w.description, icon: ico(w.id), humidity: c.main.humidity,
    wind: (c.wind && c.wind.speed != null ? c.wind.speed * 3.6 : null), windDir: c.wind && c.wind.deg, pressure: c.main.pressure, cloud: c.clouds && c.clouds.all,
    rain: (c.rain && (c.rain['1h'] || c.rain['3h'])) || 0, vis: c.visibility != null ? c.visibility / 1000 : null, thunderNow: th(w.id), hourly, daily: Object.values(days) };
}
async function getWeather(lat, lon) {
  if (OW_KEY) {
    try { return await fetchOW(lat, lon); }
    catch (e) { console.warn('OpenWeather failed, falling back to Open-Meteo:', e.message); toast('OpenWeather unavailable — using Open-Meteo fallback'); }
  }
  const j = await fetchJSON(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&${OM_PARAMS}`);
  if (!j || !j.current || !j.hourly || !j.daily) throw new Error('Unexpected weather response');
  return normOM(j);
}

/* ---------- data loaders ---------- */
async function loadMonitored() {
  let arr = null, src = 'Open-Meteo';
  try {
    if (OW_KEY) {
      const res = await Promise.allSettled(PLACES.map(p => fetchOW(p.lat, p.lon)));
      if (res.every(r => r.status === 'fulfilled')) { arr = res.map(r => r.value); src = 'OpenWeather'; }
      else console.warn('OpenWeather batch incomplete, falling back to Open-Meteo');
    }
    if (!arr) {
      const j = await fetchJSON(`https://api.open-meteo.com/v1/forecast?latitude=${PLACES.map(p => p.lat).join(',')}&longitude=${PLACES.map(p => p.lon).join(',')}&${OM_PARAMS}`, {}, 25000);
      const a = Array.isArray(j) ? j : [j];
      if (a.length !== PLACES.length || !a[0].current) throw new Error('Unexpected response');
      arr = a.map(normOM);
    }
    state.mon = arr; state.monSrc = src; state.monOK = true; markOK();
  } catch (e) { console.warn(e); state.mon = []; state.monOK = false; }
  renderWeatherLayer(); renderHazardLayers(); renderKPIs(); renderUpdates(); updateStatus(); renderSources(); renderNotices();
}
async function loadQuakes() {
  try {
    const s = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    const j = await fetchJSON(`https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&minmagnitude=2.5&minlatitude=7.1&maxlatitude=9.6&minlongitude=123.1&maxlongitude=126.0&starttime=${s}&orderby=time&limit=500`, {}, 25000);
    if (!j || !Array.isArray(j.features)) throw new Error('Unexpected response');
    state.quakes = j.features.filter(f => f.geometry && f.properties && f.properties.mag != null).map(f => ({ lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], depth: f.geometry.coordinates[2],
      mag: f.properties.mag, place: f.properties.place || 'Unnamed location', time: f.properties.time, url: f.properties.url }));
    state.quakeOK = true; markOK();
  } catch (e) { console.warn(e); state.quakes = []; state.quakeOK = false; }
  renderQuakeLayer(); renderKPIs(); renderUpdates(); updateStatus(); renderSources(); renderNotices(); if (state.sel) renderPanel();
}
async function loadRain() {
  try {
    const j = await fetchJSON('https://api.rainviewer.com/public/weather-maps.json');
    const fr = j.radar && j.radar.past; if (!fr || !fr.length) throw new Error('No radar frames');
    const last = fr[fr.length - 1];
    if (state.rainLayer) state.map.removeLayer(state.rainLayer);
    state.rainLayer = L.tileLayer(`${j.host}${last.path}/256/{z}/{x}/{y}/2/1_1.png`, { opacity: .65, maxNativeZoom: 7, maxZoom: 18, attribution: 'Radar © RainViewer' });
    state.rainOK = true; markOK();
    if (state.active.has('rain')) state.rainLayer.addTo(state.map);
  } catch (e) { console.warn(e); state.rainOK = false; }
  renderSources(); renderNotices();
}
const classify = t => t.amenity === 'hospital' ? 'hospital' : t.amenity === 'fire_station' ? 'fire' : t.amenity === 'police' ? 'police'
  : (t.emergency === 'assembly_point' || /evacuation/i.test(t.name || '')) ? 'evac' : /DRRM|Disaster Risk/i.test(t.name || '') ? 'drrm' : null;
async function loadFacilities() {
  state.facOK = null; renderNotices();
  const b = '(7.2,123.2,9.5,125.9)';
  const q = `[out:json][timeout:50];(nwr["amenity"="hospital"]${b};nwr["amenity"="fire_station"]${b};nwr["amenity"="police"]${b};nwr["emergency"="assembly_point"]${b};nwr["name"~"evacuation",i]${b};nwr["name"~"DRRM|Disaster Risk",i]${b};);out center tags 2000;`;
  for (const ep of OVERPASS) {
    try {
      const j = await fetchJSON(ep, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }, 55000);
      if (!j || !Array.isArray(j.elements)) throw new Error('Unexpected response');
      state.fac.clear();
      j.elements.forEach(e => { const t = e.tags || {}, type = classify(t), lat = e.lat ?? (e.center && e.center.lat), lon = e.lon ?? (e.center && e.center.lon);
        if (!type || lat == null || lon == null) return;
        const addr = t['addr:full'] || [t['addr:housenumber'], t['addr:street'], t['addr:suburb'], t['addr:city'] || t['addr:municipality'], t['addr:province']].filter(Boolean).join(', ');
        state.fac.set(e.type + e.id, { id: e.type + e.id, type, lat, lon, name: t.name || `${FTYPES[type].l} (unnamed)`, addr, phone: t.phone || t['contact:phone'] || '' }); });
      state.facOK = true; markOK(); break;
    } catch (e) { console.warn('Overpass', ep, e.message); }
  }
  if (state.facOK !== true) state.facOK = false;
  renderFacLayers(); renderKPIs(); renderResources(); renderSources(); updateStatus(); renderNotices();
}

/* ---------- status / KPIs ---------- */
function updateStatus() {
  const el = $('#status'), tx = $('#statusTxt'), ok = state.monOK || state.quakeOK, pending = state.monOK === null || state.quakeOK === null;
  el.classList.remove('live', 'connecting', 'down');
  if (ok) { el.classList.add('live'); tx.textContent = 'LIVE'; } else if (pending) { el.classList.add('connecting'); tx.textContent = 'CONNECTING'; } else { el.classList.add('down'); tx.textContent = 'DATA UNAVAILABLE'; }
  const s = v => v === null ? 'connecting' : v ? 'ok' : 'unavailable';
  el.title = `Weather: ${s(state.monOK)} · Earthquakes: ${s(state.quakeOK)} · Radar: ${s(state.rainOK)} · Facilities: ${s(state.facOK)}`;
}
function renderKPIs() {
  $('#kLoc').textContent = PLACES.length;
  const wk = Date.now() - 7 * 864e5;
  $('#kQuake').textContent = state.quakeOK ? state.quakes.filter(q => q.time >= wk).length : state.quakeOK === false ? 'N/A' : '…';
  $('#kQuakeS').textContent = state.quakeOK === false ? 'USGS feed unreachable' : 'USGS · Northern Mindanao';
  if (state.monOK) { const n = state.mon.filter(w => w.thunderNow || w.hourly.some(h => h.thunder)).length; $('#kThunder').textContent = `${n} / ${PLACES.length}`; $('#kThunderS').textContent = 'places with thunder in next 24 h (model)'; }
  else { $('#kThunder').textContent = state.monOK === false ? 'N/A' : '…'; $('#kThunderS').textContent = 'Forecast-model based'; }
  $('#kEvac').textContent = state.facOK ? [...state.fac.values()].filter(f => f.type === 'evac').length : state.facOK === false ? 'N/A' : '…';
  $('#kEvacS').textContent = state.facOK ? 'OSM-tagged only · not an official list' : state.facOK === false ? 'OSM data unreachable' : 'Loading OSM data…';
  if (state.monOK) { const c = k => state.mon.filter(w => LV_RANK[estimate(w)[k]] >= 1).length; $('#kWarn').textContent = `${c('rain')} / ${PLACES.length}`; $('#kFlood').textContent = `${c('flood')} / ${PLACES.length}`; }
  else { const v = state.monOK === false ? 'N/A' : '…'; $('#kWarn').textContent = v; $('#kFlood').textContent = v; }
}

/* ---------- map ---------- */
const gl = {};
function initMap() {
  state.map = L.map('map', { zoomControl: false, minZoom: 8, maxBounds: REGION.limit, maxBoundsViscosity: 1 }).setView(REGION.center, REGION.zoom);
  L.control.zoom({ position: 'bottomright' }).addTo(state.map);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(state.map);
  gl.weather = L.layerGroup(); gl.thunder = L.layerGroup(); gl.quake = L.layerGroup(); gl.flood = L.layerGroup(); gl.landslide = L.layerGroup(); gl.cyclone = L.layerGroup();
  gl.facilities = L.markerClusterGroup({ maxClusterRadius: 50 }); gl.evac = L.markerClusterGroup({ maxClusterRadius: 50 });
  state.active.forEach(id => gl[id] && gl[id].addTo(state.map));
  renderWeatherLayer();
  state.map.on('click', e => selectLocation({ lat: e.latlng.lat, lon: e.latlng.lng }, { reverse: true }));
}
function renderWeatherLayer() {
  gl.weather.clearLayers();
  PLACES.forEach((p, i) => {
    const w = state.mon[i], html = w ? `${w.icon} ${Math.round(w.temp)}°` : '📍';
    const m = L.marker([p.lat, p.lon], { icon: L.divIcon({ className: '', html: `<div class="pm">${html}</div>`, iconSize: null, iconAnchor: [22, 14] }), title: p.n });
    m.bindPopup(`<div class="pop"><b>${esc(p.n)}</b><div class="r">${esc(p.p)}</div>${w ? `<div class="r">${w.icon} ${esc(w.desc)}, ${num(w.temp, 1, '°C')}</div>` : '<div class="r">Weather not loaded</div>'}</div>`);
    m.on('click', () => selectLocation(p, { zoom: null }));
    gl.weather.addLayer(m);
  });
}
const LV_COL = { LOW: '#16a34a', MODERATE: '#ca8a04', HIGH: '#ea580c', CRITICAL: '#dc2626' };
const LV_RANK = { LOW: 0, MODERATE: 1, HIGH: 2, CRITICAL: 3 };
const HZ_META = { thunder: ['⛈️', 'Thunderstorm'], flood: ['🌊', 'Flood'], landslide: ['⛰️', 'Landslide'], cyclone: ['🌀', 'Strong wind / cyclone indicator'] };
function renderHazardLayers() {
  Object.keys(HZ_META).forEach(k => gl[k].clearLayers());
  state.mon.forEach((w, i) => {
    const p = PLACES[i], e = estimate(w);
    Object.entries(HZ_META).forEach(([k, [ico, label]], n) => {
      const lvl = e[k]; if (LV_RANK[lvl] < 1) return;
      const m = L.marker([p.lat + .07, p.lon + (n - 1.5) * .1], { icon: L.divIcon({ className: '', html: `<div class="pm" style="background:${LV_COL[lvl]};border-color:#fff;color:#fff">${ico} ${lvl}</div>`, iconSize: null, iconAnchor: [34, 12] }), title: `${label}: ${lvl}` });
      m.bindPopup(`<div class="pop"><b>${esc(p.n)}</b><div class="r">${ico} ${label}: <b>${lvl}</b><br>Estimated from ${esc(w.source)} forecast data — not an official warning.</div></div>`);
      m.on('click', () => selectLocation(p, { zoom: null }));
      gl[k].addLayer(m);
    });
  });
}
function renderQuakeLayer() {
  gl.quake.clearLayers();
  state.quakes.forEach(q => {
    const col = q.mag >= 5 ? '#dc2626' : q.mag >= 4 ? '#ea580c' : q.mag >= 3 ? '#eab308' : '#22d3ee';
    L.circleMarker([q.lat, q.lon], { radius: 3 + q.mag * 2.2, color: '#0a2347', weight: 1, fillColor: col, fillOpacity: .75 })
      .bindPopup(`<div class="pop"><b>M${q.mag.toFixed(1)} earthquake</b><div class="r">${esc(q.place)}<br>Depth: ${num(q.depth, 0, ' km')}<br>${fmtDT(q.time)}<br>Source: USGS · <a href="${esc(q.url)}" target="_blank" rel="noopener">event page</a></div></div>`)
      .addTo(gl.quake);
  });
}
function facPopup(f) {
  const t = FTYPES[f.type];
  return `<div class="pop"><b>${esc(f.name)}</b><div class="r">${t.e} ${t.l}<br>Address: ${esc(f.addr || 'Not listed in OpenStreetMap')}<br>Contact: ${f.phone ? esc(f.phone) + ' <i>(from OSM, unverified)</i>' : 'No verified number'}<br>Coordinates: ${f.lat.toFixed(5)}, ${f.lon.toFixed(5)}</div></div>`;
}
function renderFacLayers() {
  gl.facilities.clearLayers(); gl.evac.clearLayers();
  state.fac.forEach(f => { const t = FTYPES[f.type];
    const m = L.marker([f.lat, f.lon], { icon: L.divIcon({ className: '', html: `<div class="fm" style="background:${t.c}"><span>${t.e}</span></div>`, iconSize: [28, 28], iconAnchor: [14, 28] }), title: f.name });
    m.bindPopup(facPopup(f)); m.fid = f.id; (f.type === 'evac' ? gl.evac : gl.facilities).addLayer(m); });
}
function setPin(lat, lon, name) {
  if (state.pin) state.map.removeLayer(state.pin);
  state.pin = L.marker([lat, lon], { icon: L.divIcon({ className: '', html: '<div class="pin">📍</div>', iconSize: [30, 30], iconAnchor: [15, 30] }), zIndexOffset: 1000 }).addTo(state.map);
  state.pin.bindPopup(`<div class="pop"><b>${esc(name || 'Selected point')}</b><div class="r">${lat.toFixed(5)}, ${lon.toFixed(5)}</div></div>`);
}
function toggleLayer(id, on) {
  on ? state.active.add(id) : state.active.delete(id);
  if (id === 'rain') { if (on && state.rainLayer) state.rainLayer.addTo(state.map); else if (state.rainLayer) state.map.removeLayer(state.rainLayer); if (on && state.rainOK === false) loadRain(); }
  else if (gl[id]) on ? gl[id].addTo(state.map) : state.map.removeLayer(gl[id]);
  renderNotices();
}
function renderLayerList() {
  $('#layerList').innerHTML = LAYERS.map(l => `<label class="lrow"><input type="checkbox" data-layer="${l.id}" ${state.active.has(l.id) ? 'checked' : ''}>
    <span>${l.ico}</span><span class="nm">${l.name}<small>${esc(l.un ? 'No accessible live dataset — see official source' : l.d)}</small></span><span class="tag ${l.cls}">${l.tag}</span></label>`).join('');
  $$('#layerList input').forEach(i => i.addEventListener('change', () => toggleLayer(i.dataset.layer, i.checked)));
}
function renderNotices() {
  const out = [], A = state.active;
  LAYERS.forEach(l => { if (!A.has(l.id)) return;
    if (HZ_META[l.id]) {
      if (state.monOK === false) out.push(['err', `<b>${l.name} layer:</b> forecast data unavailable.`]);
      else if (state.monOK === null) out.push(['warn', `<b>${l.name} layer:</b> loading forecast data…`]);
      else if (!gl[l.id].getLayers().length) out.push(['', `<b>${l.name} layer:</b> no elevated estimate for monitored places in the current forecast (estimate only, not a safety guarantee).`]);
    }
    if (l.id === 'quake' && state.quakeOK === false) out.push(['err', '<b>Earthquake layer:</b> USGS feed unavailable.']);
    if (l.id === 'quake' && state.quakeOK && !state.quakes.length) out.push(['', '<b>Earthquake layer:</b> no M2.5+ events in Northern Mindanao in the last 30 days (USGS).']);
    if (l.id === 'rain' && state.rainOK === false) out.push(['err', '<b>Rainfall layer:</b> radar data unavailable right now.']);
    if ((l.id === 'facilities' || l.id === 'evac') && state.facOK === null) out.push(['warn', `<b>${l.name}:</b> loading from OpenStreetMap…`]);
    if ((l.id === 'facilities' || l.id === 'evac') && state.facOK === false) out.push(['err', `<b>${l.name}:</b> OpenStreetMap data unavailable. Use the refresh button to retry.`]);
  });
  $('#notices').innerHTML = out.map(([c, h]) => `<div class="notice ${c}">${h}</div>`).join('');
}

/* ---------- selection & panel ---------- */
async function reverseGeocode(lat, lon) {
  const j = await fetchJSON(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=14&addressdetails=1&lat=${lat}&lon=${lon}`);
  const a = j.address || {};
  return { name: a.village || a.suburb || a.city_district || a.town || a.city || a.municipality || a.county || (j.display_name || '').split(',')[0] || null, province: provinceOf(a), ok: inNM(a) };
}
const NM_RE = /Bukidnon|Misamis Oriental|Misamis Occidental|Lanao del Norte|Camiguin|Northern Mindanao/i;
const inNM = (a = {}) => NM_RE.test([a.province, a.county, a.state_district, a.state, a.region].filter(Boolean).join(' | '));
function rejectOutside() { toast('Outside Northern Mindanao — this system only covers Bukidnon, Misamis Oriental, Misamis Occidental, Lanao del Norte and Camiguin.'); if (state.pin) state.map.removeLayer(state.pin); state.pin = null; state.sel = null; renderPanel(); }
const provinceOf = (a = {}) => a.province || a.county || a.state_district || a.state || '—';
async function selectLocation(loc, { zoom = 13, reverse = false } = {}) {
  if (!inRegion(loc.lat, loc.lon)) { toast('This system covers Northern Mindanao only.'); return; }
  const tok = ++state.token;
  const p = loc.p || loc.province;
  state.sel = { lat: loc.lat, lon: loc.lon, name: loc.n || loc.name || (reverse ? 'Locating…' : 'Selected point'), province: p || '—', status: 'loading', w: null };
  showView('dashboard'); setPin(loc.lat, loc.lon, state.sel.name);
  if (zoom) state.map.flyTo([loc.lat, loc.lon], zoom, { duration: .9 }); else state.map.panTo([loc.lat, loc.lon]);
  openPanel(); renderPanel();
  if (reverse) {
    try { const r = await reverseGeocode(loc.lat, loc.lon); if (tok !== state.token) return; if (!r.ok) { rejectOutside(); return; } state.sel.name = r.name || 'Selected point'; state.sel.province = r.province; setPin(loc.lat, loc.lon, state.sel.name); renderPanel(); }
    catch (e) { if (tok !== state.token) return; state.sel.name = 'Selected point'; }
  }
  await loadSelWeather(tok);
}
async function loadSelWeather(tok = state.token) {
  const s = state.sel; if (!s) return; s.status = 'loading'; renderPanel();
  try { const w = await getWeather(s.lat, s.lon); if (tok !== state.token) return; s.w = w; s.status = 'ok'; markOK(); }
  catch (e) { if (tok !== state.token) return; s.status = 'error'; s.err = e.message; }
  renderPanel(); updateStatus();
}
const lvlCls = l => ({ LOW: 'low', MODERATE: 'mod', HIGH: 'high', CRITICAL: 'crit' }[l] || 'na');
function estimate(w) {
  const mx = Math.max(0, ...w.hourly.map(h => h.rain));
  const tot = w.hourly.reduce((a, h) => a + h.rain * w.stepH, 0);
  const dmax = Math.max(0, ...w.daily.map(d => d.rain || 0));
  const s3 = w.daily.slice(0, 3).reduce((a, d) => a + (d.rain || 0), 0);
  const wind = Math.max(w.wind || 0, ...w.hourly.map(h => h.wind || 0));
  const acc = Math.max(tot, dmax);
  const band = (v, a, b, c) => v >= c ? 'CRITICAL' : v >= b ? 'HIGH' : v >= a ? 'MODERATE' : 'LOW';
  const idx = w.hourly.findIndex(h => h.thunder), near = w.thunderNow || (idx >= 0 && idx * w.stepH <= 3);
  return { mx, tot, dmax, s3, wind, idx,
    rain: mx > 30 ? 'CRITICAL' : mx >= 15 ? 'HIGH' : mx >= 7.5 ? 'MODERATE' : 'LOW',
    thunder: near ? 'HIGH' : idx >= 0 ? 'MODERATE' : 'LOW',
    flood: mx > 30 || acc >= 200 ? 'CRITICAL' : mx >= 15 || acc >= 100 ? 'HIGH' : mx >= 7.5 || acc >= 50 ? 'MODERATE' : 'LOW',
    landslide: band(s3, 75, 150, 300), cyclone: band(wind, 62, 89, 118) };
}
function buildHazards(w, s) {
  const H = [], SRC = w ? `${w.source} forecast data — estimated, NOT an official warning` : '';
  const upd = w ? `Forecast fetched ${fmtTime(w.fetched)}` : 'Not available';
  if (w) {
    const e = estimate(w), note = w.stepH === 3 ? ' 3-hourly data can understate short peaks.' : '';
    H.push({ name: 'Flood', icon: '🌊', level: e.flood, desc: `Estimated from forecast rainfall: peak ${e.mx.toFixed(1)} mm/h, about ${e.tot.toFixed(0)} mm in 24 h, up to ${e.dmax.toFixed(0)} mm in one forecast day. River levels, drainage and terrain are not considered.${note}`,
      update: upd, source: SRC, precaution: 'Avoid low-lying areas, rivers and flooded roads. Follow your LGU/DRRMO advisories and be ready to evacuate if told to.' });
    H.push({ name: 'Heavy Rainfall', icon: '🌧️', level: e.rain, desc: `Forecast peak intensity about ${e.mx.toFixed(1)} mm/h and roughly ${e.tot.toFixed(1)} mm over the next 24 h.${note}`,
      update: upd, source: SRC, precaution: 'Avoid rivers and low-lying roads during heavy rain. A LOW estimate does not guarantee safety.' });
    H.push({ name: 'Thunderstorm', icon: '⛈️', level: e.thunder,
      desc: e.idx < 0 && !w.thunderNow ? 'No thunderstorm conditions indicated in the next 24 h by the forecast.' : w.thunderNow ? 'Thunderstorm conditions indicated right now by the forecast.' : `Forecast indicates thunderstorm conditions in about ${e.idx * w.stepH} h.`,
      update: upd, source: SRC, precaution: 'Stay indoors, avoid open fields, tall trees and water, and unplug sensitive electronics during lightning.' });
    H.push({ name: 'Tropical Cyclone', icon: '🌀', level: e.cyclone, desc: `Strongest forecast wind about ${e.wind.toFixed(0)} km/h (pressure ${num(w.pressure, 0, ' hPa')}). This is a strong-wind indicator based on wind-speed thresholds, not a cyclone track or bulletin.`,
      update: upd, source: SRC, precaution: 'If strong winds are forecast, secure loose objects, prepare a go-bag and follow your LGU/DRRMO.' });
    H.push({ name: 'Landslide', icon: '⛰️', level: e.landslide, desc: `Estimated from about ${e.s3.toFixed(0)} mm of forecast rain over the next 3 days. Slope, soil and geology are not considered, so this is only a rain-triggered indication.`,
      update: upd, source: SRC, precaution: 'On or near slopes, watch for cracks, tilting trees and muddy water, and move early if advised.' });
    if (e.wind >= 62) H.push({ name: 'Storm Surge', icon: '🌊', level: e.cyclone, desc: 'Strong forecast winds could raise coastal water levels. Relevant to coastal areas only; sea level is not modelled.',
      update: upd, source: SRC, precaution: 'In coastal zones, follow LGU instructions on preemptive evacuation.' });
  } else {
    ['Flood|🌊', 'Heavy Rainfall|🌧️', 'Thunderstorm|⛈️', 'Tropical Cyclone|🌀', 'Landslide|⛰️'].forEach(x => { const [n, i] = x.split('|');
      H.push({ name: n, icon: i, level: 'UNAVAILABLE', desc: 'Weather data could not be retrieved, so this hazard is not classified.', update: 'Not available', source: 'Weather provider unreachable', precaution: 'Follow advisories from your local DRRMO.' }); });
  }
  if (state.quakeOK) {
    const q = state.quakes.map(e => ({ ...e, d: km(s.lat, s.lon, e.lat, e.lon) })).filter(e => e.d <= 100), top = q.slice().sort((a, b) => b.mag - a.mag)[0];
    H.push({ name: 'Earthquake', icon: '📳', level: 'NOT CLASSIFIED', desc: q.length ? `${q.length} USGS-recorded M2.5+ event(s) within 100 km in the last 30 days. Strongest: M${top.mag.toFixed(1)}, ${top.d.toFixed(0)} km away (${fmtDT(top.time)}). Latest: M${q[0].mag.toFixed(1)}, ${fmtDT(q[0].time)}.` : 'No USGS-recorded M2.5+ events within 100 km in the last 30 days. This is not an indication of seismic safety.',
      update: `USGS feed checked ${fmtTime(state.lastOK || Date.now())}`, source: 'USGS earthquake catalog (recorded events, not a risk rating)', precaution: 'Drop, Cover and Hold during shaking; move to high ground after strong coastal quakes.' });
  } else {
    H.push({ name: 'Earthquake', icon: '📳', level: 'UNAVAILABLE', desc: 'The earthquake feed could not be retrieved.', update: 'Not available', source: 'USGS feed unreachable', precaution: 'Drop, Cover and Hold during shaking.' });
  }
  return H;
}
function weatherHTML(w) {
  const wd = w.hourly, mxT = Math.max(...wd.map(h => h.temp)), mnT = Math.min(...wd.map(h => h.temp)), tot = wd.reduce((a, h) => a + h.rain * w.stepH, 0), th = wd.filter(h => h.thunder).length;
  return `<section class="blk"><h4>LIVE WEATHER CONDITIONS</h4>
    <div class="wx-main"><div class="ic">${w.icon}</div><div><div class="t">${num(w.temp, 1, '°C')}</div><div class="d">${esc(w.desc)}</div></div></div>
    <div class="tiles"><div class="tile"><span>Feels like</span><b>${num(w.feels, 1, '°C')}</b></div><div class="tile"><span>Humidity</span><b>${num(w.humidity, 0, '%')}</b></div>
    <div class="tile"><span>Wind</span><b>${num(w.wind, 0, ' km/h')}</b></div><div class="tile"><span>Wind dir.</span><b>${compass(w.windDir)}</b></div>
    <div class="tile"><span>Pressure</span><b>${num(w.pressure, 0, ' hPa')}</b></div><div class="tile"><span>Clouds</span><b>${num(w.cloud, 0, '%')}</b></div>
    <div class="tile"><span>Rainfall</span><b>${num(w.rain, 1, ' mm')}</b></div><div class="tile"><span>Visibility</span><b>${num(w.vis, 1, ' km')}</b></div><div class="tile"><span>Updated</span><b>${fmtTime(w.fetched).slice(0, 5)}</b></div></div>
    <div class="src-line">Source: ${w.source}${w.source === 'Open-Meteo' && !OW_KEY ? ' (no OpenWeather key set)' : ''} · fetched ${fmtTime(w.fetched)}</div></section>
  <section class="blk"><h4>WEATHER FORECAST</h4>
    <div class="hourly">${wd.map(h => `<div class="hr ${h.thunder ? 'th' : ''}"><small>${h.label}</small><div class="e">${h.icon}</div><b>${Math.round(h.temp)}°</b><small>${num(h.pop, 0, '%')}</small><small>${h.rain.toFixed(1)}mm/h</small></div>`).join('')}</div>
    <div class="src-line">${w.stepH === 3 ? '3-hourly' : 'Hourly'} · next 24 h</div>
    <div class="summary">Expected rainfall (24 h): <b>${tot.toFixed(1)} mm</b> · Temperature: <b>${mnT.toFixed(0)}–${mxT.toFixed(0)}°C</b> · Thunderstorm possibility: <b>${th ? `indicated in ${th} of ${wd.length} periods` : 'not indicated'}</b></div>
    <div class="days">${w.daily.map(d => `<div class="day"><b>${new Date(d.date + 'T12:00:00').toLocaleDateString('en-PH', { weekday: 'short', day: 'numeric' })}</b><span>${d.icon}</span><small>${num(d.min, 0)}° / ${num(d.max, 0)}° · ${num(d.rain, 1, ' mm')}${d.thunder ? ' · ⛈️' : ''}</small><small>${num(d.pop, 0, '%')} rain</small></div>`).join('')}</div></section>`;
}
function renderPanel() {
  const s = state.sel, el = $('#panelBody');
  if (!s) { el.innerHTML = '<div class="empty"><div class="big">🗺️</div><p>Search a place or click anywhere on the map to see weather and hazard information for that point.</p></div>'; return; }
  let h = `<section class="blk"><h4>LOCATION INFORMATION</h4><div class="kv"><div><span>Location</span><b>${esc(s.name)}</b></div><div><span>Province</span><b>${esc(s.province)}</b></div>
    <div><span>Latitude</span><b>${s.lat.toFixed(5)}</b></div><div><span>Longitude</span><b>${s.lon.toFixed(5)}</b></div>
    <div class="wide"><span>Current date &amp; time (PHT)</span><b id="clock">${fmtDT(Date.now())}</b></div></div></section>`;
  if (s.status === 'loading') h += '<div class="skel"></div><div class="skel"></div><div class="skel"></div>';
  else if (s.status === 'error') h += `<div class="err-box"><b>Weather data unavailable.</b> ${esc(s.err || '')}<br><button class="btn sm" id="retryWx" style="margin-top:8px">Retry</button></div>`;
  else h += weatherHTML(s.w);
  if (s.status !== 'loading') {
    const hz = buildHazards(s.status === 'ok' ? s.w : null, s), lv = [['LOW', 'low'], ['MODERATE', 'mod'], ['HIGH', 'high'], ['CRITICAL', 'crit'], ['UNAVAILABLE', 'na']];
    h += `<section class="blk"><h4>HAZARD INFORMATION</h4><div class="legend">${lv.map(([n, c]) => `<button class="chip c-${c} ${state.hzFilter === c ? 'on' : ''}" data-f="${c}"><i></i>${n}</button>`).join('')}</div>
      ${hz.map(x => { const c = lvlCls(x.level); return `<details class="hz c-${c} ${state.hzFilter && state.hzFilter !== c ? 'hidden' : ''}"><summary><span>${x.icon} ${x.name}</span><em class="badge">${x.level}</em></summary>
        <div class="in"><p>${esc(x.desc)}</p><dl><dt>Latest available update</dt><dd>${esc(x.update)}</dd><dt>Data source</dt><dd>${esc(x.source)}</dd><dt>Recommended precaution</dt><dd>${esc(x.precaution)}</dd></dl></div></details>`; }).join('')}
      <div class="src-line">Hazard levels are estimates derived from forecast data (OpenWeather when a key is set), not official warnings. Always follow your local DRRMO.</div></section>`;
  }
  const open = $$('details.hz[open]', el).map(d => d.querySelector('summary span').textContent);
  el.innerHTML = h;
  $$('details.hz', el).forEach(d => { if (open.includes(d.querySelector('summary span').textContent)) d.open = true; });
  $$('.chip[data-f]', el).forEach(b => b.onclick = () => { state.hzFilter = state.hzFilter === b.dataset.f ? null : b.dataset.f; renderPanel(); });
  const r = $('#retryWx'); if (r) r.onclick = () => loadSelWeather();
}
const openPanel = () => { $('#stage').classList.remove('panel-closed'); setTimeout(() => state.map.invalidateSize(), 50); };

/* ---------- updates / resources / sources ---------- */
function renderUpdates() {
  const rows = [], NAMES = [['rain', 'Heavy rainfall', '🌧️'], ['flood', 'Flood', '🌊'], ['thunder', 'Thunderstorm', '⛈️'], ['landslide', 'Landslide', '⛰️'], ['cyclone', 'Strong wind (cyclone indicator)', '🌀']];
  state.mon.forEach((w, i) => { const e = estimate(w), p = PLACES[i];
    NAMES.forEach(([k, n, ic]) => { if (LV_RANK[e[k]] >= 1) rows.push({ r: LV_RANK[e[k]], html: `<div class="upd-item"><div class="when">${fmtTime(w.fetched)}</div><div>${ic} <b>${n}: ${e[k]}</b> — ${esc(p.n)}, ${esc(p.p)} <span class="tag derived">${esc(w.source)} estimate</span></div></div>` }); }); });
  rows.sort((a, b) => b.r - a.r);
  let h = rows.length ? rows.slice(0, 8).map(r => r.html).join('') : state.monOK ? '<p class="muted">No elevated hazard estimates for monitored places in the current forecast.</p>' : state.monOK === false ? '<p class="muted">Forecast data unavailable.</p>' : '<p class="muted">Loading forecast data…</p>';
  if (state.quakeOK && state.quakes.length) h += state.quakes.slice(0, 5).map(q => `<div class="upd-item"><div class="when">${fmtDT(q.time)}</div><div>📳 <b>M${q.mag.toFixed(1)} earthquake</b> — ${esc(q.place)}, depth ${num(q.depth, 0, ' km')} <span class="tag live">USGS</span> <a href="${esc(q.url)}" target="_blank" rel="noopener">details</a></div></div>`).join('');
  else if (state.quakeOK) h += '<p class="muted">No M2.5+ earthquakes recorded by USGS in Northern Mindanao in the last 30 days.</p>';
  h += '<p class="muted" style="margin-top:10px">Hazard levels are estimates from forecast data and are not official warnings. Follow your local DRRMO.</p>';
  $('#updates').innerHTML = h;
}
function renderResources() {
  const chips = $('#resChips'), list = $('#resList');
  chips.innerHTML = Object.entries(FTYPES).map(([k, t]) => `<button class="chip ${state.resFilter.has(k) ? 'on' : ''}" data-t="${k}">${t.e} ${t.l}</button>`).join('');
  $$('.chip', chips).forEach(b => b.onclick = () => { state.resFilter.has(b.dataset.t) ? state.resFilter.delete(b.dataset.t) : state.resFilter.add(b.dataset.t); renderResources(); });
  if (state.facOK === null) { list.innerHTML = '<div class="skel"></div><div class="skel"></div>'; return; }
  if (state.facOK === false) { list.innerHTML = '<div class="err-box">Facility data from OpenStreetMap is unavailable right now. <button class="btn sm" id="retryFac">Retry</button></div>'; $('#retryFac').onclick = loadFacilities; return; }
  const useSel = $('#resRef').value === 'sel' && state.sel, c = useSel ? { lat: state.sel.lat, lon: state.sel.lon } : { lat: state.map.getCenter().lat, lon: state.map.getCenter().lng };
  const rad = +$('#resRad').value;
  const r = [...state.fac.values()].filter(f => state.resFilter.has(f.type)).map(f => ({ ...f, d: km(c.lat, c.lon, f.lat, f.lon) })).filter(f => f.d <= rad).sort((a, b) => a.d - b.d).slice(0, 60);
  list.innerHTML = `<p class="muted">${r.length} result(s) within ${rad} km of ${useSel ? esc(state.sel.name) : 'the map center'}${r.length === 60 ? ' (nearest 60 shown)' : ''}.</p>` +
    (r.length ? r.map(f => { const t = FTYPES[f.type]; return `<div class="fac" data-id="${f.id}"><div class="e">${t.e}</div><div><b>${esc(f.name)}</b><br><small>${t.l} · ${f.d.toFixed(1)} km · ${f.lat.toFixed(4)}, ${f.lon.toFixed(4)}</small><br><small>${esc(f.addr || 'Address not listed in OSM')} · ${f.phone ? esc(f.phone) + ' (OSM, unverified)' : 'No verified contact number'}</small></div></div>`; }).join('')
      : '<div class="empty">No facilities of the selected types found in OpenStreetMap within this radius. This does not mean none exist — contact your LGU / DRRMO.</div>');
  $$('.fac', list).forEach(el => el.onclick = () => { const f = state.fac.get(el.dataset.id); showView('dashboard'); state.active.add(f.type === 'evac' ? 'evac' : 'facilities'); gl[f.type === 'evac' ? 'evac' : 'facilities'].addTo(state.map); renderLayerList();
    state.map.setView([f.lat, f.lon], 16); setTimeout(() => { L.popup().setLatLng([f.lat, f.lon]).setContent(facPopup(f)).openOn(state.map); }, 300); });
}
function renderSources() {
  const st = (v, okT = 'Connected') => v === null ? '⏳ Connecting' : v ? `✅ ${okT}` : '❌ Unreachable';
  const ow = !OW_KEY ? '⚠️ No key set — Open-Meteo fallback in use' : state.monOK === null ? '⏳ Connecting' : state.monSrc === 'OpenWeather' ? '✅ Connected' : '⚠️ Key set but requests failed — fallback in use';
  const rows = [
    ['OpenWeather', 'Current weather, forecast and hazard estimates (flood, rainfall, thunderstorm, wind, landslide)', ow, 'Forecast data · hazard levels are estimates'],
    ['Open-Meteo', 'Weather fallback when no OpenWeather key', st(state.monOK), 'Forecast data'],
    ['USGS Earthquake Catalog', 'Earthquake events (M2.5+, 30 days)', st(state.quakeOK), 'Recorded events'],
    ['RainViewer', 'Rainfall radar layer', st(state.rainOK), 'Radar observation'],
    ['OpenStreetMap Overpass', 'Facilities & evacuation points', st(state.facOK), 'Volunteer data · unverified'],
    ['OpenStreetMap Nominatim', 'Search & reverse geocoding', 'On demand', 'Geocoding']
  ];
  $('#srcBody').innerHTML = rows.map(r => `<tr><td><b>${r[0]}</b></td><td>${r[1]}</td><td>${r[2]}</td><td>${r[3]}</td></tr>`).join('');
}

/* ---------- search ---------- */
let sTimer, sCtl, items = [], hl = -1;
const sIn = $('#q'), sList = $('#sugg');
const hideSugg = () => { sList.hidden = true; items = []; hl = -1; };
function drawSugg(msg) {
  const li = items.map((it, i) => `<li data-i="${i}" class="${i === hl ? 'hl' : ''}"><b>${esc(it.name)}</b><small>${esc(it.sub)}</small> <span class="src">${it.local ? 'Monitored' : 'OSM'}</span></li>`);
  if (msg) li.push(`<li class="msg">${msg}</li>`);
  sList.innerHTML = li.join(''); sList.hidden = !li.length;
}
function pick(it) { sIn.value = it.name; hideSugg(); $('#clearQ').hidden = false; selectLocation({ lat: it.lat, lon: it.lon, name: it.name, province: it.province }, { zoom: it.zoom || 14 }); }
async function remoteSearch(v, autoPick) {
  if (sCtl) sCtl.abort(); sCtl = new AbortController(); $('#qSpin').hidden = false;
  const local = localMatches(v);
  try {
    const j = await fetchJSON(`https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=10&countrycodes=ph&viewbox=123.2,9.5,125.9,7.2&bounded=1&q=${encodeURIComponent(v)}`, { signal: sCtl.signal });
    if (!Array.isArray(j)) throw new Error('Bad response');
    const rem = j.map(r => ({ name: r.name || (r.display_name || '').split(',')[0], sub: r.display_name, lat: +r.lat, lon: +r.lon, province: provinceOf(r.address), ok: inNM(r.address) })).filter(r => r.ok && isFinite(r.lat) && isFinite(r.lon));
    items = [...local, ...rem.filter(r => !local.some(l => l.name.toLowerCase() === r.name.toLowerCase()))]; hl = -1;
    drawSugg(items.length ? '' : 'No match in Northern Mindanao (Bukidnon, Misamis Oriental, Misamis Occidental, Lanao del Norte, Camiguin). Places outside the region are not supported.');
    if (autoPick && items.length) pick(items[0]);
  } catch (e) { if (e.message === 'Request timed out' && sCtl.signal.aborted) return; if (sCtl.signal.aborted && e.message !== 'Request timed out') return;
    items = local; drawSugg(`Search service unavailable (${esc(e.message)}). ${local.length ? 'Showing monitored places only.' : 'Please check your connection and try again.'}`); }
  finally { $('#qSpin').hidden = true; }
}
const localMatches = v => PLACES.filter(p => p.n.toLowerCase().includes(v.toLowerCase())).map(p => ({ name: p.n, sub: p.p + ', Northern Mindanao', lat: p.lat, lon: p.lon, province: p.p, zoom: 12, local: true }));
sIn.addEventListener('input', () => {
  const v = sIn.value.trim(); $('#clearQ').hidden = !v; clearTimeout(sTimer);
  if (!v) { hideSugg(); return; }
  if (v.length < 3) { items = []; drawSugg('Type at least 3 characters to search.'); return; }
  items = localMatches(v); hl = -1; drawSugg(''); sTimer = setTimeout(() => remoteSearch(v), 550);
});
sIn.addEventListener('keydown', e => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (!items.length) return; e.preventDefault(); hl = (hl + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; drawSugg(''); }
  else if (e.key === 'Enter') { e.preventDefault(); const v = sIn.value.trim(); if (v.length < 3) { toast('Please enter at least 3 characters.'); return; }
    if (hl >= 0 && items[hl]) pick(items[hl]); else { clearTimeout(sTimer); remoteSearch(v, true); } }
  else if (e.key === 'Escape') hideSugg();
});
sList.addEventListener('mousedown', e => { const li = e.target.closest('li[data-i]'); if (li) { e.preventDefault(); pick(items[+li.dataset.i]); } });
$('#clearQ').addEventListener('click', () => { sIn.value = ''; $('#clearQ').hidden = true; hideSugg(); if (sCtl) sCtl.abort(); $('#qSpin').hidden = true; sIn.focus(); });
document.addEventListener('click', e => { if (!$('#searchBox').contains(e.target)) hideSugg(); });

/* ---------- UI wiring ---------- */
function showView(v) {
  $$('.view').forEach(x => x.classList.toggle('active', x.id === 'view-' + v));
  $$('.nav-item[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === v));
  $('#app').classList.remove('open');
  if (v === 'dashboard' && state.map) setTimeout(() => state.map.invalidateSize(), 50);
  if (v === 'resources') renderResources();
  window.scrollTo({ top: 0 });
}
async function refreshAll() {
  const b = $('#btnRefresh'); b.classList.add('spin');
  const jobs = [loadMonitored(), loadQuakes(), loadRain()]; if (state.facOK !== true) jobs.push(loadFacilities());
  if (state.sel) jobs.push(loadSelWeather());
  await Promise.allSettled(jobs); b.classList.remove('spin'); toast('Data refreshed');
}
function setTheme(t) { document.documentElement.dataset.theme = t; try { localStorage.setItem('ndw-theme', t); } catch (e) { } $('#themeBtn').innerHTML = `<i data-lucide="${t === 'dark' ? 'sun' : 'moon'}"></i>`; icons(); }
function wire() {
  $$('.nav-item[data-view]').forEach(b => b.onclick = () => showView(b.dataset.view));
  $('#collapseBtn').onclick = () => { $('#app').classList.toggle('collapsed'); setTimeout(() => state.map.invalidateSize(), 300); };
  $('#menuBtn').onclick = () => $('#app').classList.toggle('open');
  $('#themeBtn').onclick = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  $('#btnRefresh').onclick = refreshAll; $('#panelRefresh').onclick = () => state.sel ? loadSelWeather() : toast('Select a location first');
  $('#btnLayers').onclick = () => $('#layersCard').classList.toggle('collapsed'); $('#lcClose').onclick = () => $('#layersCard').classList.add('collapsed');
  $('#btnReset').onclick = () => { state.map.closePopup(); state.map.flyTo(REGION.center, REGION.zoom); };
  $('#btnClear').onclick = () => { if (state.pin) state.map.removeLayer(state.pin); state.pin = null; state.sel = null; state.token++; state.hzFilter = null; renderPanel(); };
  $('#btnPanel').onclick = () => { $('#stage').classList.toggle('panel-closed'); setTimeout(() => state.map.invalidateSize(), 50); };
  $('#panelClose').onclick = () => { $('#stage').classList.add('panel-closed'); setTimeout(() => state.map.invalidateSize(), 50); };
  $('#btnFull').onclick = () => { const s = $('#stage'); if (document.fullscreenElement) document.exitFullscreen(); else if (s.requestFullscreen) s.requestFullscreen().catch(() => toast('Full-screen is not available in this browser')); else toast('Full-screen is not supported here'); };
  document.addEventListener('fullscreenchange', () => setTimeout(() => state.map.invalidateSize(), 150));
  $('#btnLocate').onclick = () => {
    if (!navigator.geolocation) { toast('Geolocation is not supported by this browser.'); return; }
    toast('Requesting your location…');
    navigator.geolocation.getCurrentPosition(p => selectLocation({ lat: p.coords.latitude, lon: p.coords.longitude, name: 'My location' }, { zoom: 14, reverse: true }),
      e => toast(e.code === 1 ? 'Location permission denied.' : 'Could not determine your location.'), { enableHighAccuracy: true, timeout: 12000 });
  };
  $('#resGo').onclick = renderResources; $('#resRef').onchange = renderResources; $('#resRad').onchange = renderResources;
  setInterval(() => { const c = $('#clock'); if (c) c.textContent = fmtDT(Date.now()); }, 15000);
  setInterval(() => { loadMonitored(); loadQuakes(); loadRain(); if (state.sel) loadSelWeather(); }, 10 * 60 * 1000);
}

/* ---------- boot ---------- */
function boot() {
  let t = 'light'; try { t = localStorage.getItem('ndw-theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'); } catch (e) { }
  initMap(); renderLayerList(); wire(); setTheme(t); renderKPIs(); renderUpdates(); renderResources(); renderSources(); renderPanel(); renderNotices(); updateStatus(); icons();
  if (window.innerWidth < 860) $('#layersCard').classList.add('collapsed');
  loadMonitored(); loadQuakes(); loadRain(); loadFacilities();
}
document.addEventListener('DOMContentLoaded', boot);
})();