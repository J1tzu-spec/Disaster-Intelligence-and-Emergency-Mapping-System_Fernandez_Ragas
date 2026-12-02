/* ==========================================================================
   PROJECT NORMIN — key-manager.js
   --------------------------------------------------------------------------
   Lets each user enter their OWN OpenWeather API key in the browser, so no key
   has to be written into app.js or config.js.

   How it works
     1. The key is saved in this browser's localStorage (never in the code).
     2. On every page load this file runs BEFORE app.js and fills
        window.NDW_CONFIG with the saved key, so app.js can read it exactly
        like it read your old config.js.
     3. window.NDW_KEYS.get() is also available if app.js prefers a function.

   NOTE: CONFIG_FIELD below matches what app.js reads (CFG.OPENWEATHER_API_KEY).
   ========================================================================== */

(function () {
  'use strict';

  var STORAGE_KEY = 'ndw.openweather.key';

  // The exact name app.js reads:  const CFG = window.NDW_CONFIG;  CFG.OPENWEATHER_API_KEY
  var CONFIG_FIELD = 'OPENWEATHER_API_KEY';
  var CONFIG_ALIASES = [];

  var TEST_URL = 'https://api.openweathermap.org/data/2.5/weather?lat=8.4542&lon=124.6319&units=metric&appid=';
  var TEST_TIMEOUT_MS = 10000;

  /* ---------------------------- Storage ---------------------------------- */

  var memoryKey = '';   // fallback when localStorage is blocked (private mode, etc.)

  function readKey() {
    try { return (window.localStorage.getItem(STORAGE_KEY) || '').trim(); }
    catch (err) { return memoryKey; }
  }

  function writeKey(value) {
    try {
      if (value) window.localStorage.setItem(STORAGE_KEY, value);
      else window.localStorage.removeItem(STORAGE_KEY);
      return true;
    } catch (err) {
      memoryKey = value;      // works until the tab is closed
      return false;
    }
  }

  /* ------------------- Fill window.NDW_CONFIG for app.js ----------------- */

  var cfg = (window.NDW_CONFIG = window.NDW_CONFIG || {});   // keep anything set earlier

  function applyToConfig(key) {
    [CONFIG_FIELD].concat(CONFIG_ALIASES).forEach(function (field) {
      if (key) cfg[field] = key; else delete cfg[field];
    });
  }
  applyToConfig(readKey());

  window.NDW_KEYS = {
    get: readKey,
    has: function () { return readKey() !== ''; },
  };

  /* ------------------------------ UI ------------------------------------- */

  function init() {
    var $ = function (id) { return document.getElementById(id); };
    var dialog = $('keyDialog');
    if (!dialog) return;                       // markup missing: nothing to wire

    var form = $('keyForm');
    var input = $('kdInput');
    var msg = $('kdMsg');
    var btnOpen = $('keyBtn');
    var btnShow = $('kdShow');
    var btnTest = $('kdTest');
    var btnSave = $('kdSave');
    var btnRemove = $('kdRemove');
    var btnClose = $('kdClose');
    var dot = $('keyDot');

    function setMessage(text, kind) {
      msg.textContent = text || '';
      msg.className = 'kd-msg' + (kind ? ' is-' + kind : '');
    }

    /** Refresh every piece of UI that depends on whether a key is saved. */
    function syncState() {
      var key = readKey();
      var saved = key !== '';
      btnOpen.classList.toggle('needs-key', !saved);
      dot.dataset.state = saved ? 'set' : 'unset';
      var label = saved ? 'Weather API key: saved' : 'Weather API key: not set (click to add)';
      btnOpen.title = label;
      btnOpen.setAttribute('aria-label', label);
      btnRemove.disabled = !saved;
      input.placeholder = saved
        ? 'Saved key: ••••••••' + key.slice(-4) + '  (paste a new one to replace it)'
        : 'Paste your OpenWeather API key';
    }

    function openDialog() {
      input.value = '';
      input.type = 'password';
      btnShow.textContent = 'Show';
      btnShow.setAttribute('aria-pressed', 'false');
      setMessage(readKey()
        ? 'A key is saved in this browser. Paste a new one to replace it.'
        : 'No key saved yet. The app uses free Open-Meteo data until you add one.');
      syncState();
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
      input.focus();
    }

    function closeDialog() {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    }

    /** Apply the change: tell any listeners, then reload so app.js starts fresh. */
    function applyAndReload(text) {
      setMessage(text, 'ok');
      document.dispatchEvent(new CustomEvent('ndw:keychange', { detail: { hasKey: readKey() !== '' } }));
      setTimeout(function () { window.location.reload(); }, 700);
    }

    function cleanKey() { return input.value.trim(); }

    /* ---- Save ---- */
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var key = cleanKey();
      if (!key) { setMessage('Paste a key first, or press Remove to delete the saved one.', 'error'); input.focus(); return; }
      if (/\s/.test(key)) { setMessage('The key cannot contain spaces. Please copy it again.', 'error'); return; }

      var persisted = writeKey(key);
      applyToConfig(key);
      syncState();
      if (!persisted) {
        setMessage('Saved for this tab only: this browser is blocking storage, so you will need to re-enter it next time.', 'warn');
        return;
      }
      var odd = !/^[a-f0-9]{32}$/i.test(key);
      applyAndReload(odd
        ? 'Saved. (That is not the usual 32-character format, so use “Test key” if weather data does not load.) Reloading…'
        : 'Saved! Reloading to apply your key…');
    });

    /* ---- Remove ---- */
    btnRemove.addEventListener('click', function () {
      writeKey('');
      applyToConfig('');
      syncState();
      applyAndReload('Key removed. Reloading…');
    });

    /* ---- Test (does not save) ---- */
    var testing = false;
    btnTest.addEventListener('click', function () {
      if (testing) return;                                   // no overlapping tests
      var key = cleanKey() || readKey();
      if (!key) { setMessage('Paste a key above, then press Test key.', 'error'); input.focus(); return; }

      testing = true;
      btnTest.disabled = true;
      setMessage('Testing your key…');

      var controller = new AbortController();
      var timer = setTimeout(function () { controller.abort(); }, TEST_TIMEOUT_MS);

      fetch(TEST_URL + encodeURIComponent(key), { signal: controller.signal })
        .then(function (res) {
          if (res.ok) setMessage('✅ Your key works.', 'ok');
          else if (res.status === 401) setMessage('❌ OpenWeather rejected this key. Check for typos. A brand-new key can take up to a couple of hours to activate.', 'error');
          else if (res.status === 429) setMessage('⚠️ This key has hit its request limit. Try again later.', 'warn');
          else setMessage('⚠️ OpenWeather replied with status ' + res.status + '. Please try again.', 'warn');
        })
        .catch(function () {
          setMessage('⚠️ Could not reach OpenWeather. Check your internet connection and try again.', 'warn');
        })
        .then(function () {
          clearTimeout(timer);
          testing = false;
          btnTest.disabled = false;
        });
    });

    /* ---- Show / hide ---- */
    btnShow.addEventListener('click', function () {
      var hidden = input.type === 'password';
      input.type = hidden ? 'text' : 'password';
      btnShow.textContent = hidden ? 'Hide' : 'Show';
      btnShow.setAttribute('aria-pressed', String(hidden));
    });

    /* ---- Open / close ---- */
    btnOpen.addEventListener('click', openDialog);
    btnClose.addEventListener('click', closeDialog);
    dialog.addEventListener('click', function (event) { if (event.target === dialog) closeDialog(); });   // backdrop click

    syncState();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();