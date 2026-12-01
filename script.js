"use strict";

/* =====================================================
   DIEMS - main script
   Sections: 1 Settings | 2 Helpers | 3 Storage | 4 Status
             5 Map | 6 Selecting a location | 7 Weather
             8 Search | 9 Geolocation | 10 Start-up
   ===================================================== */

/* ---------- 1. Settings ---------- */
const DEFAULT_VIEW = { lat: 7.0731, lon: 125.6128, zoom: 11 }; // Davao City
const KEYS = { weather: "diems.weather", saved: "diems.saved", last: "diems.last", situation: "diems.situation" };
const MAX_SAVED = 8;
const MAX_WEATHER_CACHE = 20;

// Open-Meteo "WMO weather codes" -> readable text
const WEATHER_CODES = {
  0: "Clear sky", 1: "Mainly clear", 2: "Partly cloudy", 3: "Overcast",
  45: "Fog", 48: "Freezing fog",
  51: "Light drizzle", 53: "Moderate drizzle", 55: "Dense drizzle",
  56: "Light freezing drizzle", 57: "Dense freezing drizzle",
  61: "Slight rain", 63: "Moderate rain", 65: "Heavy rain",
  66: "Light freezing rain", 67: "Heavy freezing rain",
  71: "Slight snow", 73: "Moderate snow", 75: "Heavy snow", 77: "Snow grains",
  80: "Slight rain showers", 81: "Moderate rain showers", 82: "Violent rain showers",
  85: "Slight snow showers", 86: "Heavy snow showers",
  95: "Thunderstorm", 96: "Thunderstorm with slight hail", 99: "Thunderstorm with heavy hail"
};

const state = { selected: null, weatherReq: 0, weatherCtrl: null, sitReq: 0, sitCtrl: null, lastNominatim: 0, lastWeather: null };
let map = null;
let marker = null;

/* ---------- 2. Helpers ---------- */
const $ = (id) => document.getElementById(id);

function setMsg(node, text, type) {
  node.textContent = text;
  node.className = "msg" + (type ? " " + type : "");
  node.hidden = !text;
}
const isValidCoord = (lat, lon) =>
  Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
const coordKey = (lat, lon) => `${lat.toFixed(2)},${lon.toFixed(2)}`; // ~1 km grid
const shortName = (full) => full.split(",").slice(0, 3).join(",").trim();
const fmtTime = (ms) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const fmtDateTime = (ms) => new Date(ms).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

// fetch + JSON + timeout. Throws on HTTP errors so callers can use try/catch.
async function fetchJSON(url, signal, timeoutMs = 10000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  if (signal) signal.addEventListener("abort", () => ctrl.abort());
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// Nominatim policy: max 1 request per second, no autocomplete.
async function nominatimFetch(path) {
  const wait = 1100 - (Date.now() - state.lastNominatim);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  state.lastNominatim = Date.now();
  return fetchJSON("https://nominatim.openstreetmap.org/" + path);
}

/* ---------- 3. LocalStorage ---------- */
function readStore(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}
function writeStore(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ }
}

function addSaved(loc) {
  const key = coordKey(loc.lat, loc.lon);
  const list = readStore(KEYS.saved, []).filter((l) => coordKey(l.lat, l.lon) !== key);
  list.unshift({ lat: loc.lat, lon: loc.lon, name: loc.name });
  writeStore(KEYS.saved, list.slice(0, MAX_SAVED));
  renderSaved();
}

function renderSaved() {
  const list = readStore(KEYS.saved, []);
  const ul = $("savedList");
  ul.replaceChildren();
  if (!list.length) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = "Places you select will be saved here.";
    ul.append(li);
    return;
  }
  for (const loc of list) {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = loc.name;
    const small = document.createElement("small");
    small.textContent = `${loc.lat.toFixed(4)}, ${loc.lon.toFixed(4)}`;
    btn.append(small);
    btn.addEventListener("click", () => selectLocation(loc.lat, loc.lon, loc.name));
    li.append(btn);
    ul.append(li);
  }
}

/* ---------- 4. Connection status ---------- */
function updateStatus() {
  const on = navigator.onLine;
  $("status").className = "status " + (on ? "online" : "offline");
  $("statusText").textContent = on ? "Online" : "Offline: showing saved data";
  if (map) {
    const mm = $("mapMessage");
    mm.hidden = on;
    mm.textContent = "Offline: map areas you have not viewed before may appear blank.";
  }
}

/* ---------- 5. Map ---------- */
function pinIcon() {
  return L.divIcon({
    className: "pin",
    html: '<svg viewBox="0 0 24 24" width="34" height="34"><path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z" fill="#7cc4ff" stroke="#0b1f3a" stroke-width="1.5"/><circle cx="12" cy="10" r="2.6" fill="#0b1f3a"/></svg>',
    iconSize: [34, 34], iconAnchor: [17, 33], popupAnchor: [0, -30]
  });
}

function initMap() {
  if (typeof L === "undefined") {
    const mm = $("mapMessage");
    mm.hidden = false;
    mm.textContent = "The map could not load. Connect to the internet and reload once; after that it can open offline.";
    return;
  }
  map = L.map("map", { zoomControl: true }).setView([DEFAULT_VIEW.lat, DEFAULT_VIEW.lon], DEFAULT_VIEW.zoom);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    crossOrigin: true, // lets the service worker cache tiles safely
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(map);

  map.on("click", (e) => {
    const p = e.latlng.wrap();
    selectLocation(p.lat, p.lng, null, { fly: false, resolveName: true });
  });
  window.addEventListener("resize", () => map.invalidateSize());
}

function popupNode() {
  const s = state.selected;
  const box = document.createElement("div");
  const name = document.createElement("div");
  name.className = "popup-name";
  name.textContent = s.name;
  const c = document.createElement("div");
  c.className = "popup-line";
  c.textContent = `Lat ${s.lat.toFixed(5)}, Lon ${s.lon.toFixed(5)}`;
  const w = document.createElement("div");
  w.className = "popup-line";
  const lw = state.lastWeather;
  w.textContent = lw
    ? `${lw.weather.temperature} ${lw.weather.units.temperature}, ${WEATHER_CODES[lw.weather.code] || "Unknown conditions"}${lw.live ? "" : " (saved)"}`
    : "Weather not loaded";
  box.append(name, c, w);
  return box;
}

function refreshPopup() {
  if (marker && marker.isPopupOpen()) marker.getPopup().setContent(popupNode());
}

function placeMarker(fly) {
  if (!map || !state.selected) return;
  const { lat, lon } = state.selected;
  if (!marker) {
    marker = L.marker([lat, lon], { icon: pinIcon(), title: "Selected location" })
      .addTo(map)
      .bindPopup(() => popupNode());
  } else {
    marker.setLatLng([lat, lon]);
  }
  if (fly) map.setView([lat, lon], Math.max(map.getZoom(), 12));
  else map.panTo([lat, lon]);
  marker.openPopup();
}

/* ---------- 6. Selecting a location ---------- */
function renderLocation() {
  const s = state.selected;
  $("locName").textContent = s ? s.name : "Nothing selected yet. Search for a place, click the map, or use your location.";
  $("lat").textContent = s ? s.lat.toFixed(5) : "–";
  $("lon").textContent = s ? s.lon.toFixed(5) : "–";
}

function selectLocation(lat, lon, name, opts = {}) {
  const { fly = true, resolveName = false } = opts;
  lat = Number(lat); lon = Number(lon);
  if (!isValidCoord(lat, lon)) {
    setMsg($("searchMsg"), "Those coordinates are not valid.", "error");
    return;
  }
  state.selected = { lat, lon, name: name || `Pinned point (${lat.toFixed(4)}, ${lon.toFixed(4)})` };
  state.lastWeather = null;
  renderLocation();
  placeMarker(fly);
  addSaved(state.selected);
  writeStore(KEYS.last, state.selected);
  $("results").replaceChildren();
  loadWeather();
  loadSituation();
  if (resolveName && !name) reverseGeocode(state.selected);
}

async function reverseGeocode(sel) {
  if (!navigator.onLine) return;
  try {
    const data = await nominatimFetch(`reverse?format=jsonv2&zoom=14&accept-language=en&lat=${sel.lat}&lon=${sel.lon}`);
    const cur = state.selected;
    if (!cur || cur.lat !== sel.lat || cur.lon !== sel.lon || !data.display_name) return;
    cur.name = shortName(data.display_name);
    renderLocation();
    addSaved(cur);
    writeStore(KEYS.last, cur);
    refreshPopup();
  } catch { /* keep the "Pinned point" name */ }
}

/* ---------- 7. Weather (Open-Meteo) ---------- */
function clearWeatherCards() {
  for (const id of ["tempVal", "rainVal", "windVal", "condVal"]) $(id).textContent = "–";
  $("weatherBadge").hidden = true;
}

function renderWeather(entry, live) {
  const w = entry.weather;
  $("tempVal").textContent = `${w.temperature} ${w.units.temperature}`;
  $("rainVal").textContent = `${w.rain} ${w.units.rain}`;
  $("windVal").textContent = `${w.wind} ${w.units.wind}`;
  $("condVal").textContent = WEATHER_CODES[w.code] || "Unknown conditions";
  const badge = $("weatherBadge");
  badge.hidden = false;
  badge.className = "badge " + (live ? "live" : "saved");
  badge.textContent = live
    ? `Live data, retrieved ${fmtTime(entry.savedAt)}`
    : `Saved data from ${fmtDateTime(entry.savedAt)}. Not live and may be out of date.`;
  state.lastWeather = { weather: w, live };
  refreshPopup();
}

function showSavedWeatherOrError(reason) {
  const { lat, lon } = state.selected;
  const entry = readStore(KEYS.weather, {})[coordKey(lat, lon)];
  if (entry) {
    renderWeather(entry, false);
    setMsg($("weatherMsg"), `${reason} Showing the last saved weather for this area.`, "warn");
  } else {
    clearWeatherCards();
    setMsg($("weatherMsg"), `${reason} No saved weather exists for this location yet. Connect to the internet to load it.`, "error");
  }
}

function saveWeather(lat, lon, weather) {
  const cache = readStore(KEYS.weather, {});
  cache[coordKey(lat, lon)] = { weather, savedAt: Date.now() };
  const keep = Object.entries(cache).sort((a, b) => b[1].savedAt - a[1].savedAt).slice(0, MAX_WEATHER_CACHE);
  writeStore(KEYS.weather, Object.fromEntries(keep));
}

async function loadWeather() {
  if (!state.selected) return;
  const { lat, lon } = state.selected;
  const id = ++state.weatherReq;
  if (state.weatherCtrl) state.weatherCtrl.abort(); // cancel the previous request
  state.weatherCtrl = new AbortController();

  if (!navigator.onLine) {
    showSavedWeatherOrError("You are offline.");
    return;
  }
  setMsg($("weatherMsg"), "Loading weather…", "");
  const params = new URLSearchParams({
    latitude: lat.toFixed(4), longitude: lon.toFixed(4),
    current: "temperature_2m,precipitation,wind_speed_10m,weather_code",
    timezone: "auto"
  });
  try {
    const data = await fetchJSON("https://api.open-meteo.com/v1/forecast?" + params, state.weatherCtrl.signal);
    if (id !== state.weatherReq) return; // a newer selection replaced this one
    const c = data.current;
    if (!c || typeof c.temperature_2m !== "number") throw new Error("Unexpected response");
    const weather = {
      temperature: c.temperature_2m, rain: c.precipitation, wind: c.wind_speed_10m, code: c.weather_code,
      units: {
        temperature: data.current_units.temperature_2m, rain: data.current_units.precipitation,
        wind: data.current_units.wind_speed_10m
      }
    };
    const entry = { weather, savedAt: Date.now() };
    saveWeather(lat, lon, weather);
    renderWeather(entry, true);
    setMsg($("weatherMsg"), "", "");
  } catch (err) {
    if (id !== state.weatherReq) return;
    const reason = err.status === 429
      ? "The weather service is busy. Wait a minute and try again."
      : err.name === "AbortError"
        ? "The weather request timed out."
        : "Weather could not be retrieved right now.";
    showSavedWeatherOrError(reason);
  }
}

/* ---------- 7b. Situation check (hazard indicators) ----------
   DIEMS cannot "detect" a disaster. It gathers public data for the area and
   applies simple, visible rules to show how much attention conditions deserve.
   Sources: Open-Meteo (24 h forecast), USGS (earthquakes), NASA EONET (events). */
const LEVELS = ["Normal", "Watch", "Elevated", "High"];
const LEVEL_TEXT = [
  "No significant hazard indicators found for this area.",
  "Some indicators are worth monitoring.",
  "Elevated indicators found. Check official updates.",
  "High indicators found. Check official advisories now."
];
const QUAKE_RADIUS_KM = 300;
const EVENT_BOX_DEG = 3; // about 330 km each way
const SEVERE_EVENT_TYPES = ["severeStorms", "volcanoes", "floods", "landslides"];
let hazardLayer = null;

function rainLevel(total, peak) {
  if (total >= 100 || peak >= 30) return 3;
  if (total >= 50 || peak >= 15) return 2;
  if (total >= 25 || peak >= 7.5) return 1;
  return 0;
}
const gustLevel = (g) => (g >= 90 ? 3 : g >= 60 ? 2 : g >= 40 ? 1 : 0);
const heatLevel = (t) => (t >= 52 ? 3 : t >= 42 ? 2 : t >= 38 ? 1 : 0);
const quakeLevel = (m) => (m >= 6 ? 3 : m >= 5 ? 2 : m >= 4 ? 1 : 0);

async function getForecastIndicators(lat, lon, signal) {
  const params = new URLSearchParams({
    latitude: lat.toFixed(4), longitude: lon.toFixed(4),
    hourly: "precipitation,wind_gusts_10m,weather_code,apparent_temperature",
    forecast_hours: "24", timezone: "auto"
  });
  const data = await fetchJSON("https://api.open-meteo.com/v1/forecast?" + params, signal);
  const h = data.hourly;
  if (!h || !Array.isArray(h.precipitation)) throw new Error("Unexpected response");
  const nums = (a) => (a || []).filter(Number.isFinite);
  const rain = nums(h.precipitation), gusts = nums(h.wind_gusts_10m);
  const feels = nums(h.apparent_temperature), codes = nums(h.weather_code);
  if (!rain.length) throw new Error("No forecast values");
  const total = rain.reduce((a, b) => a + b, 0);
  const peak = Math.max(...rain);
  const gust = gusts.length ? Math.max(...gusts) : 0;
  const feel = feels.length ? Math.max(...feels) : null;
  const storm = codes.includes(96) || codes.includes(99) ? 2 : codes.includes(95) ? 1 : 0;
  return [
    { title: "Heavy rain and flooding", level: rainLevel(total, peak),
      summary: `${total.toFixed(1)} mm expected in the next 24 hours (peak ${peak.toFixed(1)} mm/h).`,
      rule: "Watch: 25 mm or 7.5 mm/h. Elevated: 50 mm or 15 mm/h. High: 100 mm or 30 mm/h." },
    { title: "Strong wind", level: gustLevel(gust),
      summary: `Gusts up to ${gust.toFixed(0)} km/h expected in the next 24 hours.`,
      rule: "Watch: 40 km/h. Elevated: 60 km/h. High: 90 km/h." },
    { title: "Thunderstorms", level: storm,
      summary: storm ? "Thunderstorm conditions are in the 24-hour forecast." : "No thunderstorms in the 24-hour forecast.",
      rule: "Watch: thunderstorm. Elevated: thunderstorm with hail." },
    { title: "Heat", level: feel === null ? 0 : heatLevel(feel),
      summary: feel === null ? "No feels-like temperature data." : `Feels-like temperature up to ${feel.toFixed(0)} °C.`,
      rule: "Watch: 38 °C. Elevated: 42 °C. High: 52 °C." }
  ];
}

async function getQuakeIndicator(lat, lon, signal) {
  const start = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
  const params = new URLSearchParams({
    format: "geojson", latitude: lat.toFixed(4), longitude: lon.toFixed(4),
    maxradiuskm: String(QUAKE_RADIUS_KM), starttime: start, minmagnitude: "2.5",
    orderby: "magnitude", limit: "30"
  });
  const data = await fetchJSON("https://earthquake.usgs.gov/fdsnws/event/1/query?" + params, signal);
  if (!Array.isArray(data.features)) throw new Error("Unexpected response");
  const quakes = data.features
    .filter((f) => f.geometry && f.properties && Number.isFinite(f.properties.mag))
    .map((f) => ({ lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0],
      mag: f.properties.mag, place: f.properties.place || "Unknown place", time: f.properties.time }));
  const max = quakes.length ? quakes[0].mag : 0; // sorted strongest first
  const count = quakes.length >= 30 ? "30+" : String(quakes.length);
  return {
    quakes,
    indicator: {
      title: "Earthquakes", level: quakeLevel(max),
      summary: quakes.length
        ? `${count} earthquake(s) of M2.5+ within ${QUAKE_RADIUS_KM} km in the past 7 days. Strongest: M${max.toFixed(1)}.`
        : `No earthquakes of M2.5+ within ${QUAKE_RADIUS_KM} km in the past 7 days.`,
      items: quakes.slice(0, 3).map((q) => `M${q.mag.toFixed(1)}, ${q.place} (${fmtDateTime(q.time)})`),
      rule: "Based on the strongest quake. Watch: M4+. Elevated: M5+. High: M6+. Source: USGS."
    }
  };
}

async function getEventIndicator(lat, lon, signal) {
  const d = EVENT_BOX_DEG;
  const bbox = [lon - d, lat + d, lon + d, lat - d].map((n) => n.toFixed(3)).join(",");
  const data = await fetchJSON(`https://eonet.gsfc.nasa.gov/api/v3/events?status=open&days=30&bbox=${bbox}`, signal);
  if (!Array.isArray(data.events)) throw new Error("Unexpected response");
  const events = [];
  for (const ev of data.events) {
    const g = ev.geometry && ev.geometry[ev.geometry.length - 1];
    if (!g) continue;
    const c = g.type === "Point" ? g.coordinates : g.coordinates && g.coordinates[0] && g.coordinates[0][0];
    if (!Array.isArray(c) || !Number.isFinite(c[0]) || !Number.isFinite(c[1])) continue;
    const cat = (ev.categories && ev.categories[0]) || {};
    events.push({ lat: c[1], lon: c[0], title: ev.title, catId: cat.id || "", cat: cat.title || "Event" });
  }
  const severe = events.some((e) => SEVERE_EVENT_TYPES.includes(e.catId));
  return {
    events,
    indicator: {
      title: "Nearby natural events", level: events.length ? (severe ? 2 : 1) : 0,
      summary: events.length
        ? `${events.length} open event(s) tracked by NASA EONET within about 330 km.`
        : "No open events tracked by NASA EONET nearby in the past 30 days.",
      items: events.slice(0, 4).map((e) => `${e.cat}: ${e.title}`),
      rule: "Watch: any open event. Elevated: storm, volcano, flood or landslide. Source: NASA EONET."
    }
  };
}

function clearHazardLayer() {
  if (hazardLayer && map) map.removeLayer(hazardLayer);
  hazardLayer = null;
}

function textPopup(title, line) {
  const box = document.createElement("div");
  const t = document.createElement("div");
  t.className = "popup-name";
  t.textContent = title;
  const l = document.createElement("div");
  l.className = "popup-line";
  l.textContent = line;
  box.append(t, l);
  return box;
}

function drawHazards(res) {
  clearHazardLayer();
  if (!map || !state.selected) return;
  const { lat, lon } = state.selected;
  hazardLayer = L.layerGroup();
  L.circle([lat, lon], { radius: QUAKE_RADIUS_KM * 1000, color: "#0b1f3a", weight: 1,
    dashArray: "6 6", fill: false, interactive: false }).addTo(hazardLayer);
  for (const q of res.quakes) {
    L.circleMarker([q.lat, q.lon], { radius: 4 + q.mag * 2, color: "#7a0019", weight: 1,
      fillColor: "#ff4d4d", fillOpacity: 0.6 })
      .bindPopup(textPopup(`Earthquake M${q.mag.toFixed(1)}`, `${q.place}. ${fmtDateTime(q.time)}`))
      .addTo(hazardLayer);
  }
  for (const e of res.events) {
    L.circleMarker([e.lat, e.lon], { radius: 8, color: "#8a5a00", weight: 2,
      fillColor: "#f5b942", fillOpacity: 0.7 })
      .bindPopup(textPopup(e.title, e.cat))
      .addTo(hazardLayer);
  }
  if ($("showHazards").checked) hazardLayer.addTo(map);
}

function clearSituationUI() {
  $("sitBanner").hidden = true;
  $("sitBadge").hidden = true;
  $("indicators").replaceChildren();
}

function renderSituation(res, live) {
  const known = res.indicators.filter((i) => i.level !== null);
  const overall = Math.max(0, ...known.map((i) => i.level));
  const banner = $("sitBanner");
  banner.hidden = false;
  banner.className = "sit-banner lvl" + overall;
  $("sitLevel").textContent = LEVELS[overall];
  $("sitText").textContent = LEVEL_TEXT[overall] +
    (known.length < res.indicators.length ? " Some data sources were unavailable." : "");

  const badge = $("sitBadge");
  badge.hidden = false;
  badge.className = "badge " + (live ? "live" : "saved");
  badge.textContent = live
    ? `Live data, retrieved ${fmtTime(res.savedAt)}`
    : `Saved data from ${fmtDateTime(res.savedAt)}. Not live and may be out of date.`;

  const ul = $("indicators");
  ul.replaceChildren();
  for (const i of res.indicators) {
    const li = document.createElement("li");
    li.className = "ind lvl" + (i.level === null ? "x" : i.level);
    const head = document.createElement("div");
    head.className = "ind-head";
    const chip = document.createElement("span");
    chip.className = "chip";
    chip.textContent = i.level === null ? "No data" : LEVELS[i.level];
    const title = document.createElement("strong");
    title.textContent = i.title;
    head.append(title, chip);
    const sum = document.createElement("p");
    sum.textContent = i.summary;
    li.append(head, sum);
    if (i.items && i.items.length) {
      const items = document.createElement("ul");
      items.className = "ind-items";
      for (const t of i.items) {
        const it = document.createElement("li");
        it.textContent = t;
        items.append(it);
      }
      li.append(items);
    }
    if (i.rule) {
      const rule = document.createElement("small");
      rule.textContent = i.rule;
      li.append(rule);
    }
    ul.append(li);
  }
  drawHazards(res);
}

function showSavedSituationOrError(reason) {
  const { lat, lon } = state.selected;
  const entry = readStore(KEYS.situation, {})[coordKey(lat, lon)];
  if (entry) {
    renderSituation(entry, false);
    setMsg($("sitMsg"), `${reason} Showing the last saved situation check for this area.`, "warn");
  } else {
    clearSituationUI();
    setMsg($("sitMsg"), `${reason} No saved situation check exists for this location yet.`, "error");
  }
}

async function loadSituation() {
  if (!state.selected) return;
  const { lat, lon } = state.selected;
  const id = ++state.sitReq;
  if (state.sitCtrl) state.sitCtrl.abort();
  state.sitCtrl = new AbortController();
  clearHazardLayer();

  if (!navigator.onLine) return showSavedSituationOrError("You are offline.");
  setMsg($("sitMsg"), "Checking forecast, earthquakes and nearby events…", "");
  const sig = state.sitCtrl.signal;
  const [f, q, e] = await Promise.allSettled([
    getForecastIndicators(lat, lon, sig), getQuakeIndicator(lat, lon, sig), getEventIndicator(lat, lon, sig)
  ]);
  if (id !== state.sitReq) return; // a newer selection replaced this one

  if (f.status === "rejected" && q.status === "rejected" && e.status === "rejected") {
    return showSavedSituationOrError("The situation check could not be retrieved.");
  }
  const none = (title) => ({ title, level: null, summary: "This source could not be reached." });
  const res = { indicators: [], quakes: [], events: [], savedAt: Date.now() };
  if (f.status === "fulfilled") res.indicators.push(...f.value); else res.indicators.push(none("Weather forecast indicators"));
  if (q.status === "fulfilled") { res.indicators.push(q.value.indicator); res.quakes = q.value.quakes; }
  else res.indicators.push(none("Earthquakes"));
  if (e.status === "fulfilled") { res.indicators.push(e.value.indicator); res.events = e.value.events; }
  else res.indicators.push(none("Nearby natural events"));

  const cache = readStore(KEYS.situation, {});
  cache[coordKey(lat, lon)] = res;
  const keep = Object.entries(cache).sort((a, b) => b[1].savedAt - a[1].savedAt).slice(0, 10);
  writeStore(KEYS.situation, Object.fromEntries(keep));

  renderSituation(res, true);
  setMsg($("sitMsg"), "", "");
}

/* ---------- 8. Search (Nominatim) ---------- */
async function onSearch(e) {
  e.preventDefault();
  const msg = $("searchMsg");
  const q = $("searchInput").value.trim().replace(/\s+/g, " ");
  $("results").replaceChildren();

  if (q.length < 2) return setMsg(msg, "Type at least 2 characters.", "error");
  if (!/[\p{L}\p{N}]/u.test(q)) return setMsg(msg, "Use letters or numbers in your search.", "error");
  if (!navigator.onLine) {
    return setMsg(msg, "Search needs an internet connection. You can still pick a saved location below.", "warn");
  }

  const btn = $("searchBtn");
  btn.disabled = true;
  setMsg(msg, "Searching…", "");
  try {
    const params = new URLSearchParams({ q, format: "jsonv2", limit: "5", "accept-language": "en" });
    if ($("phOnly").checked) params.set("countrycodes", "ph");
    const results = await nominatimFetch("search?" + params);
    if (!Array.isArray(results) || !results.length) {
      return setMsg(msg, "No places found. Check the spelling or add the city name.", "warn");
    }
    setMsg(msg, "Choose a result:", "");
    for (const r of results) {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = r.display_name;
      b.addEventListener("click", () => {
        setMsg(msg, "", "");
        selectLocation(parseFloat(r.lat), parseFloat(r.lon), shortName(r.display_name));
      });
      li.append(b);
      $("results").append(li);
    }
  } catch (err) {
    setMsg(msg, err.status === 429
      ? "Too many searches. Wait a few seconds and try again."
      : "Search failed. Check your connection and try again.", "error");
  } finally {
    btn.disabled = false;
  }
}

/* ---------- 9. Geolocation ---------- */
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
      const text = {
        1: "Location permission was denied. Allow location access in your browser settings, or search for a place instead.",
        2: "Your position is unavailable right now. Try again, or search for a place.",
        3: "Finding your location took too long. Try again."
      }[err.code] || "Your location could not be found.";
      setMsg(msg, text, "error");
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
  );
}

/* ---------- 10. Start-up ---------- */
function clearSaved() {
  if (!confirm("Delete all saved locations and saved weather from this browser?")) return;
  Object.values(KEYS).forEach((k) => { try { localStorage.removeItem(k); } catch { /* ignore */ } });
  renderSaved();
  if (state.selected) { loadWeather(); loadSituation(); }
  else setMsg($("weatherMsg"), "Saved data cleared. Select a location to see its weather.", "");
}

function init() {
  initMap();
  renderLocation();
  renderSaved();
  updateStatus();

  $("searchForm").addEventListener("submit", onSearch);
  $("locateBtn").addEventListener("click", locateUser);
  $("clearBtn").addEventListener("click", clearSaved);
  $("sitBtn").addEventListener("click", loadSituation);
  $("showHazards").addEventListener("change", (e) => {
    if (!hazardLayer || !map) return;
    if (e.target.checked) hazardLayer.addTo(map); else map.removeLayer(hazardLayer);
  });
  window.addEventListener("offline", updateStatus);
  window.addEventListener("online", () => {
    updateStatus();
    if (state.selected) { loadWeather(); loadSituation(); } // refresh automatically when back online
  });

  const last = readStore(KEYS.last, null);
  if (last && isValidCoord(Number(last.lat), Number(last.lon))) {
    selectLocation(Number(last.lat), Number(last.lon), last.name, { fly: true });
  }

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () =>
      navigator.serviceWorker.register("service-worker.js").catch((e) => console.warn("Service worker not registered:", e)));
  }
}

init();