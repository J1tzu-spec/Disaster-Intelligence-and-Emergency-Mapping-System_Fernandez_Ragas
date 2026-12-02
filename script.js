"use strict";

/* =====================================================
   DIEMS Mindanao - Emergency Mapping System
   No .json files are needed: all data is inside this file
   or loaded from online APIs.
   ===================================================== */

/* ---------- 1. Settings (edit these) ---------- */
const CONFIG = {
  OWM_KEY: "", // optional: leave empty and paste your key in Settings instead
  QUAKE_RADIUS_KM: 300
};

// Approximate rectangle around Mindanao (also covers a few nearby islands)
const BOUNDS = { south: 4.5, west: 119.0, north: 10.5, east: 127.0 };

const CITIES = [
  { n: "Davao City", lat: 7.0731, lon: 125.6128 }, { n: "Cagayan de Oro", lat: 8.4542, lon: 124.6319 },
  { n: "Zamboanga City", lat: 6.9214, lon: 122.0790 }, { n: "General Santos", lat: 6.1164, lon: 125.1716 },
  { n: "Butuan", lat: 8.9475, lon: 125.5406 }, { n: "Cotabato City", lat: 7.2236, lon: 124.2464 },
  { n: "Iligan", lat: 8.2280, lon: 124.2452 }, { n: "Koronadal", lat: 6.5031, lon: 124.8470 },
  { n: "Surigao City", lat: 9.7840, lon: 125.4888 }, { n: "Pagadian", lat: 7.8257, lon: 123.4370 },
  { n: "Dipolog", lat: 8.5886, lon: 123.3409 }, { n: "Tagum", lat: 7.4478, lon: 125.8078 },
  { n: "Marawi", lat: 8.0000, lon: 124.2928 }, { n: "Kidapawan", lat: 7.0083, lon: 125.0894 },
  { n: "Valencia", lat: 7.9063, lon: 125.0942 }, { n: "Malaybalay", lat: 8.1575, lon: 125.1278 },
  { n: "Digos", lat: 6.7496, lon: 125.3571 }, { n: "Mati", lat: 6.9551, lon: 126.2167 },
  { n: "Oroquieta", lat: 8.4858, lon: 123.8044 }, { n: "Ozamiz", lat: 8.1481, lon: 123.8444 },
  { n: "Jolo", lat: 6.0522, lon: 121.0020 }, { n: "Bongao", lat: 5.0292, lon: 119.7731 },
  { n: "Isabela City", lat: 6.7040, lon: 121.9710 }, { n: "Tandag", lat: 9.0783, lon: 126.1986 },
  { n: "Bayugan", lat: 8.7136, lon: 125.7625 }, { n: "Tacurong", lat: 6.6930, lon: 124.6763 }
];

// Add your city / LDRRMO numbers here. Verify every number before relying on it.
const CONTACTS = [
  { n: "National Emergency Hotline", num: "911" },
  { n: "Philippine Red Cross", num: "143" }
];

const FAC = {
  hospital: { label: "Hospital", color: "#e53935", letter: "H" },
  fire:     { label: "Fire station", color: "#fb8c00", letter: "F" },
  police:   { label: "Police", color: "#1e88e5", letter: "P" },
  shelter:  { label: "Shelter / assembly point", color: "#43a047", letter: "S" }
};
const KEYS = { weather: "dmn.weather", situation: "dmn.situation", fac: "dmn.facilities", saved: "dmn.saved", last: "dmn.last", hazards: "dmn.hazards", route: "dmn.route" };
const MAX_SAVED = 8, MAX_CACHE = 10;
const LEVELS = ["Normal", "Watch", "Elevated", "High"];
const LEVEL_TEXT = [
  "No significant hazard indicators found for this area.",
  "Some indicators are worth monitoring.",
  "Elevated indicators found. Check official updates.",
  "High indicators found. Check official advisories now."
];

const state = { selected: null, req: 0, ctrl: null, lastNominatim: 0, facilities: [], facLive: true, lastWeather: null,
  markMode: false, route: { start: null, end: null }, routes: [], routeSel: 0, routeReq: 0, routeCtrl: null, routeSavedAt: null, routeTime: 0, routeNotes: [] };
let map = null, marker = null, quakeLayer = null, facLayer = null;

/* ---------- 2. Helpers ---------- */
const $ = (id) => document.getElementById(id);
function h(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
function setMsg(node, text, type) { node.textContent = text; node.className = "msg" + (type ? " " + type : ""); node.hidden = !text; }
const inMindanao = (lat, lon) => lat >= BOUNDS.south && lat <= BOUNDS.north && lon >= BOUNDS.west && lon <= BOUNDS.east;
const coordKey = (lat, lon) => `${lat.toFixed(2)},${lon.toFixed(2)}`;
const shortName = (s) => s.split(",").slice(0, 3).join(",").trim();
const fmtTime = (ms) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const fmtDateTime = (ms) => new Date(ms).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
const KEY_STORE = "dmn.owmKey";
function storedKey() { try { return localStorage.getItem(KEY_STORE) || ""; } catch { return ""; } }
const getKey = () => storedKey() || (CONFIG.OWM_KEY || "").trim();
const hasKey = () => getKey() !== "";

function distKm(lat1, lon1, lat2, lon2) { // haversine
  const r = Math.PI / 180, dLat = (lat2 - lat1) * r, dLon = (lon2 - lon1) * r;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}

async function fetchJSON(url, signal, timeoutMs = 10000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  if (signal) signal.addEventListener("abort", () => ctrl.abort());
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) { const err = new Error("HTTP " + res.status); err.status = res.status; throw err; }
    return await res.json();
  } finally { clearTimeout(timer); }
}

async function nominatimFetch(path) { // policy: max 1 request per second
  const wait = 1100 - (Date.now() - state.lastNominatim);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  state.lastNominatim = Date.now();
  return fetchJSON("https://nominatim.openstreetmap.org/" + path);
}

function owmReason(err) {
  if (err.status === 401) return "OpenWeatherMap rejected the API key. Check it. New keys can take a few hours to activate.";
  if (err.status === 429) return "OpenWeatherMap request limit reached. Wait a minute and try again.";
  if (err.name === "AbortError") return "The weather request timed out.";
  return "OpenWeatherMap could not be reached.";
}
async function owm(endpoint, lat, lon, signal, extra = {}) {
  if (!hasKey()) { const e = new Error("no key"); e.userMessage = "OpenWeatherMap API key is not set."; throw e; }
  const p = new URLSearchParams({ lat: lat.toFixed(4), lon: lon.toFixed(4), units: "metric", appid: getKey(), ...extra });
  try { return await fetchJSON(`https://api.openweathermap.org/data/2.5/${endpoint}?${p}`, signal); }
  catch (err) { err.userMessage = owmReason(err); throw err; }
}

/* ---------- 3. LocalStorage ---------- */
function readStore(key, fallback) { try { const r = localStorage.getItem(key); return r ? JSON.parse(r) : fallback; } catch { return fallback; } }
function writeStore(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* full or blocked */ } }
function getCache(key, k) { return readStore(key, {})[k]; }
function putCache(key, k, value) {
  const c = readStore(key, {});
  c[k] = value;
  const keep = Object.entries(c).sort((a, b) => b[1].savedAt - a[1].savedAt).slice(0, MAX_CACHE);
  writeStore(key, Object.fromEntries(keep));
}

function addSaved(loc) {
  const k = coordKey(loc.lat, loc.lon);
  const list = readStore(KEYS.saved, []).filter((l) => coordKey(l.lat, l.lon) !== k);
  list.unshift({ lat: loc.lat, lon: loc.lon, name: loc.name });
  writeStore(KEYS.saved, list.slice(0, MAX_SAVED));
  renderSaved();
}
function renderSaved() {
  const ul = $("savedList"), list = readStore(KEYS.saved, []);
  ul.replaceChildren();
  if (!list.length) { ul.append(h("li", "empty", "Places you select will be saved here.")); return; }
  for (const loc of list) {
    const li = h("li"), b = h("button", "", loc.name);
    b.type = "button";
    b.append(h("small", "", `${loc.lat.toFixed(4)}, ${loc.lon.toFixed(4)}`));
    b.addEventListener("click", () => selectLocation(loc.lat, loc.lon, loc.name));
    li.append(b); ul.append(li);
  }
}

/* ---------- 4. Connection status ---------- */
function updateStatus() {
  const on = navigator.onLine;
  $("status").className = "status " + (on ? "online" : "offline");
  $("statusText").textContent = on ? "Online" : "Offline: showing saved data";
  if (map) {
    $("mapMessage").hidden = on;
    $("mapMessage").textContent = "Offline: map areas you have not viewed before may appear blank.";
  }
}

/* ---------- 5. Map ---------- */
function initMap() {
  if (typeof L === "undefined") {
    $("mapMessage").hidden = false;
    $("mapMessage").textContent = "The map could not load. Connect to the internet and reload once; after that it can open offline.";
    return;
  }
  const b = L.latLngBounds([BOUNDS.south, BOUNDS.west], [BOUNDS.north, BOUNDS.east]);
  map = L.map("map", { minZoom: 6, maxBounds: b.pad(0.1), maxBoundsViscosity: 1 }).fitBounds(b);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19, crossOrigin: true,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(map);
  L.rectangle(b, { color: "#0b1f3a", weight: 1, dashArray: "6 6", fill: false, interactive: false }).addTo(map);
  map.on("click", (e) => {
    if (state.markMode) return addHazard(e.latlng.lat, e.latlng.lng);
    selectLocation(e.latlng.lat, e.latlng.lng, null, { fly: false, resolveName: true });
  });
  window.addEventListener("resize", () => map.invalidateSize());
}

function popupBox(title, line, line2) {
  const box = h("div");
  box.append(h("div", "popup-name", title), h("div", "popup-line", line));
  if (line2) box.append(h("div", "popup-line", line2));
  return box;
}
function selectedPopup() {
  const s = state.selected, w = state.lastWeather;
  return popupBox(s.name, `Lat ${s.lat.toFixed(5)}, Lon ${s.lon.toFixed(5)}`,
    w ? `${w.temp.toFixed(1)} °C, ${w.text}${w.live ? "" : " (saved)"}` : "Weather not loaded");
}
function refreshPopup() { if (marker && marker.isPopupOpen()) marker.getPopup().setContent(selectedPopup()); }

function placeMarker(fly) {
  if (!map || !state.selected) return;
  const { lat, lon } = state.selected;
  if (!marker) {
    const icon = L.divIcon({
      className: "pin", iconSize: [34, 34], iconAnchor: [17, 33], popupAnchor: [0, -30],
      html: '<svg viewBox="0 0 24 24" width="34" height="34"><path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z" fill="#7cc4ff" stroke="#0b1f3a" stroke-width="1.5"/><circle cx="12" cy="10" r="2.6" fill="#0b1f3a"/></svg>'
    });
    marker = L.marker([lat, lon], { icon, title: "Selected location", zIndexOffset: 1000 }).addTo(map).bindPopup(() => selectedPopup());
  } else marker.setLatLng([lat, lon]);
  if (fly) map.setView([lat, lon], Math.max(map.getZoom(), 12)); else map.panTo([lat, lon]);
  marker.openPopup();
}

/* ---------- 6. Selecting a location ---------- */
function renderLocation() {
  const s = state.selected;
  $("locName").textContent = s ? s.name : "Nothing selected yet. Search, pick a city, click the map, or use your location.";
  $("lat").textContent = s ? s.lat.toFixed(5) : "–";
  $("lon").textContent = s ? s.lon.toFixed(5) : "–";
}

function selectLocation(lat, lon, name, opts = {}) {
  const { fly = true, resolveName = false } = opts;
  lat = Number(lat); lon = Number(lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) { setMsg($("selMsg"), "Those coordinates are not valid.", "error"); return false; }
  if (!inMindanao(lat, lon)) { setMsg($("selMsg"), "That point is outside Mindanao. DIEMS Mindanao only covers Mindanao.", "error"); return false; }
  setMsg($("selMsg"), "", "");
  state.selected = { lat, lon, name: name || `Pinned point (${lat.toFixed(4)}, ${lon.toFixed(4)})` };
  state.lastWeather = null;
  renderLocation(); placeMarker(fly); addSaved(state.selected);
  writeStore(KEYS.last, state.selected);
  $("results").replaceChildren(); $("citySelect").value = "";
  refreshAll();
  if (resolveName && !name) reverseGeocode(state.selected);
  return true;
}

async function reverseGeocode(sel) {
  if (!navigator.onLine) return;
  try {
    const d = await nominatimFetch(`reverse?format=jsonv2&zoom=14&accept-language=en&lat=${sel.lat}&lon=${sel.lon}`);
    const cur = state.selected;
    if (!cur || cur.lat !== sel.lat || cur.lon !== sel.lon || !d.display_name) return;
    cur.name = shortName(d.display_name);
    renderLocation(); addSaved(cur); writeStore(KEYS.last, cur); refreshPopup();
  } catch { /* keep "Pinned point" */ }
}

function refreshAll() {
  if (!state.selected) return;
  const id = ++state.req;
  if (state.ctrl) state.ctrl.abort();
  state.ctrl = new AbortController();
  loadWeather(id, state.ctrl.signal);
  loadSituation(id, state.ctrl.signal);
  loadFacilities(id, state.ctrl.signal);
}

/* ---------- 7. Weather (OpenWeatherMap) ---------- */
function clearWeather() {
  for (const id of ["tempVal", "rainVal", "windVal", "condVal"]) $(id).textContent = "–";
  $("weatherBadge").hidden = true;
}
function setBadge(node, live, savedAt) {
  node.hidden = false;
  node.className = "badge " + (live ? "live" : "saved");
  node.textContent = live ? `Live data, retrieved ${fmtTime(savedAt)}`
    : `Saved data from ${fmtDateTime(savedAt)}. Not live and may be out of date.`;
}
function renderWeather(entry, live) {
  const w = entry.weather;
  $("tempVal").textContent = `${w.temp.toFixed(1)} °C`;
  $("rainVal").textContent = `${w.rain} mm`;
  $("windVal").textContent = `${w.wind.toFixed(0)} km/h`;
  $("condVal").textContent = w.text;
  setBadge($("weatherBadge"), live, entry.savedAt);
  state.lastWeather = { temp: w.temp, text: w.text, live };
  refreshPopup();
}
function weatherFallback(reason) {
  const { lat, lon } = state.selected;
  const entry = getCache(KEYS.weather, coordKey(lat, lon));
  if (entry) { renderWeather(entry, false); setMsg($("weatherMsg"), `${reason} Showing the last saved weather for this area.`, "warn"); }
  else { clearWeather(); setMsg($("weatherMsg"), `${reason} No saved weather exists for this location yet.`, "error"); }
}

async function loadWeather(id, sig) {
  const { lat, lon } = state.selected;
  if (!navigator.onLine) return weatherFallback("You are offline.");
  if (!hasKey()) return weatherFallback("OpenWeatherMap API key is not set (open Settings).");
  setMsg($("weatherMsg"), "Loading weather…", "");
  try {
    const d = await owm("weather", lat, lon, sig);
    if (id !== state.req) return;
    if (!d.main || !d.weather || !d.weather[0]) throw new Error("Unexpected response");
    const t = d.weather[0].description || "Unknown";
    const weather = {
      temp: d.main.temp, rain: (d.rain && d.rain["1h"]) || 0, wind: (d.wind ? d.wind.speed : 0) * 3.6, // m/s -> km/h
      text: t.charAt(0).toUpperCase() + t.slice(1)
    };
    const entry = { weather, savedAt: Date.now() };
    putCache(KEYS.weather, coordKey(lat, lon), entry);
    renderWeather(entry, true);
    setMsg($("weatherMsg"), "", "");
  } catch (err) {
    if (id !== state.req) return;
    weatherFallback(err.userMessage || "Weather could not be retrieved right now.");
  }
}

/* ---------- 8. Situation check (hazard indicators) ---------- */
const rainLevel = (total, peakHr) => (total >= 100 || peakHr >= 30 ? 3 : total >= 50 || peakHr >= 15 ? 2 : total >= 25 || peakHr >= 7.5 ? 1 : 0);
const gustLevel = (g) => (g >= 90 ? 3 : g >= 60 ? 2 : g >= 40 ? 1 : 0);
const heatLevel = (t) => (t >= 52 ? 3 : t >= 42 ? 2 : t >= 38 ? 1 : 0);
const quakeLevel = (m) => (m >= 6 ? 3 : m >= 5 ? 2 : m >= 4 ? 1 : 0);

async function forecastIndicators(lat, lon, sig) {
  const d = await owm("forecast", lat, lon, sig, { cnt: "8" }); // 8 x 3 h = next 24 h
  if (!Array.isArray(d.list) || !d.list.length) throw new Error("Unexpected response");
  const s = d.list;
  const rain = s.map((x) => (x.rain && x.rain["3h"]) || 0);
  const total = rain.reduce((a, b) => a + b, 0), peak = Math.max(...rain) / 3;
  const pop = Math.max(...s.map((x) => x.pop || 0)) * 100;
  const gust = Math.max(...s.map((x) => Math.max(x.wind ? x.wind.speed : 0, x.wind && x.wind.gust ? x.wind.gust : 0) * 3.6));
  const feel = Math.max(...s.map((x) => x.main.feels_like));
  const ids = s.map((x) => x.weather[0].id);
  const storm = [202, 212, 221, 232].some((i) => ids.includes(i)) ? 2 : ids.some((i) => i >= 200 && i < 300) ? 1 : 0;
  return [
    { title: "Heavy rain and flooding", level: rainLevel(total, peak),
      summary: `${total.toFixed(1)} mm expected in 24 hours (peak about ${peak.toFixed(1)} mm/h). Chance of rain up to ${pop.toFixed(0)}%.`,
      rule: "Watch: 25 mm or 7.5 mm/h. Elevated: 50 mm or 15 mm/h. High: 100 mm or 30 mm/h." },
    { title: "Strong wind", level: gustLevel(gust),
      summary: `Winds or gusts up to ${gust.toFixed(0)} km/h expected in 24 hours.`,
      rule: "Watch: 40 km/h. Elevated: 60 km/h. High: 90 km/h." },
    { title: "Thunderstorms", level: storm,
      summary: storm ? "Thunderstorm conditions are in the 24-hour forecast." : "No thunderstorms in the 24-hour forecast.",
      rule: "Watch: thunderstorm. Elevated: heavy thunderstorm or storm with heavy rain." },
    { title: "Heat", level: heatLevel(feel), summary: `Feels-like temperature up to ${feel.toFixed(0)} °C.`,
      rule: "Watch: 38 °C. Elevated: 42 °C. High: 52 °C." }
  ];
}

async function quakeData(lat, lon, sig) {
  const start = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
  const p = new URLSearchParams({
    format: "geojson", latitude: lat.toFixed(4), longitude: lon.toFixed(4), maxradiuskm: String(CONFIG.QUAKE_RADIUS_KM),
    starttime: start, minmagnitude: "2.5", orderby: "magnitude", limit: "30"
  });
  const d = await fetchJSON("https://earthquake.usgs.gov/fdsnws/event/1/query?" + p, sig);
  if (!Array.isArray(d.features)) throw new Error("Unexpected response");
  const quakes = d.features.filter((f) => f.geometry && f.properties && Number.isFinite(f.properties.mag))
    .map((f) => ({ lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], mag: f.properties.mag,
      place: f.properties.place || "Unknown place", time: f.properties.time }));
  const max = quakes.length ? quakes[0].mag : 0;
  return {
    quakes,
    indicator: {
      title: "Earthquakes", level: quakeLevel(max),
      summary: quakes.length
        ? `${quakes.length >= 30 ? "30+" : quakes.length} earthquake(s) of M2.5+ within ${CONFIG.QUAKE_RADIUS_KM} km in the past 7 days. Strongest: M${max.toFixed(1)}.`
        : `No earthquakes of M2.5+ within ${CONFIG.QUAKE_RADIUS_KM} km in the past 7 days.`,
      items: quakes.slice(0, 3).map((q) => `M${q.mag.toFixed(1)}, ${q.place} (${fmtDateTime(q.time)})`),
      rule: "Based on the strongest quake. Watch: M4+. Elevated: M5+. High: M6+. Source: USGS. PHIVOLCS is the official source."
    }
  };
}

function drawQuakes(quakes) {
  if (quakeLayer && map) map.removeLayer(quakeLayer);
  quakeLayer = null;
  if (!map || !state.selected) return;
  quakeLayer = L.layerGroup();
  const { lat, lon } = state.selected;
  L.circle([lat, lon], { radius: CONFIG.QUAKE_RADIUS_KM * 1000, color: "#0b1f3a", weight: 1, dashArray: "6 6", fill: false, interactive: false }).addTo(quakeLayer);
  for (const q of quakes) {
    L.circleMarker([q.lat, q.lon], { radius: 4 + q.mag * 2, color: "#7a0019", weight: 1, fillColor: "#ff4d4d", fillOpacity: 0.6 })
      .bindPopup(popupBox(`Earthquake M${q.mag.toFixed(1)}`, q.place, fmtDateTime(q.time))).addTo(quakeLayer);
  }
  if ($("showQuakes").checked) quakeLayer.addTo(map);
}

function clearSituation() {
  $("sitBanner").hidden = true; $("sitBadge").hidden = true; $("indicators").replaceChildren();
  if (quakeLayer && map) map.removeLayer(quakeLayer);
  quakeLayer = null;
}

function renderSituation(res, live) {
  const known = res.indicators.filter((i) => i.level !== null);
  const overall = Math.max(0, ...known.map((i) => i.level));
  $("sitBanner").hidden = false;
  $("sitBanner").className = "sit-banner lvl" + overall;
  $("sitLevel").textContent = LEVELS[overall];
  $("sitText").textContent = LEVEL_TEXT[overall] + (known.length < res.indicators.length ? " Some data sources were unavailable." : "");
  setBadge($("sitBadge"), live, res.savedAt);
  const ul = $("indicators");
  ul.replaceChildren();
  for (const i of res.indicators) {
    const li = h("li", "ind lvl" + (i.level === null ? "x" : i.level));
    const head = h("div", "ind-head");
    head.append(h("strong", "", i.title), h("span", "chip", i.level === null ? "No data" : LEVELS[i.level]));
    li.append(head, h("p", "", i.summary));
    if (i.items && i.items.length) {
      const items = h("ul", "ind-items");
      for (const t of i.items) items.append(h("li", "", t));
      li.append(items);
    }
    if (i.rule) li.append(h("small", "", i.rule));
    ul.append(li);
  }
  drawQuakes(res.quakes || []);
}

function situationFallback(reason) {
  const { lat, lon } = state.selected;
  const entry = getCache(KEYS.situation, coordKey(lat, lon));
  if (entry) { renderSituation(entry, false); setMsg($("sitMsg"), `${reason} Showing the last saved situation check.`, "warn"); }
  else { clearSituation(); setMsg($("sitMsg"), `${reason} No saved situation check exists for this location yet.`, "error"); }
}

async function loadSituation(id, sig) {
  const { lat, lon } = state.selected;
  if (!navigator.onLine) return situationFallback("You are offline.");
  setMsg($("sitMsg"), "Checking forecast and earthquakes…", "");
  const [f, q] = await Promise.allSettled([forecastIndicators(lat, lon, sig), quakeData(lat, lon, sig)]);
  if (id !== state.req) return;
  if (f.status === "rejected" && q.status === "rejected") return situationFallback("The situation check could not be retrieved.");
  const none = (title, r) => ({ title, level: null, summary: (r.reason && r.reason.userMessage) || "This source could not be reached." });
  const res = { indicators: [], quakes: [], savedAt: Date.now() };
  if (f.status === "fulfilled") res.indicators.push(...f.value); else res.indicators.push(none("Weather forecast indicators", f));
  if (q.status === "fulfilled") { res.indicators.push(q.value.indicator); res.quakes = q.value.quakes; } else res.indicators.push(none("Earthquakes", q));
  putCache(KEYS.situation, coordKey(lat, lon), res);
  renderSituation(res, true);
  setMsg($("sitMsg"), "", "");
}

/* ---------- 9. Emergency facilities (OpenStreetMap Overpass) ---------- */
function classify(tags) {
  if (tags.amenity === "hospital") return "hospital";
  if (tags.amenity === "fire_station") return "fire";
  if (tags.amenity === "police") return "police";
  if (tags.emergency === "assembly_point" || tags.amenity === "shelter") return "shelter";
  return null;
}
const enabledTypes = () => [...document.querySelectorAll("[data-type]")].filter((c) => c.checked).map((c) => c.dataset.type);

function renderFacilities() {
  if (facLayer && map) map.removeLayer(facLayer);
  facLayer = map ? L.layerGroup().addTo(map) : null;
  const ul = $("facList");
  ul.replaceChildren();
  const sel = state.selected;
  if (!sel) return;
  const on = enabledTypes();
  const items = state.facilities.filter((f) => on.includes(f.type))
    .map((f) => ({ ...f, km: distKm(sel.lat, sel.lon, f.lat, f.lon) })).sort((a, b) => a.km - b.km);
  for (const f of items) {
    const info = FAC[f.type];
    f.marker = map ? L.marker([f.lat, f.lon], {
      title: f.name,
      icon: L.divIcon({ className: "fac", iconSize: [24, 24], iconAnchor: [12, 12], popupAnchor: [0, -12],
        html: `<div class="fac-dot" style="background:${info.color}">${info.letter}</div>` })
    }).bindPopup(popupBox(f.name, info.label, `${f.km.toFixed(1)} km away`)).addTo(facLayer) : null;
  }
  if (!items.length) { ul.append(h("li", "empty", "Nothing to show for the selected types.")); return; }
  for (const f of items.slice(0, 8)) {
    const li = h("li"), b = h("button", "", f.name);
    b.type = "button";
    b.append(h("small", "", `${FAC[f.type].label} · ${f.km.toFixed(1)} km`));
    b.addEventListener("click", () => { if (map && f.marker) { map.setView([f.lat, f.lon], Math.max(map.getZoom(), 15)); f.marker.openPopup(); } });
    li.append(b); ul.append(li);
  }
}

function facilityFallback(reason, key) {
  const entry = getCache(KEYS.fac, key);
  if (entry) {
    state.facilities = entry.items; renderFacilities();
    setMsg($("facMsg"), `${reason} Showing saved facilities from ${fmtDateTime(entry.savedAt)}. They may be out of date.`, "warn");
  } else {
    state.facilities = []; renderFacilities();
    setMsg($("facMsg"), `${reason} No saved facilities exist for this location and radius yet.`, "error");
  }
}

async function loadFacilities(id, sig) {
  const { lat, lon } = state.selected;
  const r = Number($("radiusSel").value) || 5000;
  const key = `${coordKey(lat, lon)}|${r}`;
  if (!navigator.onLine) return facilityFallback("You are offline.", key);
  setMsg($("facMsg"), "Searching OpenStreetMap for nearby facilities…", "");
  const around = `(around:${r},${lat},${lon})`;
  const query = `[out:json][timeout:20];(nwr["amenity"="hospital"]${around};nwr["amenity"="fire_station"]${around};` +
    `nwr["amenity"="police"]${around};nwr["emergency"="assembly_point"]${around};nwr["amenity"="shelter"]${around};);out center 150;`;
  try {
    const d = await fetchJSON("https://overpass-api.de/api/interpreter?data=" + encodeURIComponent(query), sig, 25000);
    if (id !== state.req) return;
    if (!Array.isArray(d.elements)) throw new Error("Unexpected response");
    const items = [];
    for (const el of d.elements) {
      const type = el.tags && classify(el.tags);
      const la = el.lat ?? (el.center && el.center.lat), lo = el.lon ?? (el.center && el.center.lon);
      if (!type || !Number.isFinite(la) || !Number.isFinite(lo)) continue;
      items.push({ type, name: el.tags.name || el.tags["name:en"] || `${FAC[type].label} (unnamed)`, lat: la, lon: lo });
    }
    putCache(KEYS.fac, key, { items, savedAt: Date.now() });
    state.facilities = items;
    renderFacilities();
    setMsg($("facMsg"), items.length ? `${items.length} facilities found within ${r / 1000} km.` : "No mapped facilities found in this radius. Try a larger radius.", items.length ? "" : "warn");
  } catch (err) {
    if (id !== state.req) return;
    facilityFallback(err.status === 429 || err.status === 504
      ? "The map data service is busy. Try again in a minute." : "Facilities could not be retrieved right now.", key);
  }
}

/* ---------- 10. Search (Nominatim, Mindanao only) ---------- */
async function onSearch(e) {
  e.preventDefault();
  const msg = $("searchMsg");
  const q = $("searchInput").value.trim().replace(/\s+/g, " ");
  $("results").replaceChildren();
  if (q.length < 2) return setMsg(msg, "Type at least 2 characters.", "error");
  if (!/[\p{L}\p{N}]/u.test(q)) return setMsg(msg, "Use letters or numbers in your search.", "error");
  if (!navigator.onLine) return setMsg(msg, "Search needs an internet connection. You can still pick a saved location or a city.", "warn");
  const btn = $("searchBtn");
  btn.disabled = true;
  setMsg(msg, "Searching…", "");
  try {
    const p = new URLSearchParams({ q, format: "jsonv2", limit: "5", "accept-language": "en", countrycodes: "ph", bounded: "1",
      viewbox: `${BOUNDS.west},${BOUNDS.north},${BOUNDS.east},${BOUNDS.south}` });
    const results = await nominatimFetch("search?" + p);
    if (!Array.isArray(results) || !results.length) return setMsg(msg, "No places found in Mindanao. Check the spelling or add the city name.", "warn");
    setMsg(msg, "Choose a result:", "");
    for (const r of results) {
      const li = h("li"), b = h("button", "", r.display_name);
      b.type = "button";
      b.addEventListener("click", () => { setMsg(msg, "", ""); selectLocation(parseFloat(r.lat), parseFloat(r.lon), shortName(r.display_name)); });
      li.append(b); $("results").append(li);
    }
  } catch (err) {
    setMsg(msg, err.status === 429 ? "Too many searches. Wait a few seconds and try again." : "Search failed. Check your connection and try again.", "error");
  } finally { btn.disabled = false; }
}

/* ---------- 11. Geolocation ---------- */
function locateUser() {
  const msg = $("locMsg");
  if (!("geolocation" in navigator)) return setMsg(msg, "Your browser does not support location services.", "error");
  const btn = $("locateBtn");
  btn.disabled = true;
  setMsg(msg, "Finding your location…", "");
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      btn.disabled = false;
      setMsg(msg, `Location found (accuracy about ${Math.round(pos.coords.accuracy)} m).`, "");
      selectLocation(pos.coords.latitude, pos.coords.longitude, "My current location");
    },
    (err) => {
      btn.disabled = false;
      setMsg(msg, {
        1: "Location permission was denied. Allow location access in your browser settings, or search for a place instead.",
        2: "Your position is unavailable right now. Try again, or search for a place.",
        3: "Finding your location took too long. Try again."
      }[err.code] || "Your location could not be found.", "error");
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
  );
}

/* ---------- 11b. API key settings ---------- */
const validKey = /^[A-Za-z0-9]{16,64}$/;
function openSettings() {
  $("keyInput").value = storedKey();
  $("keyInput").type = "password"; $("showKey").checked = false;
  setMsg($("keyMsg"), "", "");
  $("settingsDialog").showModal();
}
async function testKey() {
  const k = $("keyInput").value.trim(), msg = $("keyMsg");
  if (!validKey.test(k)) return setMsg(msg, "That does not look like an OpenWeatherMap key (letters and numbers only).", "error");
  if (!navigator.onLine) return setMsg(msg, "You are offline, so the key cannot be tested now.", "warn");
  setMsg(msg, "Testing…", "");
  try {
    await fetchJSON(`https://api.openweathermap.org/data/2.5/weather?lat=7.07&lon=125.61&appid=${encodeURIComponent(k)}`, null);
    setMsg(msg, "The key works.", "");
  } catch (err) {
    setMsg(msg, err.status === 401 ? "OpenWeatherMap rejected this key. If it is new, it can take a few hours to activate."
      : "The test could not be completed. Check your connection.", "error");
  }
}
function saveKey() {
  const k = $("keyInput").value.trim(), msg = $("keyMsg");
  if (!validKey.test(k)) return setMsg(msg, "That does not look like an OpenWeatherMap key (letters and numbers only).", "error");
  try { localStorage.setItem(KEY_STORE, k); } catch { return setMsg(msg, "Browser storage is blocked, so the key cannot be saved.", "error"); }
  $("keyWarning").hidden = true;
  setMsg(msg, "Key saved in this browser.", "");
  if (state.selected) refreshAll();
}
function removeKey() {
  try { localStorage.removeItem(KEY_STORE); } catch { /* ignore */ }
  $("keyInput").value = "";
  $("keyWarning").hidden = hasKey();
  setMsg($("keyMsg"), "Key removed from this browser.", "");
}

/* ---------- 13. Reported hazards (manual) ---------- */
let hazLayer = null;
const getHazards = () => readStore(KEYS.hazards, []);

function setMarkMode(on) {
  state.markMode = on;
  document.body.classList.toggle("marking", on);
  $("markBtn").textContent = on ? "Click the map to place the hazard (press to cancel)" : "Mark hazard on map";
  if (on) setMsg($("hzMsg"), "Click the exact spot on the map.", "");
}
function addHazard(lat, lon) {
  if (!inMindanao(lat, lon)) return setMsg($("hzMsg"), "Mark hazards inside Mindanao only.", "error");
  const list = getHazards();
  if (list.length >= 30) return setMsg($("hzMsg"), "Limit reached (30 reports). Delete one first.", "warn");
  list.push({ id: Date.now(), type: $("hzType").value, radiusKm: Number($("hzRadius").value) || 1, lat, lon, time: Date.now() });
  writeStore(KEYS.hazards, list);
  setMarkMode(false);
  renderHazards();
  setMsg($("hzMsg"), 'Hazard marked. Press "Find safe route" again to apply it.', "");
}
function renderHazards() {
  if (hazLayer && map) map.removeLayer(hazLayer);
  hazLayer = map ? L.layerGroup().addTo(map) : null;
  const ul = $("hzList"), list = getHazards();
  ul.replaceChildren();
  if (!list.length) ul.append(h("li", "empty", "No hazards reported."));
  for (const z of list) {
    if (hazLayer) L.circle([z.lat, z.lon], { radius: z.radiusKm * 1000, color: "#ff4d4d", weight: 2, dashArray: "4 4", fillColor: "#ff4d4d", fillOpacity: 0.2 })
      .bindPopup(popupBox(z.type, `Radius ${z.radiusKm} km`, `Reported ${fmtDateTime(z.time)}`)).addTo(hazLayer);
    const li = h("li"), b = h("button", "", `${z.type} (${z.radiusKm} km)`);
    b.type = "button";
    b.append(h("small", "", `${z.lat.toFixed(4)}, ${z.lon.toFixed(4)} · press to delete`));
    b.addEventListener("click", () => {
      if (!confirm(`Delete this ${z.type.toLowerCase()} report?`)) return;
      writeStore(KEYS.hazards, getHazards().filter((x) => x.id !== z.id));
      renderHazards();
    });
    li.append(b); ul.append(li);
  }
}

/* ---------- 14. Safe route planner ---------- */
const OSRM = "https://router.project-osrm.org/route/v1/driving/";
const RISK_COLORS = ["#2ecc71", "#f5b942", "#ff9f43", "#ff4d4d"];
let routeLayer = null, endLayer = null;

function pointSegKm(lat, lon, a, b) { // distance from a point to a segment, in km
  const k = Math.cos(lat * Math.PI / 180);
  const ax = (a[1] - lon) * k * 111.32, ay = (a[0] - lat) * 110.57, bx = (b[1] - lon) * k * 111.32, by = (b[0] - lat) * 110.57;
  const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
  return Math.hypot(ax + t * dx, ay + t * dy);
}
function minDistToRoute(lat, lon, pts) {
  let m = Infinity;
  for (let i = 1; i < pts.length; i++) { const d = pointSegKm(lat, lon, pts[i - 1], pts[i]); if (d < m) m = d; }
  return m;
}
function samplePoints(pts, total) { // evenly spaced points along a route (about 30 km apart, max 8)
  const n = Math.min(8, Math.max(2, Math.ceil(total / 30) + 1));
  const out = [{ lat: pts[0][0], lon: pts[0][1], km: 0 }];
  let acc = 0, ti = 1, prev = pts[0];
  for (let i = 1; i < pts.length && ti < n; i++) {
    acc += distKm(prev[0], prev[1], pts[i][0], pts[i][1]);
    prev = pts[i];
    while (ti < n && acc >= (total * ti) / (n - 1)) { out.push({ lat: pts[i][0], lon: pts[i][1], km: acc }); ti++; }
  }
  if (out.length < n) { const l = pts[pts.length - 1]; out.push({ lat: l[0], lon: l[1], km: total }); }
  return out;
}
const cellKey = (s) => `${s.lat.toFixed(1)},${s.lon.toFixed(1)}`;
const hourRainLevel = (r) => (r >= 30 ? 3 : r >= 15 ? 2 : r >= 7.5 ? 1 : 0);
function parseWx(d) {
  const w = d.weather && d.weather[0];
  return { rain: (d.rain && d.rain["1h"]) || 0, wind: Math.max(d.wind ? d.wind.speed || 0 : 0, d.wind && d.wind.gust ? d.wind.gust : 0) * 3.6, id: w ? w.id : 800 };
}
function wxLevel(w) {
  let l = Math.max(hourRainLevel(w.rain), gustLevel(w.wind));
  if (w.id === 781) l = 3;
  else if (w.id === 771 || [202, 212, 221, 232].includes(w.id)) l = Math.max(l, 2);
  else if (w.id >= 200 && w.id < 300) l = Math.max(l, 1);
  return l;
}
function wxText(w) {
  const p = [];
  if (w.id >= 200 && w.id < 300) p.push("thunderstorm");
  if (w.id === 781) p.push("tornado reported");
  if (w.id === 771) p.push("squalls");
  if (hourRainLevel(w.rain)) p.push(`${w.rain.toFixed(1)} mm/h rain`);
  if (gustLevel(w.wind)) p.push(`${w.wind.toFixed(0)} km/h wind`);
  return p.join(", ") || "weather concern";
}
const fmtDur = (min) => (min >= 60 ? `${Math.floor(min / 60)} h ${Math.round(min % 60)} min` : `${Math.round(min)} min`);

async function osrmRoutes(points, sig, alternatives = true) {
  const coords = points.map((p) => `${p.lon.toFixed(5)},${p.lat.toFixed(5)}`).join(";");
  const d = await fetchJSON(`${OSRM}${coords}?overview=full&geometries=geojson&alternatives=${alternatives}`, sig, 25000);
  if (d.code !== "Ok" || !Array.isArray(d.routes) || !d.routes.length) { const e = new Error(d.code || "OSRM"); e.osrm = d.code; throw e; }
  return d.routes.map((r) => ({ dist: r.distance / 1000, dur: r.duration / 60, pts: r.geometry.coordinates.map((c) => [c[1], c[0]]) }));
}

async function routeQuakes(routes, sig) {
  let s = 90, n = -90, w = 180, e = -180;
  for (const r of routes) for (const p of r.pts) { s = Math.min(s, p[0]); n = Math.max(n, p[0]); w = Math.min(w, p[1]); e = Math.max(e, p[1]); }
  const p = new URLSearchParams({
    format: "geojson", minlatitude: (s - 0.6).toFixed(3), maxlatitude: (n + 0.6).toFixed(3),
    minlongitude: (w - 0.6).toFixed(3), maxlongitude: (e + 0.6).toFixed(3),
    starttime: new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10), minmagnitude: "4.5", orderby: "time", limit: "50"
  });
  const d = await fetchJSON("https://earthquake.usgs.gov/fdsnws/event/1/query?" + p, sig);
  if (!Array.isArray(d.features)) throw new Error("Unexpected response");
  return d.features.filter((f) => f.geometry && f.properties && Number.isFinite(f.properties.mag))
    .map((f) => ({ lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], mag: f.properties.mag, time: f.properties.time }));
}

async function evaluateRoutes(routes, ctx) {
  const samples = routes.map((r) => samplePoints(r.pts, r.dist));
  if (!hasKey()) ctx.notes.add("Weather along the route was not checked because no OpenWeatherMap API key is set.");
  else {
    const need = new Map();
    for (const s of samples.flat()) { const k = cellKey(s); if (!ctx.wx.has(k) && !need.has(k)) need.set(k, s); }
    if (need.size > 24) ctx.notes.add("Weather was checked at a limited number of points along long routes.");
    await Promise.all([...need.entries()].slice(0, 24).map(async ([k, s]) => {
      try { ctx.wx.set(k, parseWx(await owm("weather", s.lat, s.lon, ctx.sig))); }
      catch (err) { ctx.wx.set(k, null); ctx.notes.add("Some weather checks failed: " + (err.userMessage || "service unreachable")); }
    }));
  }
  if (ctx.quakes === undefined) {
    ctx.quakes = null;
    try { ctx.quakes = await routeQuakes(routes, ctx.sig); }
    catch { ctx.notes.add("Earthquake data could not be retrieved, so earthquakes were not checked."); }
  }
  const hazards = getHazards();
  return routes.map((r, i) => {
    const c = [];
    for (const s of samples[i]) {
      const w = ctx.wx.get(cellKey(s));
      const l = w ? wxLevel(w) : 0;
      if (l) c.push({ level: l, lat: s.lat, lon: s.lon, text: `Weather: ${wxText(w)} near km ${s.km.toFixed(0)}` });
    }
    for (const q of ctx.quakes || []) {
      const d = minDistToRoute(q.lat, q.lon, r.pts);
      if (d <= 40) c.push({ level: q.mag >= 6 ? 3 : q.mag >= 5 ? 2 : 1, lat: q.lat, lon: q.lon,
        text: `M${q.mag.toFixed(1)} earthquake ${d.toFixed(0)} km from the route (${fmtDateTime(q.time)})` });
    }
    for (const z of hazards) {
      const d = minDistToRoute(z.lat, z.lon, r.pts);
      if (d <= z.radiusKm) c.push({ level: 3, lat: z.lat, lon: z.lon, text: `Reported ${z.type.toLowerCase()}: the route passes through its ${z.radiusKm} km radius` });
      else if (d <= z.radiusKm + 2) c.push({ level: 1, lat: z.lat, lon: z.lon, text: `Reported ${z.type.toLowerCase()} about ${d.toFixed(1)} km from the route` });
    }
    const level = Math.max(0, ...c.map((x) => x.level));
    return { ...r, concerns: c, level, score: c.reduce((a, x) => a + [0, 1, 4, 10][x.level], 0) };
  });
}
const rankRoutes = (list) => list.sort((a, b) => a.level - b.level || a.score - b.score || a.dur - b.dur);

// If a reported hazard blocks the best route, ask for routes via a point beside the hazard.
async function detourCandidates(start, end, route, hazards, sig) {
  const hz = hazards.find((z) => minDistToRoute(z.lat, z.lon, route.pts) <= z.radiusKm);
  if (!hz) return [];
  let bi = 0, bd = Infinity;
  route.pts.forEach((p, i) => { const d = distKm(hz.lat, hz.lon, p[0], p[1]); if (d < bd) { bd = d; bi = i; } });
  const a = route.pts[Math.max(0, bi - 5)], b = route.pts[Math.min(route.pts.length - 1, bi + 5)];
  const k = Math.cos(hz.lat * Math.PI / 180);
  let dx = (b[1] - a[1]) * k, dy = b[0] - a[0];
  const len = Math.hypot(dx, dy) || 1;
  dx /= len; dy /= len;
  const off = hz.radiusKm + 3, out = [];
  for (const side of [1, -1]) {
    const lat = hz.lat + (dx * side * off) / 110.57, lon = hz.lon + (-dy * side * off) / (111.32 * k);
    if (!inMindanao(lat, lon)) continue;
    try { out.push(...(await osrmRoutes([start, { lat, lon }, end], sig, false)).map((r) => ({ ...r, detour: true }))); } catch { /* try the other side */ }
  }
  return out;
}

function thin(pts, max = 400) {
  const step = Math.ceil(pts.length / max);
  const out = pts.filter((_, i) => i % step === 0).map((p) => [+p[0].toFixed(5), +p[1].toFixed(5)]);
  const l = pts[pts.length - 1];
  if (step > 1 && (pts.length - 1) % step !== 0) out.push([+l[0].toFixed(5), +l[1].toFixed(5)]);
  return out;
}
function saveRoute(start, end, list) {
  writeStore(KEYS.route, { start, end, savedAt: Date.now(), notes: state.routeNotes,
    routes: list.map((r) => ({ dist: r.dist, dur: r.dur, level: r.level, score: r.score, concerns: r.concerns, detour: !!r.detour, pts: thin(r.pts) })) });
}
function loadSavedRoute(reason) {
  const s = readStore(KEYS.route, null), { start, end } = state.route;
  if (s && start && end && coordKey(s.start.lat, s.start.lon) === coordKey(start.lat, start.lon) && coordKey(s.end.lat, s.end.lon) === coordKey(end.lat, end.lon)) {
    state.routes = s.routes; state.routeSel = 0; state.routeSavedAt = s.savedAt; state.routeNotes = s.notes || [];
    renderRoutes(true);
    setMsg($("routeMsg"), `${reason} Showing the last saved route for these points. Conditions may have changed.`, "warn");
  } else setMsg($("routeMsg"), `${reason} No saved route exists for these points.`, "error");
}

function renderRoutePoints() {
  $("routeStart").textContent = state.route.start ? state.route.start.name : "Not set";
  $("routeEnd").textContent = state.route.end ? state.route.end.name : "Not set";
  if (endLayer && map) map.removeLayer(endLayer);
  endLayer = null;
  if (!map) return;
  endLayer = L.layerGroup().addTo(map);
  for (const [k, letter, color] of [["start", "A", "#7cc4ff"], ["end", "B", "#43a047"]]) {
    const p = state.route[k];
    if (p) L.marker([p.lat, p.lon], { title: p.name, icon: L.divIcon({ className: "fac", iconSize: [24, 24], iconAnchor: [12, 12], popupAnchor: [0, -12],
      html: `<div class="fac-dot" style="background:${color};color:#0b1f3a">${letter}</div>` }) })
      .bindPopup(popupBox(k === "start" ? "Start" : "Destination", p.name)).addTo(endLayer);
  }
}
function setPoint(which) {
  const s = state.selected;
  if (!s) return setMsg($("routeMsg"), "Select a location first (search, city list, map click or GPS).", "warn");
  state.route[which] = { lat: s.lat, lon: s.lon, name: s.name };
  renderRoutePoints();
  setMsg($("routeMsg"), "", "");
}
function routeToHospital() {
  const s = state.selected;
  if (!s) return setMsg($("routeMsg"), "Select your location first.", "warn");
  const hs = state.facilities.filter((f) => f.type === "hospital").map((f) => ({ ...f, km: distKm(s.lat, s.lon, f.lat, f.lon) })).sort((a, b) => a.km - b.km);
  if (!hs.length) return setMsg($("routeMsg"), "No hospital is loaded near this location yet. Wait for facilities to load or use a larger radius.", "warn");
  state.route.start = { lat: s.lat, lon: s.lon, name: s.name };
  state.route.end = { lat: hs[0].lat, lon: hs[0].lon, name: hs[0].name };
  renderRoutePoints();
  planRoute();
}

function renderRoutes(fit) {
  const ul = $("routeList");
  ul.replaceChildren();
  state.routes.forEach((r, i) => {
    const li = h("li", `rt lvl${r.level}${i === state.routeSel ? " sel" : ""}`);
    const b = h("button");
    b.type = "button";
    const head = h("div", "ind-head");
    const title = i === 0 ? (r.level >= 3 ? "Least risky route (not safe)" : "Recommended route") : `Alternative ${i}`;
    head.append(h("strong", "", title + (r.detour ? " (detour)" : "")), h("span", "chip", LEVELS[r.level]));
    b.append(head, h("p", "", `${r.dist.toFixed(0)} km · ${fmtDur(r.dur)}`));
    b.addEventListener("click", () => { state.routeSel = i; renderRoutes(false); });
    li.append(b);
    if (i === state.routeSel) {
      const items = h("ul", "ind-items");
      if (!r.concerns.length) items.append(h("li", "", "No concerns found along this route."));
      r.concerns.slice(0, 8).forEach((c) => items.append(h("li", "", c.text)));
      if (r.concerns.length > 8) items.append(h("li", "", `…and ${r.concerns.length - 8} more`));
      li.append(items);
    }
    ul.append(li);
  });
  if (state.routes.length) setBadge($("routeBadge"), !state.routeSavedAt, state.routeSavedAt || state.routeTime);
  $("routeNotes").textContent = (state.routeNotes || []).join(" ");
  drawRoutes(fit);
}
function drawRoutes(fit) {
  if (routeLayer && map) map.removeLayer(routeLayer);
  routeLayer = null;
  if (!map || !state.routes.length) return;
  routeLayer = L.layerGroup().addTo(map);
  const order = state.routes.map((_, i) => i).sort((a, b) => (a === state.routeSel) - (b === state.routeSel)); // selected drawn last
  for (const i of order) {
    const r = state.routes[i], sel = i === state.routeSel;
    L.polyline(r.pts, { color: RISK_COLORS[r.level], weight: sel ? 7 : 4, opacity: sel ? 0.95 : 0.5, dashArray: sel ? null : "8 8" })
      .on("click", () => { state.routeSel = i; renderRoutes(false); }).addTo(routeLayer);
    if (sel) for (const c of r.concerns) {
      L.circleMarker([c.lat, c.lon], { radius: 8, color: "#fff", weight: 2, fillColor: RISK_COLORS[c.level], fillOpacity: 1 })
        .bindPopup(popupBox(`${LEVELS[c.level]} risk`, c.text)).addTo(routeLayer);
    }
  }
  if (fit) map.fitBounds(L.polyline(state.routes[state.routeSel].pts).getBounds().pad(0.1));
}

function clearRouteUI() {
  state.routeReq++;
  if (state.routeCtrl) state.routeCtrl.abort();
  state.routes = []; state.routeSel = 0; state.routeSavedAt = null; state.routeNotes = [];
  state.route = { start: null, end: null };
  if (routeLayer && map) map.removeLayer(routeLayer);
  routeLayer = null;
  $("routeList").replaceChildren(); $("routeBadge").hidden = true; $("routeNotes").textContent = "";
  $("planBtn").disabled = false;
  setMsg($("routeMsg"), "", "");
  renderRoutePoints();
}

async function planRoute() {
  const { start, end } = state.route, msg = $("routeMsg");
  if (!start || !end) return setMsg(msg, "Set both a start and a destination first.", "warn");
  if (distKm(start.lat, start.lon, end.lat, end.lon) < 0.2) return setMsg(msg, "The start and destination are the same place.", "warn");
  const id = ++state.routeReq;
  if (state.routeCtrl) state.routeCtrl.abort();
  state.routeCtrl = new AbortController();
  const sig = state.routeCtrl.signal;
  if (!navigator.onLine) return loadSavedRoute("You are offline. Planning a new route needs the internet.");
  $("planBtn").disabled = true;
  setMsg(msg, "Finding routes…", "");
  const ctx = { sig, wx: new Map(), quakes: undefined, notes: new Set() };
  try {
    const routes = await osrmRoutes([start, end], sig);
    setMsg(msg, "Checking weather, earthquakes and reported hazards along each route…", "");
    let list = rankRoutes(await evaluateRoutes(routes, ctx));
    if (list[0].level >= 3 && getHazards().length) {
      setMsg(msg, "A reported hazard blocks the best route. Looking for a detour…", "");
      const extra = await detourCandidates(start, end, list[0], getHazards(), sig);
      if (extra.length) list = rankRoutes(await evaluateRoutes([...routes, ...extra], ctx));
    }
    if (id !== state.routeReq) return;
    state.routes = list; state.routeSel = 0; state.routeSavedAt = null; state.routeTime = Date.now(); state.routeNotes = [...ctx.notes];
    saveRoute(start, end, list);
    renderRoutes(true);
    const lv = list[0].level;
    setMsg(msg, lv >= 3 ? "No safe route found: every option passes through a high-risk area. Avoid travel if you can and check official advisories."
      : lv === 2 ? "The best option still has elevated risk. Drive carefully and check official advisories."
      : lv === 1 ? "The best option has minor concerns (see details below)."
      : "No hazards found along the recommended route right now. Conditions can change, so check again before you leave.",
      lv >= 3 ? "error" : lv >= 1 ? "warn" : "");
  } catch (err) {
    if (id !== state.routeReq) return;
    if (err.osrm === "NoRoute") setMsg(msg, "No driving route exists between these points. They may be on different islands or not connected by road.", "error");
    else loadSavedRoute("The routing service could not be reached.");
  } finally {
    if (id === state.routeReq) $("planBtn").disabled = false;
  }
}

/* ---------- 12. Start-up ---------- */
function clearSaved() {
  if (!confirm("Delete all saved locations, reported hazards and saved data from this browser? (Your API key is kept.)")) return;
  Object.values(KEYS).forEach((k) => { try { localStorage.removeItem(k); } catch { /* ignore */ } });
  renderSaved(); renderHazards(); clearRouteUI();
  if (state.selected) refreshAll();
}

function init() {
  initMap();
  renderLocation(); renderSaved(); updateStatus();
  $("keyWarning").hidden = hasKey();
  renderHazards(); renderRoutePoints();
  $("settingsBtn").addEventListener("click", openSettings);
  $("keyWarnBtn").addEventListener("click", openSettings);
  $("closeSettingsBtn").addEventListener("click", () => $("settingsDialog").close());
  $("testKeyBtn").addEventListener("click", testKey);
  $("saveKeyBtn").addEventListener("click", saveKey);
  $("removeKeyBtn").addEventListener("click", removeKey);
  $("showKey").addEventListener("change", (e) => { $("keyInput").type = e.target.checked ? "text" : "password"; });
  $("setStartBtn").addEventListener("click", () => setPoint("start"));
  $("setEndBtn").addEventListener("click", () => setPoint("end"));
  $("hospRouteBtn").addEventListener("click", routeToHospital);
  $("planBtn").addEventListener("click", planRoute);
  $("clearRouteBtn").addEventListener("click", clearRouteUI);
  $("markBtn").addEventListener("click", () => setMarkMode(!state.markMode));

  CITIES.forEach((c, i) => { const o = h("option", "", c.n); o.value = String(i); $("citySelect").append(o); });
  $("citySelect").addEventListener("change", (e) => {
    const c = CITIES[Number(e.target.value)];
    if (c) selectLocation(c.lat, c.lon, c.n);
  });
  for (const c of CONTACTS) {
    const li = h("li"), a = h("a", "", c.n);
    a.href = "tel:" + c.num;
    a.append(h("b", "", c.num));
    li.append(a); $("contacts").append(li);
  }

  $("searchForm").addEventListener("submit", onSearch);
  $("locateBtn").addEventListener("click", locateUser);
  $("clearBtn").addEventListener("click", clearSaved);
  $("refreshBtn").addEventListener("click", refreshAll);
  $("radiusSel").addEventListener("change", refreshAll);
  document.querySelectorAll("[data-type]").forEach((c) => c.addEventListener("change", renderFacilities));
  $("showQuakes").addEventListener("change", (e) => {
    if (!quakeLayer || !map) return;
    if (e.target.checked) quakeLayer.addTo(map); else map.removeLayer(quakeLayer);
  });
  window.addEventListener("offline", updateStatus);
  window.addEventListener("online", () => { updateStatus(); refreshAll(); });

  const last = readStore(KEYS.last, null);
  if (last) selectLocation(Number(last.lat), Number(last.lon), last.name);

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () =>
      navigator.serviceWorker.register("service-worker.js").catch((e) => console.warn("Service worker not registered:", e)));
  }
}

init();
"use strict";
/*
  DIEMS Mindanao service worker.
  - Caches the app files (the "shell") so the page can open offline.
  - Caches map tiles you have already viewed.
  - NEVER caches weather or search API responses, so the app can't show
    old weather as if it were live. Saved weather lives in LocalStorage and
    is clearly labelled "Saved data" by script.js.
*/
const VERSION = "v1";
const SHELL_CACHE = `dmn-shell-${VERSION}`;
const TILE_CACHE = `dmn-tiles-${VERSION}`;
const MAX_TILES = 300;
const LEAFLET = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/";
const SHELL_FILES = [
  "./", "index.html", "style.css", "script.js",
  LEAFLET + "leaflet.css", LEAFLET + "leaflet.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    // allSettled: one failed file must not break the whole install
    await Promise.allSettled(SHELL_FILES.map((f) => cache.add(f)));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter((n) => n !== SHELL_CACHE && n !== TILE_CACHE)
      .map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Live data APIs: always go to the network, never cache.
  if (url.hostname.endsWith("open-meteo.com") || url.hostname === "nominatim.openstreetmap.org") return;

  if (url.hostname.endsWith("tile.openstreetmap.org")) {
    event.respondWith(tileHandler(req));
  } else if (url.origin === self.location.origin) {
    event.respondWith(networkFirst(req));   // network first so edits show while developing
  } else if (url.hostname === "cdnjs.cloudflare.com") {
    event.respondWith(cacheFirst(req));
  }
});

async function networkFirst(req) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === "navigate") {
      const page = await cache.match("index.html");
      if (page) return page;
    }
    return new Response("You are offline and this file was not saved.", { status: 503 });
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(SHELL_CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch {
    return new Response("", { status: 503 });
  }
}

async function tileHandler(req) {
  const cache = await caches.open(TILE_CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res.ok) {
      await cache.put(req, res.clone());
      trimCache(cache, MAX_TILES);
    }
    return res;
  } catch {
    return new Response("", { status: 503 });
  }
}

async function trimCache(cache, max) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}