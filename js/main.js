(() => {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const texts = () => ukaraTexts[document.documentElement.lang];
  const playback = new Map();
  const videos = document.querySelectorAll('video');
  if (!videos.length) return;

  let paused = motion.matches;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'page-playback';
  document.querySelector('.portfolio, .page-nav').prepend(button);
  function label() {
    button.textContent = paused ? texts().resumeAll : texts().pauseAll;
  }
  document.addEventListener('ukara:language', label);
  label();

  videos.forEach(video => {
    const parent = video.parentElement;
    const hero = parent.classList.contains('hero');
    if (!hero) video.style.aspectRatio = video.width + ' / ' + video.height;
    const state = { visible: false, blocked: false };
    video.muted = true;
    video.autoplay = false;
    video.controls = false;
    video.pause();

    function update() {
      if (!hero) video.setAttribute('aria-label', texts().video + ' ' + video.dataset.video);
    }
    function sync() {
      if (document.hidden || !state.visible || paused || state.blocked ||
          document.documentElement.classList.contains('viewing')) {
        video.pause();
      } else if (video.paused && !video.error) {
        video.play().catch(error => {
          if (error.name !== 'AbortError') {
            state.blocked = true;
            if (!sprite && [...playback.values()].every(item => !item.state.visible || item.state.blocked)) {
              setPaused(true);
            }
          }
        });
      }
    }
    function failed() {
      if (hero) { video.hidden = true; return; }
      if (parent.querySelector('a')) return;
      const link = document.createElement('a');
      link.href = video.src;
      link.className = 'video-error';
      link.dataset.text = 'unavailable';
      link.textContent = texts().unavailable;
      parent.append(link);
    }
    video.addEventListener('error', failed);
    if (video.error) failed();
    document.addEventListener('ukara:language', update);
    playback.set(video, { state, sync });
    update();
  });

  function visible(video, value) {
    const { state, sync } = playback.get(video);
    state.visible = value;
    // Load only the first frame when automatic motion is disabled.
    if (value && paused && video.preload === 'none') video.preload = 'metadata';
    sync();
  }
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => visible(entry.target, entry.isIntersecting && entry.intersectionRatio > 0));
    }, { threshold: [0, .001] });
    playback.forEach((value, video) => observer.observe(video));
  } else {
    function refresh() {
      playback.forEach((value, video) => {
        const rect = video.getBoundingClientRect();
        visible(video, rect.bottom > 0 && rect.top < innerHeight);
      });
    }
    window.addEventListener('scroll', refresh, { passive: true });
    window.addEventListener('resize', refresh);
    refresh();
  }
  const syncAll = () => playback.forEach(item => item.sync());
  document.addEventListener('visibilitychange', syncAll);
  document.addEventListener('ukara:viewer', syncAll);
  window.addEventListener('pageshow', syncAll);

  // The GIF stays local. A canvas holds one frame while paused.
  const sprite = document.querySelector('.sprite');
  let setSprite;
  if (sprite) {
    const image = sprite.querySelector('img');
    const frame = document.createElement('canvas');
    frame.width = Number(image.getAttribute('width'));
    frame.height = Number(image.getAttribute('height'));
    frame.hidden = true;
    frame.setAttribute('aria-hidden', 'true');
    sprite.append(frame);
    setSprite = paused => {
      if (paused && image.naturalWidth) {
        const context = frame.getContext('2d');
        context.clearRect(0, 0, frame.width, frame.height);
        context.drawImage(image, 0, 0);
      }
      image.hidden = paused;
      frame.hidden = !paused;
      sprite.classList.add('ready');
    };
    image.addEventListener('load', () => setSprite(image.hidden));
    setSprite(paused);
  }

  function setPaused(value) {
    paused = value;
    if (!paused) playback.forEach(({ state }) => { state.blocked = false; });
    syncAll();
    if (setSprite) setSprite(paused);
    label();
  }
  button.addEventListener('click', () => setPaused(!paused));
  motion.addEventListener('change', () => {
    if (motion.matches) setPaused(true);
  });
})();
