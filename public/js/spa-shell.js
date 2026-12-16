(function () {
  function contentEl() {
    return document.getElementById('pageContent');
  }

  function executeScripts(container) {
    container.querySelectorAll('script').forEach((oldScript) => {
      const newScript = document.createElement('script');
      Array.from(oldScript.attributes).forEach((attr) => newScript.setAttribute(attr.name, attr.value));
      newScript.textContent = oldScript.textContent;
      oldScript.replaceWith(newScript);
    });
  }

  function updateActiveNav(active) {
    document.querySelectorAll('.topbar nav a').forEach((a) => a.classList.remove('active'));
    if (!active) return;
    // پیدا کردن لینکی که با active مطابقت داره از روی href (فرض ساده: مسیر شامل نام active است)
    document.querySelectorAll('.topbar nav a').forEach((a) => {
      const href = a.getAttribute('href') || '';
      if (href === '/' + active || href.startsWith('/' + active)) a.classList.add('active');
    });
  }

  async function navigate(url, push) {
    if (push === undefined) push = true;
    const content = contentEl();
    if (!content) {
      window.location.href = url;
      return;
    }
    try {
      const res = await fetch(url, { headers: { 'X-Fragment': '1' } });
      if (!res.ok) {
        window.location.href = url;
        return;
      }
      const html = await res.text();
      const parser = new DOMParser();
      const doc = parser.parseFromString(html, 'text/html');
      const newContent = doc.getElementById('pageContent');
      if (!newContent) {
        window.location.href = url;
        return;
      }
      content.innerHTML = newContent.innerHTML;
      const newTitle = newContent.dataset.title;
      if (newTitle) document.title = newTitle + ' | ' + (document.querySelector('[data-site-name]') ? document.querySelector('[data-site-name]').textContent.trim() : '');
      updateActiveNav(newContent.dataset.active);
      // به‌روزرسانی data-page روی body و pageContent — بدون این، CSSهای مخصوص هر صفحه
      // (مثلاً چیدمان فول‌اسکرین چت) بعد از ناوبری SPA اعمال نمی‌شوند.
      const newPage = newContent.dataset.page || '';
      content.dataset.page = newPage;
      document.body.dataset.page = newPage;
      executeScripts(content);
      // گذار نرم ورود صفحه‌ی جدید
      content.classList.remove('spa-leaving');
      content.classList.add('spa-entering');
      setTimeout(() => content.classList.remove('spa-entering'), 400);
      if (push) history.pushState({ url: url }, '', url);
      window.scrollTo(0, 0);
      document.dispatchEvent(new CustomEvent('spa:navigated', { detail: { url: url } }));
    } catch (e) {
      window.location.href = url;
    }
  }

  document.addEventListener('click', function (e) {
    const a = e.target.closest('a');
    if (!a) return;
    if (a.target === '_blank' || a.hasAttribute('download') || a.dataset.noSpa !== undefined) return;
    const url = a.getAttribute('href');
    if (!url || url.startsWith('#') || url.startsWith('http') || url.startsWith('//') || url.startsWith('mailto:')) return;
    if (!url.startsWith('/')) return;
    if (url.startsWith('/admin')) return; // پنل مدیریت خارج از SPA-shell می‌ماند (ساده‌تر و کم‌ریسک‌تر)
    e.preventDefault();
    navigate(url);
  });

  window.addEventListener('popstate', function () {
    navigate(location.pathname + location.search, false);
  });

  window.__spaNavigate = navigate;
})();
