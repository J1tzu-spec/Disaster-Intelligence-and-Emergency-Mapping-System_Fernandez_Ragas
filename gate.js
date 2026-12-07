'use strict';
/* NMDIEMS access gate – loads after app.js and reuses its globals ($, key, S, toast, weather, over, loading, fail). */
(() => {
  const gate = $('#gate'), inp = $('#g-key'), go = $('#g-go'), msg = $('#g-msg'), pillEl = $('#kpill');
  const say = (t, c) => { msg.textContent = t; msg.className = 'g-msg ' + (c || ''); };
  const pill = () => { const k = !!key(); pillEl.textContent = k ? 'Weather: live' : 'Weather: no key'; pillEl.className = 'pill ' + (k ? 'ok' : 'off'); };
  const open = () => { inp.value = key(); say(''); gate.classList.remove('off'); setTimeout(() => inp.focus(), 300); };
  const close = () => gate.classList.add('off');
  const refreshWeather = () => { if (S.loc) { loading('c-weather'); weather(S.loc, S.ac.signal).then(over).catch(() => fail('c-weather')); } else over(); };

  $('#g-form').onsubmit = async e => {
    e.preventDefault();
    const k = inp.value.trim();
    if (!k) return say('Please paste your OpenWeather API key.', 'err');
    go.disabled = true; go.classList.add('busy'); say('Verifying key…');
    try {
      const r = await fetch(`https://api.openweathermap.org/data/2.5/weather?lat=8.4&lon=124.6&appid=${encodeURIComponent(k)}`);
      if (r.status === 401) throw new Error('Invalid key (401). New keys can take a few hours to activate.');
      if (r.status === 429) throw new Error('Rate limit reached. Try again shortly.');
      if (!r.ok) throw new Error('Connection failed (HTTP ' + r.status + ').');
      sessionStorage.nmdiems_key = k; $('#key').value = k; $('#k-status').textContent = 'Connected – key is valid.';
      say('Connected ✓ Welcome.', 'ok');
      setTimeout(() => { close(); pill(); refreshWeather(); toast('Live weather enabled.'); }, 700);
    } catch (err) {
      say(err.name === 'TypeError' ? 'Network error. Check your internet connection.' : err.message, 'err');
    } finally { go.disabled = false; go.classList.remove('busy'); }
  };

  $('#g-eye').onclick = () => { inp.type = inp.type === 'password' ? 'text' : 'password'; };
  $('#g-skip').onclick = () => { close(); pill(); toast('Weather is off. Add a key anytime from the top bar.'); };
  pillEl.onclick = open;

  // keep the pill in sync when the key is changed from Settings
  ['#k-save', '#k-clear'].forEach(s => $(s).addEventListener('click', () => setTimeout(pill, 1500)));

  // mirror Region X loading progress into the gate
  const st = $('#status'), gs = $('#g-status'), gl = document.querySelector('.g-load');
  new MutationObserver(() => {
    const t = st.textContent.trim();
    if (t) { gs.textContent = t; gl.classList.remove('done'); }
    else if (S.ready) { gs.textContent = 'Region X boundary ready'; gl.classList.add('done'); }
  }).observe(st, { childList: true, characterData: true, subtree: true });

  // live clock (Philippine time)
  const tick = () => { $('#clock').textContent = new Date().toLocaleString('en-PH', { timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }) + ' PHT'; };
  tick(); setInterval(tick, 1000);

  // boot: skip the gate if a key already exists for this tab
  pill();
  if (key()) gate.classList.add('off'); else setTimeout(() => inp.focus(), 600);
})();
