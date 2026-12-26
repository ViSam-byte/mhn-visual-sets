/**
 * MHN Visual Sets — Accessible Horizontal Navigation Controller (Phase 6)
 *
 * Provides complete desktop, keyboard, and touch support for horizontal navigation strips:
 *  1. Native `overflow-x: auto` scrolling with a genuinely usable desktop scrollbar.
 *  2. Desktop mouse Drag-to-Scroll using Pointer Events (`setPointerCapture` / `releasePointerCapture`)
 *     with a 6 px drag threshold and click suppression after real drags (never blocks normal clicks
 *     or native touch swiping!).
 *  3. Desktop mouse wheel horizontal translation (vertical wheel scrolls horizontally only while
 *     the strip can scroll further in that direction; never traps vertical page scrolling).
 *  4. Semantic Left/Right arrow buttons (`‹` / `›`) that smoothly scroll and automatically
 *     disable/update at the left & right boundaries via `scroll` + `ResizeObserver`.
 *  5. Full keyboard navigation (`ArrowLeft`, `ArrowRight`, `Home`, `End`, `Enter`/`Space`) with
 *     roving `tabindex` and `prefers-reduced-motion` awareness.
 */

const DRAG_THRESHOLD_PX = 6;

function prefersReducedMotion() {
  return typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Attach full horizontal navigation behavior to a `.hscroll-wrap` container.
 * Returns a controller `{ update, destroy }` with clean teardown.
 */
export function initHorizontalNav(wrapperEl, options = {}) {
  if (!wrapperEl) return { update() {}, destroy() {} };

  const scroller = wrapperEl.querySelector('[data-hscroll-list]') || wrapperEl.firstElementChild;
  const prevBtn = wrapperEl.querySelector('[data-hscroll-prev]');
  const nextBtn = wrapperEl.querySelector('[data-hscroll-next]');
  if (!scroller) return { update() {}, destroy() {} };

  const itemSelector = options.itemSelector || 'button:not(:disabled)';
  const stepRatio = options.stepRatio ?? 0.68;

  let pointerActive = false;
  let pointerId = null;
  let startX = 0;
  let startScrollLeft = 0;
  let didDrag = false;
  let suppressClick = false;
  let rafPending = false;

  function update() {
    const maxScroll = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
    const hasOverflow = maxScroll > 2;
    const atStart = scroller.scrollLeft <= 1;
    const atEnd = scroller.scrollLeft >= maxScroll - 1;

    wrapperEl.classList.toggle('has-overflow', hasOverflow);
    wrapperEl.classList.toggle('can-scroll-left', hasOverflow && !atStart);
    wrapperEl.classList.toggle('can-scroll-right', hasOverflow && !atEnd);

    if (prevBtn) {
      const disabled = !hasOverflow || atStart;
      prevBtn.disabled = disabled;
      prevBtn.setAttribute('aria-disabled', String(disabled));
    }
    if (nextBtn) {
      const disabled = !hasOverflow || atEnd;
      nextBtn.disabled = disabled;
      nextBtn.setAttribute('aria-disabled', String(disabled));
    }
  }

  function scheduleUpdate() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => {
      rafPending = false;
      update();
    });
  }

  function scrollByDirection(dir) {
    const step = Math.max(180, Math.round(scroller.clientWidth * stepRatio));
    const behavior = prefersReducedMotion() ? 'auto' : 'smooth';
    scroller.scrollBy({ left: dir * step, behavior });
  }

  // --- Scroll arrow buttons ---
  const onPrevClick = () => scrollByDirection(-1);
  const onNextClick = () => scrollByDirection(1);
  if (prevBtn) prevBtn.addEventListener('click', onPrevClick);
  if (nextBtn) nextBtn.addEventListener('click', onNextClick);

  // --- Mouse Drag-to-Scroll via Pointer Events (leaves touch/pen 100% native!) ---
  const attachWindowDragListeners = () => {
    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
  };
  const detachWindowDragListeners = () => {
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', endDrag);
    window.removeEventListener('pointercancel', endDrag);
  };

  const onPointerDown = (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    // Do not hijack dragging when the user clicks directly on the native scrollbar track!
    const rect = scroller.getBoundingClientRect();
    if (e.clientY - rect.top > scroller.clientHeight) return;

    pointerActive = true;
    pointerId = e.pointerId;
    startX = e.clientX;
    startScrollLeft = scroller.scrollLeft;
    didDrag = false;
    suppressClick = false;
    attachWindowDragListeners();
  };

  const onPointerMove = (e) => {
    if (!pointerActive || e.pointerId !== pointerId) return;
    const dx = e.clientX - startX;

    if (!didDrag) {
      if (Math.abs(dx) < DRAG_THRESHOLD_PX) return;
      didDrag = true;
      suppressClick = true;
      scroller.classList.add('is-dragging');
      try {
        scroller.setPointerCapture(pointerId);
      } catch {
        // Ignore if pointer already moved outside element; window listener continues tracking cleanly!
      }
    }

    e.preventDefault();
    scroller.scrollLeft = startScrollLeft - dx;
    scheduleUpdate();
  };

  const endDrag = (e) => {
    if (!pointerActive || (e && e.pointerId !== pointerId)) return;
    pointerActive = false;
    detachWindowDragListeners();
    if (didDrag) {
      scroller.classList.remove('is-dragging');
      try {
        if (scroller.hasPointerCapture(pointerId)) scroller.releasePointerCapture(pointerId);
      } catch {
        // Ignore
      }
      // Clear click suppression after the browser dispatches (or skips) the trailing click event
      setTimeout(() => {
        suppressClick = false;
      }, 60);
    }
    pointerId = null;
    didDrag = false;
  };

  // Capture-phase click guard: prevents accidental weapon/tab selection right after a mouse drag
  const onClickCapture = (e) => {
    if (suppressClick) {
      e.preventDefault();
      e.stopPropagation();
      suppressClick = false;
    }
  };

  // --- Mouse Wheel Horizontal Translation ---
  const onWheel = (e) => {
    const maxScroll = scroller.scrollWidth - scroller.clientWidth;
    if (maxScroll <= 2) return;
    // Only translate predominantly vertical wheel gestures when the strip still has room in that direction
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && e.deltaY !== 0) {
      const goingRight = e.deltaY > 0;
      const canGo = goingRight ? scroller.scrollLeft < maxScroll - 1 : scroller.scrollLeft > 1;
      if (canGo) {
        e.preventDefault();
        scroller.scrollLeft += e.deltaY;
        scheduleUpdate();
      }
    }
  };

  // --- Full Keyboard Navigation (ArrowLeft / ArrowRight / Home / End) ---
  const onKeyDown = (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    const items = [...scroller.querySelectorAll(itemSelector)];
    if (!items.length) return;

    const currentIdx = items.indexOf(document.activeElement);
    if (currentIdx === -1) return;

    e.preventDefault();
    let targetIdx = currentIdx;
    if (e.key === 'ArrowRight') targetIdx = Math.min(items.length - 1, currentIdx + 1);
    else if (e.key === 'ArrowLeft') targetIdx = Math.max(0, currentIdx - 1);
    else if (e.key === 'Home') targetIdx = 0;
    else if (e.key === 'End') targetIdx = items.length - 1;

    const target = items[targetIdx];
    if (target) {
      for (const el of items) el.setAttribute('tabindex', el === target ? '0' : '-1');
      target.focus({ preventScroll: false });
      target.scrollIntoView({
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        block: 'nearest',
        inline: 'nearest',
      });
      scheduleUpdate();
    }
  };

  scroller.addEventListener('pointerdown', onPointerDown);
  scroller.addEventListener('lostpointercapture', endDrag);
  scroller.addEventListener('click', onClickCapture, true);
  scroller.addEventListener('wheel', onWheel, { passive: false });
  scroller.addEventListener('keydown', onKeyDown);
  scroller.addEventListener('scroll', scheduleUpdate, { passive: true });

  let ro = null;
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(scheduleUpdate);
    ro.observe(scroller);
    ro.observe(wrapperEl);
  }
  const onResize = () => scheduleUpdate();
  window.addEventListener('resize', onResize, { passive: true });

  update();

  return {
    update,
    destroy() {
      detachWindowDragListeners();
      if (prevBtn) prevBtn.removeEventListener('click', onPrevClick);
      if (nextBtn) nextBtn.removeEventListener('click', onNextClick);
      scroller.removeEventListener('pointerdown', onPointerDown);
      scroller.removeEventListener('lostpointercapture', endDrag);
      scroller.removeEventListener('click', onClickCapture, true);
      scroller.removeEventListener('wheel', onWheel);
      scroller.removeEventListener('keydown', onKeyDown);
      scroller.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', onResize);
      if (ro) ro.disconnect();
    },
  };
}
