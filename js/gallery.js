(() => {
  // Always place the next block at the lowest occupied height. New top edges
  // cannot precede older ones. Ties go left to right, with no DOM moves.
  function pack(gallery) {
    const styles = getComputedStyle(gallery);
    const columns = Number(styles.getPropertyValue('--columns'));
    const gap = parseFloat(styles.columnGap);
    const items = Array.from(gallery.children);
    if (columns <= 1) {
      gallery.classList.remove('packed');
      gallery.style.removeProperty('height');
      items.forEach(item => {
        item.style.removeProperty('left');
        item.style.removeProperty('top');
      });
      return;
    }
    gallery.classList.add('packed');
    const sizes = items.map(item => item.offsetHeight);
    const width = (gallery.clientWidth + gap) / columns;
    const heights = Array(columns).fill(0);
    items.forEach((item, index) => {
      // The sprite sheet needs the entire row below the two pixel-art videos.
      const wide = item.classList.contains('art') && document.body.classList.contains('game_art');
      const row = wide ? Math.max(...heights) : Math.min(...heights);
      const column = wide ? 0 : heights.indexOf(row);
      item.style.left = column * width + 'px';
      item.style.top = row + 'px';
      heights[column] = row + sizes[index] + gap;
      if (wide) heights.fill(heights[column]);
    });
    gallery.style.height = Math.max(...heights) - gap + 'px';
  }

  document.querySelectorAll('.gallery').forEach(gallery => {
    pack(gallery);
    let frame;
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => pack(gallery));
    }
    if ('ResizeObserver' in window) {
      const observer = new ResizeObserver(schedule);
      Array.from(gallery.children).forEach(item => observer.observe(item));
    }
    window.addEventListener('resize', schedule);
    gallery.addEventListener('load', schedule, true);
    gallery.addEventListener('loadedmetadata', schedule, true);
  });

  const images = Array.from(document.querySelectorAll('.art'));
  if (!images.length || !window.HTMLDialogElement) return;
  const dialog = document.createElement('dialog');
  if (typeof dialog.showModal !== 'function') return;
  dialog.className = 'viewer';
  document.body.append(dialog);

  function control(label, path) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'round';
    button.dataset.label = label;
    button.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="' + path + '"/></svg>';
    return button;
  }
  const bar = document.createElement('div');
  bar.className = 'viewer-bar';
  const position = document.createElement('output');
  position.setAttribute('aria-live', 'polite');
  const zoom = control('zoom', 'M20 20l-5-5M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM7 10h6M10 7v6');
  const close = control('close', 'M5 5l14 14M19 5L5 19');
  close.autofocus = true;
  bar.append(position, zoom, close);
  const stage = document.createElement('div');
  stage.className = 'stage';
  const picture = document.createElement('img');
  picture.draggable = false;
  stage.append(picture);
  const nav = document.createElement('div');
  nav.className = 'viewer-nav';
  const previous = control('previous', 'M15 5l-7 7 7 7');
  const next = control('next', 'M9 5l7 7-7 7');
  nav.append(previous, next);
  nav.hidden = images.length < 2;
  dialog.append(bar, stage, nav);

  let index = 0;
  let trigger;
  let startTouch;
  let drag;
  let moved = false;
  const labels = () => {
    const text = ukaraTexts[document.documentElement.lang];
    dialog.setAttribute('aria-label', text.viewer);
    dialog.querySelectorAll('button').forEach(button => {
      button.title = text[button.dataset.label];
      button.setAttribute('aria-label', button.title);
    });
  };
  function magnify(enlarged, x = .5, y = .5) {
    stage.classList.toggle('zoomed', enlarged);
    zoom.dataset.label = enlarged ? 'fit' : 'zoom';
    zoom.setAttribute('aria-pressed', String(enlarged));
    zoom.querySelector('path').setAttribute('d', 'M20 20l-5-5M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM7 10h6' + (enlarged ? '' : 'M10 7v6'));
    labels();
    stage.scrollLeft = enlarged ? picture.offsetWidth * x - stage.clientWidth / 2 : 0;
    stage.scrollTop = enlarged ? picture.offsetHeight * y - stage.clientHeight / 2 : 0;
  }
  function show(nextIndex) {
    index = (nextIndex + images.length) % images.length;
    const original = images[index].querySelector('img');
    picture.src = original.src;
    picture.alt = original.alt;
    position.textContent = (index + 1) + ' / ' + images.length;
    magnify(false);
  }
  function changeVisibility(open) {
    document.documentElement.classList.toggle('viewing', open);
    document.dispatchEvent(new Event('ukara:viewer'));
  }
  function dismiss() {
    if (!dialog.open || dialog.classList.contains('closing')) return;
    dialog.classList.add('closing');
    const finish = () => {
      dialog.classList.remove('closing');
      dialog.close();
      changeVisibility(false);
      trigger.focus({ preventScroll: true });
    };
    const animation = dialog.getAnimations?.().find(item => item.animationName === 'fade-out');
    if (animation) animation.finished.then(finish, finish);
    else finish();
  }
  images.forEach((link, i) => {
    link.setAttribute('aria-haspopup', 'dialog');
    link.addEventListener('click', event => {
      if (event.ctrlKey || event.shiftKey || event.altKey || event.metaKey || event.button !== 0) return;
      event.preventDefault();
      trigger = link;
      show(i);
      dialog.showModal();
      changeVisibility(true);
      close.focus({ preventScroll: true });
    });
  });
  close.addEventListener('click', dismiss);
  dialog.addEventListener('cancel', event => { event.preventDefault(); dismiss(); });
  dialog.addEventListener('click', event => {
    if (event.target !== picture && !event.target.closest('button')) dismiss();
  });
  previous.addEventListener('click', () => show(index - 1));
  next.addEventListener('click', () => show(index + 1));
  zoom.addEventListener('click', () => magnify(!stage.classList.contains('zoomed')));
  picture.addEventListener('pointerdown', event => {
    moved = false;
    if (event.pointerType !== 'mouse' || event.button !== 0 || !stage.classList.contains('zoomed')) return;
    drag = { x: event.clientX, y: event.clientY, left: stage.scrollLeft, top: stage.scrollTop };
    picture.setPointerCapture(event.pointerId);
  });
  picture.addEventListener('pointermove', event => {
    if (!drag) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!moved && Math.abs(dx) + Math.abs(dy) < 4) return;
    moved = true;
    stage.classList.add('dragging');
    stage.scrollLeft = drag.left - dx;
    stage.scrollTop = drag.top - dy;
  });
  picture.addEventListener('lostpointercapture', () => {
    drag = null;
    stage.classList.remove('dragging');
  });
  picture.addEventListener('click', event => {
    if (moved) return;
    const rect = picture.getBoundingClientRect();
    magnify(!stage.classList.contains('zoomed'), (event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height);
  });
  dialog.addEventListener('keydown', event => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      show(index + (event.key === 'ArrowLeft' ? -1 : 1));
    }
  });
  stage.addEventListener('touchstart', event => {
    startTouch = event.touches.length === 1 ? event.touches[0] : null;
  }, { passive: true });
  stage.addEventListener('touchend', event => {
    if (!startTouch || stage.classList.contains('zoomed') || images.length < 2) return;
    const point = event.changedTouches[0];
    const distance = point.clientX - startTouch.clientX;
    if (Math.abs(distance) > 55 && Math.abs(distance) > Math.abs(point.clientY - startTouch.clientY) * 1.5) {
      show(index + (distance > 0 ? -1 : 1));
    }
    startTouch = null;
  }, { passive: true });
})();
