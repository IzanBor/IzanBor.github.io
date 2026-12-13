(() => {
  const key = 'ukara-language';
  const selector = document.querySelector('.languages');
  const buttons = selector.querySelectorAll('[data-lang]');
  const links = document.querySelectorAll('a[href*=".html"]');
  const localFile = location.protocol === 'file:';

  function preference() {
    // Browsers may isolate localStorage for every local HTML file.
    const requested = new URLSearchParams(location.search).get('lang');
    if (requested === 'es' || requested === 'en') return requested;
    try { return localStorage.getItem(key) === 'es' ? 'es' : 'en'; }
    catch { return 'en'; }
  }

  function apply(lang) {
    const text = ukaraTexts[lang];
    document.documentElement.lang = lang;
    document.querySelectorAll('[data-text]').forEach(node => {
      node.textContent = text[node.dataset.text];
    });
    document.querySelectorAll('[data-label]').forEach(node => {
      node.setAttribute('aria-label', text[node.dataset.label]);
    });
    document.querySelectorAll('[data-alt]').forEach(image => {
      image.alt = text[image.dataset.alt] + ' ' + image.dataset.number;
      image.parentElement.setAttribute('aria-label', text.view + ' · ' + image.alt);
    });
    buttons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.lang === lang)));
    let stored = false;
    try { localStorage.setItem(key, lang); stored = true; } catch { /* Optional. */ }
    if (localFile || !stored || location.search) {
      links.forEach(link => {
        const url = new URL(link.href);
        url.searchParams.set('lang', lang);
        link.href = url.href;
      });
      // Keep refresh consistent when a previous link carried the other language.
      if (location.search) {
        try {
          const url = new URL(location.href);
          url.searchParams.set('lang', lang);
          history.replaceState(history.state, '', url);
        } catch { /* Some local files have opaque origins. */ }
      }
    }
    document.dispatchEvent(new Event('ukara:language'));
  }

  buttons.forEach(button => button.addEventListener('click', () => apply(button.dataset.lang)));
  apply(preference());
  selector.hidden = false;
})();
