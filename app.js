// GLAMIS website — progressive enhancement only. Plain JS, zero dependencies, zero cookies/tracking.
(() => {
  // YouTube trailer link — paste URL here later when published (one place in the code).
  const YOUTUBE_URL = 'https://youtu.be/p0MOaa6KJLY';

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---- 1. Muted video playback: only load & play when actually visible (saves data & holds 60fps) ----
  const heroVid = document.querySelector('.hero-media');
  if (heroVid && reducedMotion) {
    heroVid.pause();
    heroVid.removeAttribute('autoplay');
  }

  const ensureLoaded = vid => {
    if (!vid || vid.dataset.loaded) return;
    const src = vid.dataset.src;
    if (!src) return;
    vid.src = src;
    vid.dataset.loaded = '1';
    vid.load();
  };

  const tryPlay = vid => {
    if (!vid || reducedMotion) return;
    const panel = vid.closest('.veh-panel');
    if (panel && !panel.classList.contains('is-active')) return;
    ensureLoaded(vid);
    const p = vid.play();
    if (p && p.catch) p.catch(() => {});
  };

  const lazyVids = [...document.querySelectorAll('video.lazy-vid')];
  const visibleVids = new Set();

  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(entries => {
      for (const e of entries) {
        const v = e.target;
        if (e.isIntersecting) {
          visibleVids.add(v);
          tryPlay(v);
        } else {
          visibleVids.delete(v);
          if (!v.paused) v.pause();
        }
      }
    }, { rootMargin: '120px 0px', threshold: 0.15 });

    for (const v of lazyVids) io.observe(v);
    if (heroVid && !reducedMotion) {
      const heroIo = new IntersectionObserver(entries => {
        for (const e of entries) {
          if (e.isIntersecting) heroVid.play().catch(() => {});
          else heroVid.pause();
        }
      }, { threshold: 0.05 });
      heroIo.observe(heroVid);
    }
  }

  // ---- 2. Interactive Garage Stage (tabs + arrow keys + smooth video handoff) ----
  const garage = document.querySelector('[data-garage]');
  if (garage) {
    const tabs = [...garage.querySelectorAll('[role="tab"]')];
    const panels = [...garage.querySelectorAll('[role="tabpanel"]')];

    const selectTab = (tab, moveFocus = false) => {
      const targetId = tab.getAttribute('aria-controls');
      for (const t of tabs) {
        const on = t === tab;
        t.setAttribute('aria-selected', on ? 'true' : 'false');
        t.tabIndex = on ? 0 : -1;
      }
      for (const p of panels) {
        const on = p.id === targetId;
        p.classList.toggle('is-active', on);
        const v = p.querySelector('video');
        if (v) {
          if (on) tryPlay(v);
          else if (!v.paused) v.pause();
        }
      }
      if (moveFocus) tab.focus();
    };

    tabs.forEach((tab, idx) => {
      tab.tabIndex = idx === 0 ? 0 : -1;
      tab.addEventListener('click', () => selectTab(tab));
      tab.addEventListener('keydown', e => {
        if (e.key === 'ArrowRight') { e.preventDefault(); selectTab(tabs[(idx + 1) % tabs.length], true); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); selectTab(tabs[(idx - 1 + tabs.length) % tabs.length], true); }
        else if (e.key === 'Home') { e.preventDefault(); selectTab(tabs[0], true); }
        else if (e.key === 'End') { e.preventDefault(); selectTab(tabs[tabs.length - 1], true); }
      });
    });

    // Horizontal scroll hint (fade + arrows) on narrow phone screens
    const tabsWrap = garage.querySelector('[data-tabs-wrap]');
    const tabList = garage.querySelector('.garage-tabs');
    const prevBtn = tabsWrap?.querySelector('.tabs-prev');
    const nextBtn = tabsWrap?.querySelector('.tabs-next');
    if (tabsWrap && tabList && prevBtn && nextBtn) {
      const syncArrows = () => {
        const overflow = tabList.scrollWidth - tabList.clientWidth > 6;
        const canLeft = overflow && tabList.scrollLeft > 8;
        const canRight = overflow && tabList.scrollLeft < tabList.scrollWidth - tabList.clientWidth - 8;
        prevBtn.hidden = !canLeft;
        nextBtn.hidden = !canRight;
        tabsWrap.classList.toggle('has-more', canRight);
      };
      for (const btn of [prevBtn, nextBtn]) {
        btn.addEventListener('click', () => {
          const dir = Number(btn.dataset.tabsDir || 1);
          tabList.scrollBy({ left: dir * Math.max(180, tabList.clientWidth * 0.65), behavior: reducedMotion ? 'auto' : 'smooth' });
        });
      }
      tabList.addEventListener('scroll', syncArrows, { passive: true });
      window.addEventListener('resize', syncArrows, { passive: true });
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(syncArrows);
      syncArrows();
    }
  }

  // ---- 3. Interactive Real USGS Map Pins ----
  const mapBoard = document.querySelector('[data-map]');
  if (mapBoard) {
    const pins = [...mapBoard.querySelectorAll('.pin')];
    const cards = [...document.querySelectorAll('[data-pin-panel]')];

    const selectPin = pin => {
      const id = pin.dataset.pin;
      for (const p of pins) {
        const on = p === pin;
        p.classList.toggle('is-active', on);
        p.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
      for (const c of cards) {
        c.classList.toggle('is-active', c.dataset.pinPanel === id);
      }
    };

    for (const pin of pins) {
      pin.addEventListener('click', () => selectPin(pin));
    }
  }

  // ---- 4. On-Page Trailer Theatre Modal (plays with sound on user press!) ----
  const modal = document.getElementById('trailer-modal');
  const player = document.getElementById('trailer-player');
  const ytLink = document.getElementById('modal-yt');
  const closeBtn = modal?.querySelector('.modal-close');
  let lastTrigger = null;

  if (ytLink && YOUTUBE_URL) {
    ytLink.href = YOUTUBE_URL;
    ytLink.hidden = false;
  }

  const pauseBackground = () => {
    if (heroVid && !heroVid.paused) heroVid.pause();
    for (const v of lazyVids) if (!v.paused) v.pause();
  };

  const resumeBackground = () => {
    if (reducedMotion) return;
    if (heroVid) heroVid.play().catch(() => {});
    for (const v of visibleVids) tryPlay(v);
  };

  const openModal = trigger => {
    if (!modal || !player) return;
    lastTrigger = trigger;
    pauseBackground();
    modal.hidden = false;
    document.body.style.overflow = 'hidden';
    player.muted = false;
    player.currentTime = 0;
    const p = player.play();
    if (p && p.catch) p.catch(() => {});
    closeBtn?.focus();
  };

  const closeModal = () => {
    if (!modal || modal.hidden) return;
    player?.pause();
    modal.hidden = true;
    document.body.style.overflow = '';
    resumeBackground();
    lastTrigger?.focus();
  };

  for (const el of document.querySelectorAll('[data-open-trailer]')) {
    el.addEventListener('click', e => {
      e.preventDefault();
      openModal(el);
    });
  }
  for (const el of document.querySelectorAll('[data-close-trailer]')) {
    el.addEventListener('click', closeModal);
  }
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && modal && !modal.hidden) closeModal();
  });

  // ---- 5. Whip-Flag Mast Scroll Progress + Real Glamis Sky Label (60fps rAF-throttled) ----
  const mastClock = document.getElementById('mast-clock');
  const skySections = [...document.querySelectorAll('[data-sky]')];
  const SKY_LABELS = {
    golden: 'GOLDEN',
    day: 'NOON',
    afternoon: 'AFTERNOON',
    map: 'SURVEY',
    storm: 'STORM',
    night: 'MIDNIGHT',
    sunset: 'SUNSET',
  };

  let ticking = false;
  const updateScroll = () => {
    ticking = false;
    const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const p = Math.max(0, Math.min(1, window.scrollY / max));
    document.documentElement.style.setProperty('--scroll-p', p.toFixed(4));
    if (mastClock) {
      const mid = window.innerHeight * 0.45;
      let label = 'GOLDEN';
      for (const s of skySections) {
        const r = s.getBoundingClientRect();
        if (r.top <= mid) label = SKY_LABELS[s.dataset.sky] || label;
      }
      if (mastClock.textContent !== label) mastClock.textContent = label;
    }
  };
  window.addEventListener('scroll', () => {
    if (!ticking) { ticking = true; requestAnimationFrame(updateScroll); }
  }, { passive: true });
  updateScroll();
})();
