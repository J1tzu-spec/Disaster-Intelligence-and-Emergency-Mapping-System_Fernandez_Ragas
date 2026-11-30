"use strict";

/* =====================================================
   DIEMS - main script
   Sections: 1 Settings | 2 Helpers | 3 Storage | 4 Status
             5 Map | 6 Selecting a location | 7 Weather
             8 Search | 9 Geolocation | 10 Start-up
   ===================================================== */

/* ---------- 1. Settings ---------- */
const DEFAULT_VIEW = { lat: 7.0731, lon: 125.6128, zoom: 11 }; // Davao City
const KEYS = { weather: "diems.weather", saved: "diems.saved", last: "diems.last" };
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

const state = { selected: null, weatherReq: 0, weatherCtrl: null, lastNominatim: 0, lastWeather: null };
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
  if (state.selected) loadWeather();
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
  window.addEventListener("offline", updateStatus);
  window.addEventListener("online", () => {
    updateStatus();
    if (state.selected) loadWeather(); // refresh automatically when back online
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

"use strict";
/*
  DIEMS service worker.
  - Caches the app files (the "shell") so the page can open offline.
  - Caches map tiles you have already viewed.
  - NEVER caches weather or search API responses, so the app can't show
    old weather as if it were live. Saved weather lives in LocalStorage and
    is clearly labelled "Saved data" by script.js.
*/
const VERSION = "v1";
const SHELL_CACHE = `diems-shell-${VERSION}`;
const TILE_CACHE = `diems-tiles-${VERSION}`;
const MAX_TILES = 300;
const LEAFLET = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/";
const SHELL_FILES = [
  "./", "index.html", "style.css", "script.js", "manifest.json",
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