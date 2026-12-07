'use strict';
/* NMDIEMS – Northern Mindanao (Region X) only. No mock data: every value comes from a live/official source. */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const PROVS = ['Bukidnon', 'Camiguin', 'Lanao del Norte', 'Misamis Occidental', 'Misamis Oriental'];
const MGB = { // DENR-MGB public services hosted by GeoRiskPH (ULAP)
  ls: 'https://ulap-hazards.georisk.gov.ph/arcgis/rest/services/MGBPublic/RainInducedLandslide/MapServer',
  fl: 'https://ulap-hazards.georisk.gov.ph/arcgis/rest/services/MGBPublic/Flood/MapServer'
};
const NOHAZ = 'No hazard data for this location.';
const COL = { 'very high': '#7f1d1d', high: '#EF4444', moderate: '#FACC15', low: '#4ADE80' };
const S = { loc: null, regions: [], bounds: null, src: {}, ac: null };
let map, marker, QL, FAC, FL, LS, outline, LC, LG;
const FW = { low: 'Low – water under 0.5 m (below the knee)', moderate: 'Moderate – 0.5 to 1 m (up to the waist)', high: 'High – 1 to 2 m (up to the head)', 'very high': 'Very high – over 2 m (above the head)' };
const LW = { low: 'Low – soil unlikely to slip', moderate: 'Moderate – may slip in heavy rain', high: 'High – likely to slip in heavy rain', 'very high': 'Very high – very likely to slip in heavy rain' };
const NL = ['very high', 'high', 'moderate', 'low'];
const LGD = {};
function svcLegend(svc) {
  if (!(svc in LGD)) { LGD[svc] = null; getJSON(svc + '/legend?f=json').then(d => { LGD[svc] = (d.layers || []).flatMap(l => l.legend || []).map(x => ({ label: x.label, img: `data:${x.contentType};base64,${x.imageData}` })); }).catch(() => { LGD[svc] = []; }).finally(() => LG && LG.update()); }
  return LGD[svc];
}
function hzRows(svc, words) {
  const L = svcLegend(svc), key = t => NL.find(k => new RegExp(k, 'i').test(t));
  if (L && L.length) return [...L].sort((a, b) => NL.indexOf(key(b.label) || 'low') - NL.indexOf(key(a.label) || 'low')).map(x => `<div><img alt="" src="${x.img}">${esc(words[key(x.label)] || x.label)}</div>`).join('');
  return ['low', 'moderate', 'high', 'very high'].map(k => `<div><span class="dot" style="background:${COL[k]}"></span>${words[k]}</div>`).join('');
}


/* ---------- helpers ---------- */
const kv = p => '<dl>' + p.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('') + '</dl>';
const card = (id, h) => { $('#' + id + ' .b').innerHTML = h; };
const loading = id => card(id, '<p class="mut">Loading…</p>');
const fail = (id) => card(id, '<p class="mut">No data available.</p>');
const ph = d => new Date(d).toLocaleString('en-PH', { timeZone: 'Asia/Manila' });
const toast = m => { const t = $('#toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => t.style.display = 'none', 5000); };
const km = (a, b, c, d) => { const r = x => x * Math.PI / 180, h = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };
const lvl = p => { for (const v of Object.values(p || {})) { const m = /^\s*(very high|high|moderate|low)\b/i.exec(String(v)); if (m) return m[1].toLowerCase(); } return null; };
const src = (n, ok) => { if (ok) S.src[n] = { t: new Date() }; else delete S.src[n]; srcCard(); };
async function getJSON(u, sig, opt) {
  const r = await fetch(u, { signal: sig, ...opt });
  if (!r.ok) throw new Error('HTTP ' + r.status + (r.status === 429 ? ' (rate limited)' : ''));
  try { return await r.json(); } catch { throw new Error('Invalid JSON response'); }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- Region X boundary (Nominatim/OSM province polygons) + point-in-polygon ---------- */
const inRing = (x, y, r) => { let o = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [a, b] = r[i], [c, d] = r[j]; if ((b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a) o = !o; } return o; };
const inPoly = (x, y, p) => inRing(x, y, p[0]) && !p.slice(1).some(h => inRing(x, y, h));
const prov = (lat, lon) => { for (const r of S.regions) if (r.polys.some(p => inPoly(lon, lat, p))) return r.name; return null; };
async function loadRegion() {
  let c = null;
  try { c = JSON.parse(localStorage.nmdiems_region); } catch { }
  if (!c || c.length !== 5) {
    c = [];
    for (const p of PROVS) {
      $('#status').textContent = `Loading Region X boundary… ${c.length}/5 (${p})`;
      for (const q of [p + ' province', p]) {
        try {
          const r = await getJSON(`https://nominatim.openstreetmap.org/search?format=jsonv2&polygon_geojson=1&polygon_threshold=0.01&countrycodes=ph&limit=8&q=${encodeURIComponent(q)}`, AbortSignal.timeout(30000));
          const g = r.find(x => /Polygon/.test(x.geojson?.type) && x.display_name.includes(p));
          if (g) { c.push({ name: p, geo: g.geojson }); await sleep(1100); break; }
          S.regionErr = p + ': no polygon returned';
        } catch (e) { S.regionErr = p + ': ' + (e.name === 'TimeoutError' ? 'timed out' : e.message); }
        await sleep(1100); // Nominatim usage policy: max 1 req/sec
      }
    }
    if (c.length === 5) try { localStorage.nmdiems_region = JSON.stringify(c); } catch { }
  }
  S.regions = c.map(r => ({ name: r.name, geo: r.geo, polys: r.geo.type === 'Polygon' ? [r.geo.coordinates] : r.geo.coordinates }));
  if (S.regions.length !== 5) throw new Error('Region X boundary could not be loaded (' + S.regions.length + '/5 provinces). Last error: ' + (S.regionErr || 'unknown') + '. Run it from http://localhost (Live Server), not file://');
  let b = L.latLngBounds([]);
  S.regions.forEach(r => r.polys.forEach(p => p[0].forEach(([x, y]) => b.extend([y, x]))));
  S.bounds = b;
}

/* ---------- map ---------- */
const ExportLayer = L.TileLayer.extend({
  getTileUrl(c) { const R = 20037508.34, n = 2 ** this._getZoomForUrl(), w = 2 * R / n, x0 = -R + c.x * w, y1 = R - c.y * w;
    return `${this.options.svc}/export?bbox=${x0},${y1 - w},${x0 + w},${y1}&bboxSR=3857&imageSR=3857&size=256,256&format=png32&transparent=true&f=image`; }
});
function initMap() {
  map = L.map('map', { minZoom: 8 }).setView([8.4, 124.6], 8);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map);
  QL = L.layerGroup().addTo(map); FAC = L.layerGroup().addTo(map); FL = new ExportLayer('', { svc: MGB.fl, opacity: .6, attribution: 'Hazard: DENR-MGB / GeoRiskPH' });
  LS = new ExportLayer('', { svc: MGB.ls, opacity: .6, attribution: 'Hazard: DENR-MGB / GeoRiskPH' });
  outline = L.layerGroup().addTo(map);
  LG = L.control({ position: 'bottomleft' });
  LG.onAdd = () => (LG.div = L.DomUtil.create('div', 'legend'));
  LG.update = () => {
    const rows = a => a.map(([t, c]) => `<div><span class="dot" style="background:${c}"></span>${t}</div>`).join('');
    const P = [[QL, 'Earthquake strength', () => rows([['Weak (under 4)', '#21C7A8'], ['Moderate (4 to 4.9)', '#F59E0B'], ['Strong (5 or more)', '#EF4444']])],
      [LS, 'Landslide risk', () => hzRows(MGB.ls, LW)],
      [FL, 'Flood risk – how deep the water can get', () => hzRows(MGB.fl, FW)],
      [FAC, 'Emergency facilities', () => rows([['Hospital / health center', '#EF4444'], ['Fire station', '#F59E0B'], ['Police station', '#00B8D9']])]].filter(p => map.hasLayer(p[0]));
    LG.div.style.display = P.length ? '' : 'none';
    LG.div.innerHTML = P.map(p => `<b>${p[1]}</b>${p[2]()}`).join('<hr>');
  };
  LG.addTo(map);
  map.on('overlayadd overlayremove', LG.update);
  map.on('click', async e => {
    if (!S.ready) return;
    const { lat, lng } = e.latlng, p = prov(lat, lng);
    if (!p) return toast('That point is outside Northern Mindanao (Region X) and is not supported.');
    let name = `Selected point (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
    try { const r = await getJSON(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=14&lat=${lat}&lon=${lng}`); if (r.display_name) name = r.display_name.split(',').slice(0, 2).join(','); } catch { }
    select({ lat, lon: lng, name, prov: p });
  });
  map.on('moveend', floodView); map.on('overlayadd', e => { if (e.layer === FL) floodView(); });
}
function drawRegion() {
  outline.clearLayers();
  S.regions.forEach(r => L.geoJSON(r.geo, { style: { color: '#00B8D9', weight: 1.5, fill: false, dashArray: '4' } }).bindTooltip(r.name, { sticky: true }).addTo(outline));
  map.fitBounds(S.bounds); map.setMaxBounds(S.bounds.pad(.15));
}

/* ---------- search (Nominatim, validated against Region X) ---------- */
const cache = new Map();
$('#sf').onsubmit = async e => {
  e.preventDefault();
  if (!S.ready) return toast('Region X boundary is still loading.');
  const q = $('#q').value.trim().replace(/\s+/g, ' ');
  if (q.length < 3) return toast('Enter at least 3 characters.');
  const b = S.bounds;
  const u = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=15&countrycodes=ph&viewbox=${b.getWest()},${b.getNorth()},${b.getEast()},${b.getSouth()}&q=${encodeURIComponent(q)}`;
  try {
    $('#status').textContent = 'Searching…';
    let r = cache.get(u); if (!r) { r = await getJSON(u); cache.set(u, r); }
    if (!r.length) return toast(`“${q}” was not found.`);
    const hit = r.map(x => ({ x, p: prov(+x.lat, +x.lon) })).find(o => o.p);
    if (!hit) return toast(`“${q}” is outside Northern Mindanao (Region X) and is not supported.`);
    const x = hit.x;
    select({ lat: +x.lat, lon: +x.lon, name: x.display_name.split(',').slice(0, 3).join(','), prov: hit.p });
  } catch (err) { toast('Search failed: ' + err.message); }
  finally { $('#status').textContent = ''; }
};

/* ---------- selection → refresh everything ---------- */
function select(l) {
  S.loc = l; S.ac?.abort(); const sig = (S.ac = new AbortController()).signal;
  S.wx = S.ls = S.fl = S.fac = null;
  if (marker) marker.remove();
  marker = L.marker([l.lat, l.lon]).addTo(map).bindPopup(`<b>${esc(l.name)}</b><br>${esc(l.prov)}<br>${l.lat.toFixed(5)}, ${l.lon.toFixed(5)}`).openPopup();
  map.flyTo([l.lat, l.lon], 12);
  ['c-weather', 'c-quake', 'c-ls', 'c-fl', 'c-alerts', 'c-volc', 'c-fac'].forEach(loading); over(); rep();
  const run = async (id, fn) => { try { await fn(l, sig); } catch (e) { if (e.name === 'AbortError') return; fail(id); src(id, false); } over(); rep(); };
  run('c-weather', weather); run('c-quake', quakes); run('c-ls', ls => hazard(ls, 'ls')); run('c-fl', fl => hazard(fl, 'fl')); run('c-alerts', alerts); run('c-volc', eonet); nowcast('c-ls', 'global_landslide_nowcast', sig); nowcast('c-fl', 'flood_nowcast', sig); run('c-fac', facilities);
}

/* ---------- weather (OpenWeather /data/2.5/weather – available on the free plan) ---------- */
const key = () => sessionStorage.nmdiems_key || '';
const owUrl = (lat, lon) => `https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lon}&units=metric&appid=${encodeURIComponent(key())}`;
const dir = d => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(d / 45) % 8];
async function weather(l, sig) {
  if (!key()) { card('c-weather', '<p class="warn">OpenWeather API key required. Please configure your API key in Settings to activate live weather monitoring.</p>'); src('OpenWeather', false); return; }
  let d;
  try { d = await getJSON(owUrl(l.lat, l.lon), sig); }
  catch (e) { if (/401/.test(e.message)) { card('c-weather', '<p class="err">Invalid OpenWeather API key (HTTP 401). Check Settings. New keys can take a while to activate.</p>'); src('OpenWeather', false, 'Invalid key'); return; } throw e; }
  const t = s => new Date(s * 1000).toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit' });
  const w = d.weather?.[0] || {}, rain = d.rain ? (d.rain['1h'] ?? d.rain['3h']) + ' mm (' + (d.rain['1h'] != null ? '1 h' : '3 h') + ')' : 'None reported';
  S.wx = { temp: d.main?.temp, desc: w.description, fetched: new Date(), obs: d.dt, txt: `${d.main?.temp} °C, ${w.description}, humidity ${d.main?.humidity}%, wind ${d.wind?.speed} m/s` };
  card('c-weather', `<div class="row"><img width="64" height="64" alt="" src="https://openweathermap.org/img/wn/${esc(w.icon)}@2x.png"><div><span class="big">${d.main?.temp?.toFixed(1)}°C</span><br><span style="text-transform:capitalize">${esc(w.main)} – ${esc(w.description)}</span></div></div>` +
    kv([['Feels like', d.main?.feels_like?.toFixed(1) + ' °C'], ['Humidity', d.main?.humidity + ' %'], ['Wind', d.wind?.speed + ' m/s ' + (d.wind?.deg != null ? dir(d.wind.deg) + ' (' + d.wind.deg + '°)' : '')],
      ['Pressure', d.main?.pressure + ' hPa'], ['Visibility', d.visibility != null ? (d.visibility / 1000).toFixed(1) + ' km' : 'n/a'], ['Cloud cover', d.clouds?.all + ' %'],
      ['Rainfall', rain], ['Sunrise / Sunset', d.sys?.sunrise ? t(d.sys.sunrise) + ' / ' + t(d.sys.sunset) + ' PHT' : 'n/a'], ['Observed', ph(d.dt * 1000)], ['Retrieved', ph(S.wx.fetched)]]));
  src('OpenWeather', true);
}

/* ---------- earthquakes (USGS catalogue filtered by Region X polygons) ---------- */
async function quakes(l, sig) {
  if (!S.eq || Date.now() - S.eq.t > 3e5) {
    const b = S.bounds, from = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
    const d = await getJSON(`https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&starttime=${from}&minmagnitude=2&orderby=time&limit=1000&minlatitude=${b.getSouth()}&maxlatitude=${b.getNorth()}&minlongitude=${b.getWest()}&maxlongitude=${b.getEast()}`, sig);
    const list = (d.features || []).filter(f => f.geometry && prov(f.geometry.coordinates[1], f.geometry.coordinates[0]));
    QL.clearLayers();
    list.forEach(f => { const [x, y, z] = f.geometry.coordinates, m = f.properties.mag, c = m >= 5 ? '#EF4444' : m >= 4 ? '#F59E0B' : '#21C7A8';
      f.mk = L.circleMarker([y, x], { radius: 3 + m * 2.2, color: c, fillColor: c, fillOpacity: .5, weight: 1 }).addTo(QL)
        .bindPopup(`<b>M ${m}</b> – ${esc(f.properties.place)}<br>${ph(f.properties.time)} PHT<br>Depth ${z} km · ${y.toFixed(3)}, ${x.toFixed(3)}<br><a href="${esc(f.properties.url)}" target="_blank" rel="noopener">USGS event page</a>`); });
    S.eq = { t: Date.now(), list, fetched: new Date() };
  }
  const v = S.eq.list.map(f => ({ f, d: km(l.lat, l.lon, f.geometry.coordinates[1], f.geometry.coordinates[0]) })).sort((a, b) => b.f.properties.time - a.f.properties.time).slice(0, 12);
  S.eqView = v; S.eqLatest = v[0];
  card('c-quake', (v.length ? '<ul class="l">' + v.map((o, i) => `<li data-i="${i}"><b>Magnitude ${o.f.properties.mag}</b> – ${esc(o.f.properties.place)}<br><span class="mut">${ph(o.f.properties.time)} · ${o.f.geometry.coordinates[2]} km deep · ${o.d.toFixed(0)} km away</span></li>`).join('') + '</ul>'
      : '<p class="mut">No earthquakes recorded in the region in the past year.</p>') + `<p class="mut">Updated ${ph(S.eq.fetched)}</p>`);
  src('USGS', true);
}
$('#c-quake').onclick = e => { const li = e.target.closest('li'); if (!li) return; const o = S.eqView[+li.dataset.i]; map.flyTo(o.f.mk.getLatLng(), 11); o.f.mk.openPopup(); };

/* ---------- MGB hazard (ArcGIS REST point query on actual layers) ---------- */
const layerMemo = {};
const svcLayers = (svc, sig) => layerMemo[svc] ??= getJSON(svc + '?f=json', sig).then(i => ({ date: i.editingInfo?.lastEditDate ? new Date(i.editingInfo.lastEditDate).toISOString().slice(0, 10) : null, layers: (i.layers || []).filter(x => !x.subLayerIds) })).catch(e => { delete layerMemo[svc]; throw e; });
async function identify(svc, re, l, sig) {
  const { date, layers } = await svcLayers(svc, sig);
  const out = await Promise.all(layers.filter(x => re.test(x.name)).slice(0, 30).map(async x => {
    try { const d = await getJSON(`${svc}/${x.id}/query?f=json&where=1%3D1&geometry=${l.lon},${l.lat}&geometryType=esriGeometryPoint&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=*&returnGeometry=false`, sig);
      return (d.features || []).map(f => ({ layer: x.name, a: f.attributes })); } catch (e) { if (e.name === 'AbortError') throw e; return []; }
  }));
  return { date, items: out.flat() };
}
async function hazard(l, k) {
  const id = 'c-' + k, jobs = [identify(MGB[k], /./, l, S.ac.signal)];
  const res = await Promise.allSettled(jobs);
  if (res[0].status === 'rejected' && res[0].reason.name === 'AbortError') return;
  const ok = res.filter(r => r.status === 'fulfilled').map(r => r.value);
  if (!ok.length) throw res[0].reason;
  const items = ok.flatMap(r => r.items), dates = ok.map(r => r.date).filter(Boolean);
  S[k] = items;
  const W = k === 'ls' ? LW : FW;
  card(id, items.length ? items.slice(0, 4).map(i => { const v = lvl(i.a); return v ? `<p><span class="tag" style="background:${COL[v]}">${esc(v)}</span> ${esc(W[v])}</p>` : `<p><b>${esc(i.layer)}</b></p><table>` + Object.entries(i.a).filter(([, x]) => x != null && x !== '' && String(x).length < 60).slice(0, 5).map(([a, x]) => `<tr><td class="mut">${esc(a)}</td><td>${esc(x)}</td></tr>`).join('') + '</table>'; }).join('') + '<p class="mut">Source: DENR-MGB</p>'
    : `<p class="mut">${NOHAZ}</p>`);
  src('DENR-MGB ' + (k === 'ls' ? 'landslide' : 'flood') + ' maps', true);
}
function floodView() { } // flood now drawn as a map-image layer (no polygon download needed)

/* ---------- GDACS alerts ---------- */
async function alerts(l, sig) {
  if (!S.gd || Date.now() - S.gd.t > 6e5) {
    const to = new Date(), from = new Date(Date.now() - 30 * 864e5), f = d => d.toISOString().slice(0, 10);
    const d = await getJSON(`https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=EQ;TC;FL;VO;DR;WF&fromdate=${f(from)}&todate=${f(to)}`, sig);
    S.gd = { t: Date.now(), fetched: to, list: (d.features || []).filter(x => x.geometry?.type === 'Point' && prov(x.geometry.coordinates[1], x.geometry.coordinates[0])) };
  }
  const v = S.gd.list; S.alerts = v;
  card('c-alerts', v.length ? '<ul class="l">' + v.map(x => { const p = x.properties; return `<li><b>${esc(p.eventtype)}</b> – ${esc(p.name || p.eventname || '')} <span class="tag" style="background:${/red/i.test(p.alertlevel) ? '#EF4444' : /orange/i.test(p.alertlevel) ? '#F59E0B' : '#21C7A8'}">${esc(p.alertlevel)}</span><br><span class="mut">${esc((p.fromdate || '').slice(0, 10))}${p.description ? ' · ' + esc(p.description) : ''}</span></li>`; }).join('') + '</ul>' : '<p class="mut">No alerts in the region right now.</p>');
  src('GDACS', true);
}

/* ---------- NASA EONET (volcanoes, floods, landslides…) + NASA PMM nowcast products ---------- */
async function eonet(l, sig) {
  if (!S.eo || Date.now() - S.eo.t > 6e5) {
    const b = S.bounds, d = await getJSON(`https://eonet.gsfc.nasa.gov/api/v3/events?status=all&days=90&bbox=${b.getWest()},${b.getNorth()},${b.getEast()},${b.getSouth()}`, sig);
    S.eo = { t: Date.now(), fetched: new Date(), list: (d.events || []).map(e => { const g = [...(e.geometry || [])].reverse().find(x => x.type === 'Point'); return g && prov(g.coordinates[1], g.coordinates[0]) ? { e, g } : null; }).filter(Boolean) };
  }
  const v = S.eo.list.map(o => ({ ...o, d: km(l.lat, l.lon, o.g.coordinates[1], o.g.coordinates[0]) })).sort((a, b) => new Date(b.g.date) - new Date(a.g.date));
  S.eoV = v;
  card('c-volc', v.length ? '<ul class="l">' + v.map(o => `<li><b>${esc(o.e.title)}</b> <span class="tag" style="background:${o.e.closed ? '#94a3b8' : '#F59E0B'}">${o.e.closed ? 'ended' : 'ongoing'}</span><br><span class="mut">${esc((o.e.categories || []).map(c => c.title).join(', '))} · ${ph(o.g.date)} · ${o.d.toFixed(0)} km away${o.e.sources?.[0]?.url ? ` · <a href="${esc(o.e.sources[0].url)}" target="_blank" rel="noopener">details</a>` : ''}</span></li>`).join('') + '</ul>' : '<p class="mut">No volcanic or natural events reported in the region recently.</p>');
  src('NASA EONET', true);
}
async function nowcast(id, q, sig) {
  const box = $('#' + id + ' .n'); box.innerHTML = '';
  try {
    const d = await getJSON(`https://pmmpublisher.pps.eosdis.nasa.gov/opensearch?q=${q}&limit=10`, sig, { headers: { Accept: 'application/json' } });
    const items = Array.isArray(d) ? d : d.items || d.features || d.entries || d.results || [];
    const pick = it => ({ t: it.title || it.properties?.title || it.id || 'Product', d: it.properties?.date || it.properties?.updated || it.updated || it.date || '', u: it.properties?.related?.[0]?.href || it.links?.[0]?.href || it.link || it.url || '' });
    box.innerHTML = items.length ? `<hr><b>NASA latest ${q.includes('flood') ? 'flood' : 'landslide'} maps</b><ul class="l">` + items.slice(0, 5).map(pick).map(p => `<li>${p.u && /^https?:/.test(p.u) ? `<a href="${esc(p.u)}" target="_blank" rel="noopener">${esc(p.t)}</a>` : esc(p.t)} <span class="mut">${esc(p.d)}</span></li>`).join('') + '</ul>' : '';
    src('NASA PMM ' + q, true);
  } catch (e) { box.innerHTML = ''; }
}

/* ---------- emergency facilities (BetterGov PH critical-facilities dataset) ---------- */
const FAC_URL = 'https://huggingface.co/datasets/bettergovph/critical-facilities/resolve/main/facilities.json';
const FT = t => t.amenity === 'hospital' ? ['Hospital', '#EF4444'] : t.amenity === 'fire_station' ? ['Fire station', '#F59E0B'] : ['Police station', '#00B8D9'];
async function getFacilities() {
  // Nationwide file: downloaded once, then filtered to Region X polygons and cached in memory.
  S.facP ??= (async () => {
    const response = await fetch(FAC_URL);
    if (!response.ok) throw new Error('Failed to load facilities (HTTP ' + response.status + ')');
    const facilities = await response.json();
    return { fetched: new Date(), list: facilities.filter(f => ['hospital', 'fire_station', 'police_station'].includes(f.type) && f.geometry?.coordinates && prov(f.geometry.coordinates[1], f.geometry.coordinates[0])) };
  })().catch(e => { S.facP = null; throw e; });
  return S.facP;
}
async function facilities(l, sig) {
  const r = +$('#rad').value, { list, fetched } = await getFacilities();
  if (sig.aborted) return;
  FAC.clearLayers();
  const v = list.map(f => ({ e: { tags: { name: f.name, amenity: f.type } }, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] }))
    .map(o => ({ ...o, d: km(l.lat, l.lon, o.lat, o.lon) })).filter(o => o.d <= r / 1000).sort((a, b) => a.d - b.d);
  S.fac = v;
  v.forEach(o => { const t = o.e.tags, [ty, c] = FT(t);
    o.mk = L.circleMarker([o.lat, o.lon], { radius: 6, color: '#fff', weight: 1, fillColor: c, fillOpacity: .9 }).addTo(FAC)
      .bindPopup(`<b>${esc(t.name || 'Unnamed')}</b><br>${ty}<br>${o.lat.toFixed(5)}, ${o.lon.toFixed(5)}<br>`); });
  const cnt = {}; v.forEach(o => { const k = FT(o.e.tags)[0]; cnt[k] = (cnt[k] || 0) + 1; });
  card('c-fac', `<p class="mut">${v.length} within ${r / 1000} km${v.length ? ': ' + Object.entries(cnt).map(([k, n]) => k + ' ' + n).join(', ') : ''}</p>` +
    (v.length ? '<ul class="l">' + v.slice(0, 25).map((o, i) => `<li data-i="${i}"><span class="dot" style="background:${FT(o.e.tags)[1]}"></span><b>${esc(o.e.tags.name || 'Unnamed')}</b> – ${FT(o.e.tags)[0]}<br><span class="mut">${o.d.toFixed(1)} km away</span></li>`).join('') + '</ul>' : '<p class="mut">None found nearby. Try a larger radius.</p>'));
  src('Facilities (BetterGov PH)', true);
}
$('#c-fac').onclick = e => { const li = e.target.closest('li'); if (!li) return; const o = S.fac[+li.dataset.i]; map.flyTo([o.lat, o.lon], 16); o.mk.openPopup(); };
$('#b-fac').onclick = () => { if (!S.loc) return toast('Select a location first.'); loading('c-fac'); facilities(S.loc, S.ac.signal).catch(e => e.name !== 'AbortError' && fail('c-fac')); };

/* ---------- overview, sources, report ---------- */
const hz = x => x == null ? '…' : !x.length ? 'No verified classification' : [...new Set(x.map(i => lvl(i.a) || 'unclassified'))].join(', ');
function over() {
  const l = S.loc;
  if (!l) return card('c-over', '<p class="mut">Search or click a place inside Northern Mindanao. Nothing is shown until a location is selected.</p>');
  const e = S.eqLatest;
  card('c-over', kv([['Location', esc(l.name)], ['Province', esc(l.prov)], ['Coordinates', l.lat.toFixed(5) + ', ' + l.lon.toFixed(5)],
    ['Weather', S.wx ? `${S.wx.temp?.toFixed(1)} °C, ${esc(S.wx.desc)}` : key() ? '…' : 'API key required (Settings)'],
    ['Latest earthquake (USGS)', e ? `M ${e.f.properties.mag}, ${esc(e.f.properties.place)}, ${ph(e.f.properties.time)}` : S.eq ? 'None in the last 12 months' : '…'],
    ['Landslide susceptibility', esc(hz(S.ls))], ['Flood susceptibility', esc(hz(S.fl))], ['GDACS alerts in Region X', S.alerts ? S.alerts.length : '…']]));
}
function srcCard() {
  const e = Object.entries(S.src);
  card('c-src', e.length ? '<table><tr><th>Source</th><th>Last updated</th></tr>' + e.map(([n, x]) => `<tr><td>${esc(n)}</td><td>${ph(x.t)}</td></tr>`).join('') + '</table>' : '<p class="mut">Select a location to load data.</p>');
}
function reportText() {
  const l = S.loc; if (!l) return null;
  const q = (S.eqView || []).slice(0, 5).map(o => `  M${o.f.properties.mag} ${o.f.properties.place} (${ph(o.f.properties.time)})`).join('\n') || '  None retrieved';
  return `NMDIEMS INFORMATIONAL REPORT (not an official emergency assessment)\nLocation: ${l.name}, ${l.prov}, Region X (${l.lat.toFixed(5)}, ${l.lon.toFixed(5)})\nGenerated: ${ph(new Date())}\n\nWEATHER (OpenWeather): ${S.wx ? S.wx.txt + ' – retrieved ' + ph(S.wx.fetched) : 'not retrieved (API key required or unavailable)'}\n\nEARTHQUAKES (USGS, past 12 months, nearest-in-time 5):\n${q}\n\nLANDSLIDE SUSCEPTIBILITY (DENR-MGB): ${hz(S.ls)}\nFLOOD SUSCEPTIBILITY (DENR-MGB): ${hz(S.fl)}\nGDACS ALERTS (30 days, Region X): ${S.alerts ? S.alerts.length : 'not retrieved'}\nNASA EONET EVENTS (90 days, Region X): ${S.eoV ? S.eoV.length : 'not retrieved'}\nMAPPED EMERGENCY FACILITIES (OSM): ${S.fac ? S.fac.length : 'not retrieved'}\n\nSources: OpenWeather, USGS, DENR-MGB, GDACS, OpenStreetMap/Overpass/Nominatim. Susceptibility is not an active event.`;
}
function rep() { const t = reportText(); card('c-rep', t ? `<pre style="white-space:pre-wrap;font:inherit">${esc(t)}</pre>` : '<p class="mut">Select a location to generate a report.</p>'); }
$('#b-print').onclick = () => window.print();
$('#b-dl').onclick = () => { const t = reportText(); if (!t) return toast('Select a location first.'); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([t], { type: 'text/plain' })); a.download = 'nmdiems-report.txt'; a.click(); URL.revokeObjectURL(a.href); };

/* ---------- settings ---------- */
const ks = (m, c) => { const e = $('#k-status'); e.textContent = m; e.className = c || 'mut'; };
async function testKey() {
  const k = $('#key').value.trim() || key();
  if (!k) return ks('Enter an API key first.', 'warn');
  const c = S.bounds ? S.bounds.getCenter() : { lat: 8.4, lng: 124.6 };
  ks('Testing…');
  try { await getJSON(`https://api.openweathermap.org/data/2.5/weather?lat=${c.lat}&lon=${c.lng}&appid=${encodeURIComponent(k)}`); ks('Connected – key is valid.', ''); return true; }
  catch (e) { ks(/401/.test(e.message) ? 'Invalid API key (401). New keys may take a while to activate.' : /429/.test(e.message) ? 'Rate limit reached.' : 'Connection failed: ' + e.message, 'err'); return false; }
}
$('#k-show').onclick = e => { const i = $('#key'); i.type = i.type === 'password' ? 'text' : 'password'; e.target.textContent = i.type === 'password' ? 'Show' : 'Hide'; };
$('#k-save').onclick = async () => { const k = $('#key').value.trim(); if (!k) return ks('Enter an API key first.', 'warn'); sessionStorage.nmdiems_key = k; if (await testKey() && S.loc) { loading('c-weather'); weather(S.loc, S.ac.signal).then(over).catch(e => e.name !== 'AbortError' && fail('c-weather')); } };
$('#k-test').onclick = testKey;
$('#k-clear').onclick = () => { sessionStorage.removeItem('nmdiems_key'); $('#key').value = ''; S.wx = null; ks('Key cleared.'); if (S.loc) weather(S.loc).then(over); };

/* ---------- navigation & map controls ---------- */
const VIEWS = [['dashboard', 'Dashboard'], ['map', 'Disaster Map'], ['weather', 'Weather Monitoring'], ['quake', 'Earthquake Monitoring'], ['landslide', 'Landslide Monitoring'], ['flood', 'Flood Monitoring'], ['facilities', 'Emergency Facilities'], ['report', 'Reports'], ['settings', 'Settings']];
function mapView(v) {
  [QL, FAC, LS, FL, outline].forEach(x => map.removeLayer(x));
  const on = { dashboard: [QL, FAC], map: [QL, FAC], weather: [], quake: [QL], landslide: [LS], flood: [FL], facilities: [FAC] }[v] || [];
  outline.addTo(map); on.forEach(x => x.addTo(map));
  if (LC) { LC.remove(); LC = null; }
  if (v === 'dashboard' || v === 'map') LC = L.control.layers(null, { 'Earthquakes (USGS)': QL, 'Landslide susceptibility (MGB)': LS, 'Flood susceptibility (MGB)': FL, 'Emergency facilities': FAC }).addTo(map);
  LG.update(); floodView();
}
function view(v) {
  document.body.dataset.view = v;
  document.querySelectorAll('.card').forEach(c => c.hidden = !c.dataset.v.split(' ').includes(v));
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  $('#nav').classList.remove('open'); mapView(v); setTimeout(() => map && map.invalidateSize(), 50);
}
$('#nav nav').innerHTML = VIEWS.map(([v, t]) => `<button data-v="${v}">${t}</button>`).join('');
$('#nav nav').onclick = e => e.target.dataset.v && view(e.target.dataset.v);
$('#menu').onclick = () => $('#nav').classList.toggle('open');
$('#b-reset').onclick = () => S.bounds && map.fitBounds(S.bounds);
$('#b-full').onclick = () => document.fullscreenElement ? document.exitFullscreen() : $('#mapcard').requestFullscreen?.();
document.onfullscreenchange = () => setTimeout(() => map.invalidateSize(), 100);
$('#b-ref').onclick = () => { if (!S.loc) return toast('Select a location first.'); S.eq = S.gd = null; select(S.loc); };
$('#b-loc').onclick = () => { if (!S.ready) return; map.locate({ setView: false, timeout: 10000 }); };

/* ---------- boot ---------- */
initMap(); view('dashboard'); over(); rep(); srcCard();
$('#key').value = key();
map.on('locationfound', e => { const p = prov(e.latlng.lat, e.latlng.lng); p ? select({ lat: e.latlng.lat, lon: e.latlng.lng, name: 'My location', prov: p }) : toast('Your current location is outside Northern Mindanao (Region X).'); });
map.on('locationerror', e => toast('Could not get your location: ' + e.message));
loadRegion().then(() => { S.ready = true; drawRegion(); $('#status').textContent = '';  })
  .catch(e => { $('#status').innerHTML = '<span class="err">' + esc(e.message) + ' – search disabled.</span> <button onclick="location.reload()">Retry</button>'; });
