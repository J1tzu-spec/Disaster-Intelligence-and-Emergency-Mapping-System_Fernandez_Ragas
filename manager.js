

(function () {
  'use strict';

  var STORAGE_KEY = 'ndw.openweather.key';

  var CONFIG_FIELD = 'OPENWEATHER_API_KEY';
  var CONFIG_ALIASES = [];

  var TEST_URL = 'https://api.openweathermap.org/data/2.5/weather?lat=8.4542&lon=124.6319&units=metric&appid=';
  var TEST_TIMEOUT_MS = 10000;



  var memoryKey = '';   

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
      memoryKey = value;     
      return false;
    }
  }



  var cfg = (window.NDW_CONFIG = window.NDW_CONFIG || {});   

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



  function init() {
    var $ = function (id) { return document.getElementById(id); };
    var dialog = $('keyDialog');
    if (!dialog) return;                    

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

   
    function applyAndReload(text) {
      setMessage(text, 'ok');
      document.dispatchEvent(new CustomEvent('ndw:keychange', { detail: { hasKey: readKey() !== '' } }));
      setTimeout(function () { window.location.reload(); }, 700);
    }

    function cleanKey() { return input.value.trim(); }

 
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

  
    btnRemove.addEventListener('click', function () {
      writeKey('');
      applyToConfig('');
      syncState();
      applyAndReload('Key removed. Reloading…');
    });


    var testing = false;
    btnTest.addEventListener('click', function () {
      if (testing) return;                                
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

   
    btnShow.addEventListener('click', function () {
      var hidden = input.type === 'password';
      input.type = hidden ? 'text' : 'password';
      btnShow.textContent = hidden ? 'Hide' : 'Show';
      btnShow.setAttribute('aria-pressed', String(hidden));
    });

    btnOpen.addEventListener('click', openDialog);
    btnClose.addEventListener('click', closeDialog);
    dialog.addEventListener('click', function (event) { if (event.target === dialog) closeDialog(); });   

    syncState();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
