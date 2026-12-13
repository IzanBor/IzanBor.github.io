(() => {
  // Native links and fragment navigation remain available without scripts.
  if (!('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const item = entry.target;
      observer.unobserve(item);
      item.classList.add('arriving');
      item.addEventListener('animationend', () => item.classList.remove('arriving'), { once: true });
    }
  });
  document.querySelectorAll('.gallery > *, .cover, .contact .wrap').forEach(item => observer.observe(item));
})();
