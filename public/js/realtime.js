(function () {
  if (typeof io === 'undefined') return;
  var socket = io({ transports: ['websocket', 'polling'] });
  window.__socket = socket;

  function currentPage() {
    var el = document.getElementById('pageContent');
    return el ? el.dataset.page : '';
  }

  var joinedRadio = false;
  function syncRadioRoom() {
    var isRadio = currentPage() === 'radio';
    if (isRadio && !joinedRadio) {
      socket.emit('radio:join');
      joinedRadio = true;
    } else if (!isRadio && joinedRadio) {
      socket.emit('radio:leave');
      joinedRadio = false;
    }
  }

  // روی هر connect/reconnect، عضویت روم سمت سرور از صفر شروع می‌شه (state سمت سرور)،
  // پس اگه صفحه رادیوعه باید دوباره join بفرستیم حتی اگه فلگ سمت کلاینت قبلاً true بوده
  function onSocketConnect() {
    if (currentPage() === 'radio') {
      socket.emit('radio:join');
      joinedRadio = true;
    }
  }

  socket.on('connect', onSocketConnect);
  document.addEventListener('DOMContentLoaded', syncRadioRoom);
  document.addEventListener('spa:navigated', syncRadioRoom);
  window.addEventListener('beforeunload', function () {
    if (joinedRadio) socket.emit('radio:leave');
  });

  socket.on('radio:online', function (data) {
    var el = document.getElementById('onlineCount');
    if (el) el.textContent = data.count;
  });

  socket.on('site:settings', function (settings) {
    document.querySelectorAll('[data-site-name]').forEach(function (el) {
      el.textContent = settings.site_name;
    });
    var regNotice = document.getElementById('registrationClosedNotice');
    if (regNotice) regNotice.style.display = settings.registration_open ? 'none' : 'block';
    var regTabBtn = document.getElementById('tabbtn-register');
    if (regTabBtn) regTabBtn.style.display = settings.registration_open ? '' : 'none';
    var shopNotice = document.getElementById('shopClosedNotice');
    if (shopNotice) shopNotice.style.display = settings.shop_enabled ? 'none' : 'block';
    document.querySelectorAll('[data-shop-action]').forEach(function (el) {
      el.disabled = !settings.shop_enabled;
    });
    if (typeof settings.maintenance_mode === 'boolean' && settings.maintenance_mode !== window.__maintenanceMode) {
      window.location.reload();
    }
  });

  window.__socket = socket;
})();
