window.RadioPlayer = (function () {
  function audioEl() { return document.getElementById('globalAudio'); }

  let current = null; // { id, title, icon }
  let state = 'idle'; // idle | connecting | buffering | playing | paused | error
  let retryTimer = null;
  let retryAttempt = 0;
  let userPaused = false;
  const MAX_RETRIES = 5;
  const RETRY_BASE_MS = 2000;

  const STATUS_MAP = {
    connecting: { text: 'در حال اتصال به رادیو...', dotClass: 'mp-status-dot mp-status-dot--connecting' },
    buffering: { text: 'در حال بافر کردن...', dotClass: 'mp-status-dot mp-status-dot--connecting' },
    playing: { text: 'در حال پخش زنده', dotClass: 'mp-status-dot mp-status-dot--live' },
    paused: { text: 'متوقف‌شده', dotClass: 'mp-status-dot mp-status-dot--paused' },
    error: { text: 'قطع ارتباط', dotClass: 'mp-status-dot mp-status-dot--error' },
    idle: { text: 'آماده', dotClass: 'mp-status-dot mp-status-dot--idle' },
  };

  function setState(next) {
    state = next;
    const bar = document.getElementById('miniPlayerBar');
    const statusText = document.getElementById('mpStatusText');
    const statusDot = document.getElementById('mpStatusDot');
    const eq = document.getElementById('mpEq');
    const retryBtn = document.getElementById('mpRetryBtn');
    const toggleBtn = document.getElementById('mpToggleBtn');
    if (!bar) return;

    const info = STATUS_MAP[next] || STATUS_MAP.idle;
    let text = info.text;
    if (next === 'error' && retryAttempt > 0) {
      text = retryAttempt <= MAX_RETRIES
        ? `قطع ارتباط — تلاش مجدد ${retryAttempt} از ${MAX_RETRIES}...`
        : 'اتصال ناموفق بود';
    }
    if (statusText) statusText.textContent = text;
    if (statusDot) statusDot.className = info.dotClass;
    if (eq) eq.classList.toggle('active', next === 'playing');
    if (retryBtn) retryBtn.style.display = (next === 'error' && retryAttempt > MAX_RETRIES) ? 'inline-flex' : 'none';
    if (toggleBtn) {
      toggleBtn.disabled = (next === 'connecting' || next === 'buffering');
      toggleBtn.innerHTML = window.icon ? window.icon(next === 'playing' ? 'pause' : 'play', 'icon-sm') : '';
    }
  }

  function updateBar() {
    const bar = document.getElementById('miniPlayerBar');
    if (!bar) return;
    if (!current) {
      bar.style.display = 'none';
      return;
    }
    bar.style.display = 'flex';
    const titleEl = document.getElementById('mpTitle');
    if (titleEl) titleEl.textContent = current.title;
    setState(state);
  }

  function clearRetryTimer() {
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
  }

  function scheduleRetry() {
    clearRetryTimer();
    retryAttempt++;
    setState('error');
    if (retryAttempt > MAX_RETRIES) return; // منتظر کلیک دستی «تلاش مجدد» می‌ماند
    const delay = RETRY_BASE_MS * Math.pow(1.6, retryAttempt - 1);
    retryTimer = setTimeout(() => { if (current) connect(); }, delay);
  }

  function connect() {
    const audio = audioEl();
    if (!audio || !current) return;
    setState('connecting');
    audio.src = '/radio/stream/' + current.id + '?_r=' + Date.now();
    audio.load();
    audio.play().catch(() => { /* رویداد error خودش هندل می‌شود */ });
  }

  function play(radio) {
    const audio = audioEl();
    if (!audio) return;
    if (current && current.id === radio.id) {
      toggle();
      return;
    }
    current = radio;
    userPaused = false;
    retryAttempt = 0;
    clearRetryTimer();
    updateBar();
    connect();
  }

  function toggle() {
    const audio = audioEl();
    if (!audio || !current) return;
    if (state === 'error') { retry(); return; }
    if (audio.paused) {
      userPaused = false;
      if (!audio.src) { connect(); return; }
      audio.play().catch(() => {});
    } else {
      userPaused = true;
      audio.pause();
    }
  }

  function retry() {
    if (!current) return;
    retryAttempt = 0;
    clearRetryTimer();
    connect();
  }

  function stop() {
    clearRetryTimer();
    const audio = audioEl();
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    current = null;
    userPaused = false;
    retryAttempt = 0;
    setState('idle');
    updateBar();
  }

  function isPlaying(radioId) {
    return !!current && current.id === radioId && state === 'playing';
  }

  document.addEventListener('DOMContentLoaded', () => {
    const audio = audioEl();
    if (audio) {
      audio.addEventListener('waiting', () => { if (current) setState(state === 'playing' ? 'buffering' : 'connecting'); });
      audio.addEventListener('stalled', () => { if (current) setState('buffering'); });
      audio.addEventListener('canplay', () => { if (current && !userPaused) setState('connecting'); });
      audio.addEventListener('playing', () => { retryAttempt = 0; if (current) setState('playing'); });
      audio.addEventListener('pause', () => { if (current && userPaused) setState('paused'); });
      audio.addEventListener('error', () => { if (current) scheduleRetry(); });
    }
    updateBar();
  });

  return { play, toggle, stop, retry, isPlaying, updateBar };
})();
