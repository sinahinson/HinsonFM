(function () {
  function ping() {
    fetch('/heartbeat', { method: 'POST', credentials: 'same-origin' })
      .then((r) => r.json())
      .then((data) => {
        if (data && data.ok && typeof data.new_points !== 'undefined') {
          var el = document.getElementById('userPoints');
          if (el) el.textContent = Number(data.new_points).toLocaleString('fa-IR');
        }
      })
      .catch(() => {});
  }
  ping();
  setInterval(ping, 60 * 1000); // هر یک دقیقه یک بار چک می‌کنیم (سرور خودش هر ۴ دقیقه امتیاز می‌ده)
})();
