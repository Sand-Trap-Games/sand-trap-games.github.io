/* ==========================================================================
   app.js — GLAMIS Site 2 Controller
   - Single YOUTUBE_URL source of truth
   - Portrait vs Landscape native media loading (zero double download)
   - Loops play strictly while visible in viewport
   - Scroll-driven 24h day clock, live USGS altimeter, interactive 3D terrain
   - Swipeable machine deck, storm scroll dissolve, on-page sound trailer
   ========================================================================== */
(() => {
  'use strict';

  // Single source of truth for external YouTube links
  const YOUTUBE_URL = 'https://youtu.be/p0MOaa6KJLY';
  const SHORT_SEND_URL = 'https://youtube.com/shorts/nPYUbS-rCUY';
  const SHORT_NIGHT_URL = 'https://youtube.com/shorts/hR1kJXVYml4';

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const portraitMQ = window.matchMedia('(max-aspect-ratio: 4/5)');

  // Sync all YouTube links from constants
  document.querySelectorAll('[data-yt="main"]').forEach(a => { a.href = YOUTUBE_URL; });
  document.querySelectorAll('[data-yt="short1"]').forEach(a => { a.href = SHORT_SEND_URL; });
  document.querySelectorAll('[data-yt="short2"]').forEach(a => { a.href = SHORT_NIGHT_URL; });

  // =========================================================================
  // 1. Live WebGL USGS 3DEP Terrain Engine
  // =========================================================================
  const dunesCanvas = document.getElementById('dunes');
  const glEngine = typeof window.initDunesGL === 'function' ? window.initDunesGL(dunesCanvas) : null;

  // =========================================================================
  // 2. Responsive Portrait/Landscape Video Loader + Play-Only-When-Seen
  // =========================================================================
  const allVideos = Array.from(document.querySelectorAll('video.loop-vid'));
  let cinemaOpen = false;
  let currentOrientation = portraitMQ.matches ? 'p' : 'l';

  function clipSrc(clip) {
    return `media/${currentOrientation}-${clip}.mp4`;
  }

  function isVideoAllowedToPlay(v) {
    if (reducedMotion || cinemaOpen) return false;
    // Only play the active slide in machine deck
    const slide = v.closest('.machine-slide');
    if (slide && !slide.classList.contains('active')) return false;
    // Only play the active HUD view (car vs bike)
    if (v.classList.contains('hud-vid') && !v.classList.contains('active')) return false;
    return true;
  }

  function ensureLoaded(v) {
    const want = clipSrc(v.dataset.clip);
    if (v.dataset.loadedSrc === want) return;
    v.dataset.loadedSrc = want;
    v.classList.remove('ready');
    v.src = want;
    v.load();
  }

  function tryPlay(v) {
    if (!isVideoAllowedToPlay(v)) {
      v.pause();
      return;
    }
    ensureLoaded(v);
    const p = v.play();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  }

  allVideos.forEach(v => {
    v.addEventListener('playing', () => v.classList.add('ready'));
    v.addEventListener('canplay', () => {
      if (!v.paused) v.classList.add('ready');
    });
  });

  // Strict viewport visibility tracking: loops ONLY play when seen!
  const visibleSet = new Set();
  const playObserver = new IntersectionObserver(entries => {
    for (const e of entries) {
      const v = e.target;
      if (e.isIntersecting) {
        visibleSet.add(v);
        if (isVideoAllowedToPlay(v)) tryPlay(v);
      } else {
        visibleSet.delete(v);
        v.pause();
      }
    }
  }, { rootMargin: '80px 0px 80px 0px', threshold: 0.08 });

  if (!reducedMotion) {
    allVideos.forEach(v => {
      playObserver.observe(v);
      if (v.dataset.eager === '1') tryPlay(v);
    });
  }

  portraitMQ.addEventListener('change', () => {
    const next = portraitMQ.matches ? 'p' : 'l';
    if (next === currentOrientation) return;
    currentOrientation = next;
    visibleSet.forEach(v => {
      if (isVideoAllowedToPlay(v)) tryPlay(v);
    });
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      allVideos.forEach(v => v.pause());
    } else if (!cinemaOpen && !reducedMotion) {
      visibleSet.forEach(v => { if (isVideoAllowedToPlay(v)) tryPlay(v); });
    }
  });

  // =========================================================================
  // 3. On-Page Cinema Trailer Player (Sound On, Esc / Backdrop to Close)
  // =========================================================================
  const cinema = document.getElementById('cinema');
  const trailerVideo = document.getElementById('trailer-video');
  const cinemaClose = document.getElementById('cinema-close');
  let lastTrigger = null;

  function openCinema(trigger) {
    lastTrigger = trigger || null;
    cinemaOpen = true;
    allVideos.forEach(v => v.pause());
    cinema.hidden = false;
    document.body.style.overflow = 'hidden';
    trailerVideo.muted = false;
    trailerVideo.currentTime = 0;
    const p = trailerVideo.play();
    if (p && typeof p.catch === 'function') p.catch(() => {});
    cinemaClose.focus();
  }

  function closeCinema() {
    if (!cinemaOpen) return;
    cinemaOpen = false;
    trailerVideo.pause();
    cinema.hidden = true;
    document.body.style.overflow = '';
    if (!reducedMotion) {
      visibleSet.forEach(v => { if (isVideoAllowedToPlay(v)) tryPlay(v); });
    }
    if (lastTrigger) lastTrigger.focus();
  }

  document.querySelectorAll('[data-trailer]').forEach(el => {
    el.addEventListener('click', e => {
      e.preventDefault();
      openCinema(el);
    });
  });
  cinemaClose.addEventListener('click', closeCinema);
  cinema.querySelectorAll('[data-close-cinema]').forEach(el => el.addEventListener('click', closeCinema));
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && cinemaOpen) closeCinema();
  });

  // =========================================================================
  // 4. Live Player HUD View Toggle (Stormfang X4 <-> Ripfang 450)
  // =========================================================================
  const hudCaptions = {
    car: 'Stormfang X4 chase view over noon dunes.',
    bike: 'Ripfang 450 chase view climbing noon ridges.',
  };
  const hudCaptionEl = document.getElementById('hud-caption');
  document.querySelectorAll('[data-hud-pick]').forEach(btn => {
    btn.addEventListener('click', () => {
      const which = btn.dataset.hudPick;
      document.querySelectorAll('[data-hud-pick]').forEach(b => {
        const on = b.dataset.hudPick === which;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
      });
      document.querySelectorAll('.hud-pic').forEach(p => p.classList.toggle('active', p.dataset.hud === which));
      document.querySelectorAll('.hud-vid').forEach(v => {
        const on = v.dataset.hud === which;
        v.classList.toggle('active', on);
        if (on && visibleSet.has(v)) tryPlay(v);
        else v.pause();
      });
      if (hudCaptionEl) hudCaptionEl.textContent = hudCaptions[which] || '';
    });
  });

  // =========================================================================
  // 5. Full-Bleed Swipeable Machine Deck (Touch + Tap + Arrows)
  // =========================================================================
  const deck = document.getElementById('machine-deck');
  const slides = Array.from(document.querySelectorAll('.machine-slide'));
  const mTabs = Array.from(document.querySelectorAll('.m-tab'));
  const mTitle = document.getElementById('machine-title');
  const mBlurb = document.getElementById('machine-blurb');
  let machineIdx = 0;

  function setMachine(next) {
    machineIdx = (next + slides.length) % slides.length;
    slides.forEach((sl, i) => {
      const on = i === machineIdx;
      sl.classList.toggle('active', on);
      if (on) {
        const h = sl.querySelector('.machine-info h3');
        const p = sl.querySelector('.machine-info p');
        if (mTitle && h) mTitle.textContent = h.textContent;
        if (mBlurb && p) mBlurb.textContent = p.textContent;
      }
      const v = sl.querySelector('video.loop-vid');
      if (!v) return;
      if (on && visibleSet.has(v)) tryPlay(v);
      else v.pause();
    });
    mTabs.forEach((tab, i) => {
      const on = i === machineIdx;
      tab.classList.toggle('on', on);
      tab.setAttribute('aria-selected', String(on));
      if (on) tab.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
    });
  }

  mTabs.forEach(tab => tab.addEventListener('click', () => setMachine(Number(tab.dataset.pick))));
  document.getElementById('veh-prev')?.addEventListener('click', () => setMachine(machineIdx - 1));
  document.getElementById('veh-next')?.addEventListener('click', () => setMachine(machineIdx + 1));

  // Physical horizontal swipe on phones & trackpads
  let swipeX0 = 0, swipeY0 = 0, swiping = false;
  deck?.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    swipeX0 = e.clientX; swipeY0 = e.clientY; swiping = true;
  }, { passive: true });
  deck?.addEventListener('pointerup', e => {
    if (!swiping) return;
    swiping = false;
    const dx = e.clientX - swipeX0, dy = e.clientY - swipeY0;
    if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      setMachine(machineIdx + (dx < 0 ? 1 : -1));
    }
  }, { passive: true });
  deck?.addEventListener('keydown', e => {
    if (e.key === 'ArrowRight') setMachine(machineIdx + 1);
    if (e.key === 'ArrowLeft') setMachine(machineIdx - 1);
  });

  // =========================================================================
  // 5B. Full-Screen Cockpits Deck (All 16 Vehicles + 3 Helicopters)
  // =========================================================================
  const COCKPITS = [
    { id: 'stormfang', name: 'Stormfang X4', cat: 'Sand Car', grp: 'dunes', blurb: 'Four-seat, wide-body, twin-turbo V8 sand car.' },
    { id: 'sunfang', name: 'Sunfang TT', cat: 'Sand Car', grp: 'dunes', blurb: 'Two-seat, twin-turbo V8 long-travel sand car.' },
    { id: 'sunset-v8', name: 'Sunset V8', cat: 'Sand Car', grp: 'dunes', blurb: 'Two-seat, rear-engine V8 sand car.' },
    { id: 'ironfang', name: 'Ironfang ST', cat: 'Sand Truck', grp: 'dunes', blurb: 'Two-seat V8 sand truck: a pickup body on long travel.' },
    { id: 'utv', name: 'Slipface R2', cat: 'Side-by-Side', grp: 'dunes', blurb: 'Two-seat, four-wheel-drive sport side-by-side.' },
    { id: 'rail', name: 'Dune Rail 1600', cat: 'Sand Rail', grp: 'dunes', blurb: 'Bare-frame classic with a turbocharged air-cooled flat four.' },
    { id: 'truck', name: 'Big Sand Unlimited', cat: 'Race Truck', grp: 'dunes', blurb: 'Long-travel desert race truck, 1,100 horsepower.' },
    { id: 'monster', name: 'Bone Dry', cat: 'Monster Truck', grp: 'dunes', blurb: 'Monster truck on 66-inch tires, 1,500 horsepower on methanol.' },
    { id: 'dirtbike', name: 'Ripfang 450', cat: 'Dirt Bike · Over the Bars', grp: 'dunes', blurb: 'Single-cylinder 450 motocross bike on sand tires.' },
    { id: 'buggy', name: 'The Lost Buggy', cat: 'Buried Find', grp: 'dunes', blurb: 'Fiberglass on a shortened pan, dug out of the dunes and rebuilt by you.' },
    { id: 'patrol', name: 'Patrol 4x4', cat: 'Service · Patrol', grp: 'service', blurb: 'Patrol pickup with lights and siren, for rangers, sheriff, and state park.' },
    { id: 'pursuit', name: 'Sunfang Pursuit', cat: 'Service · Pursuit', grp: 'service', blurb: 'Patrol sand car with lights and siren, for five services.' },
    { id: 'x4pursuit', name: 'Stormfang X4 Pursuit', cat: 'Service · Pursuit', grp: 'service', blurb: 'Four-seat patrol sand car with lights and siren.' },
    { id: 'deputy', name: 'Slipface Patrol', cat: 'Service · Deputy', grp: 'service', blurb: 'Sheriff side-by-side with emergency lights and siren.' },
    { id: 'medic', name: 'Dune Medic 1600', cat: 'Service · Medic', grp: 'service', blurb: 'Bowl Medics sand rail with a stretcher on top.' },
    { id: 'brush', name: 'Brush Truck 7', cat: 'Service · Fire', grp: 'service', blurb: 'Sandhaven County Fire, seven tonnes with pump and water.' },
    { id: 'heli-as350', name: 'Dune Hawk', cat: 'Helicopter', grp: 'air', blurb: 'Light turbine single, five seats, 847 shp.' },
    { id: 'heli-twin', name: 'Sand Stork', cat: 'Helicopter · Medevac', grp: 'air', blurb: 'Light twin turbine with a tail fan and a stretcher in the back.' },
    { id: 'heli-huey', name: 'Huey', cat: 'Helicopter', grp: 'air', blurb: 'Two broad blades, doors open, 1,400 shp.' },
  ];

  const cpDeck = document.getElementById('cockpit-deck');
  const cpImgA = document.getElementById('cockpit-img-a');
  const cpImgB = document.getElementById('cockpit-img-b');
  const cpCounter = document.getElementById('cp-counter');
  const cpCat = document.getElementById('cp-cat');
  const cpName = document.getElementById('cp-name');
  const cpBlurb = document.getElementById('cp-blurb');
  const cpTabsEl = document.getElementById('cp-tabs');
  const cpGrpBtns = Array.from(document.querySelectorAll('.cp-grp'));

  let cpGroup = 'all';
  let cpList = COCKPITS.slice();
  let cpIdx = 0;
  let cpFrontA = true;
  const cpPreloaded = new Set();

  function cpSrc(item) { return `media/cockpits/${item.id}.webp`; }

  function preloadCockpit(item) {
    if (!item) return;
    const src = cpSrc(item);
    if (cpPreloaded.has(src)) return;
    cpPreloaded.add(src);
    const im = new Image();
    im.decoding = 'async';
    im.src = src;
  }

  function renderCockpitTabs() {
    if (!cpTabsEl) return;
    cpTabsEl.innerHTML = '';
    cpList.forEach((item, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'm-tab' + (i === cpIdx ? ' on' : '');
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(i === cpIdx));
      btn.textContent = item.name;
      btn.addEventListener('click', () => setCockpit(i));
      cpTabsEl.appendChild(btn);
    });
  }

  function setCockpit(next, scrollTab = true) {
    if (!cpList.length || !cpImgA || !cpImgB) return;
    cpIdx = (next + cpList.length) % cpList.length;
    const item = cpList[cpIdx];
    const src = cpSrc(item);

    const incoming = cpFrontA ? cpImgB : cpImgA;
    const outgoing = cpFrontA ? cpImgA : cpImgB;
    const finishSwap = () => {
      incoming.alt = `Driver's eye cockpit view inside ${item.name}`;
      incoming.removeAttribute('aria-hidden');
      incoming.classList.add('active');
      outgoing.classList.remove('active');
      outgoing.setAttribute('aria-hidden', 'true');
      cpFrontA = !cpFrontA;
    };
    if (incoming.getAttribute('src') === src && incoming.complete) {
      finishSwap();
    } else {
      incoming.onload = finishSwap;
      incoming.src = src;
      if (incoming.complete) finishSwap();
    }

    if (cpCounter) {
      const n = String(cpIdx + 1).padStart(2, '0');
      const tot = String(cpList.length).padStart(2, '0');
      cpCounter.textContent = `${n} / ${tot}`;
    }
    if (cpCat) cpCat.textContent = item.cat;
    if (cpName) cpName.textContent = item.name;
    if (cpBlurb) cpBlurb.textContent = item.blurb;

    if (cpTabsEl) {
      Array.from(cpTabsEl.children).forEach((tab, i) => {
        const on = i === cpIdx;
        tab.classList.toggle('on', on);
        tab.setAttribute('aria-selected', String(on));
        if (on && scrollTab) tab.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
      });
    }

    // Preload immediate neighbors for zero-lag tap/swipe
    preloadCockpit(cpList[(cpIdx + 1) % cpList.length]);
    preloadCockpit(cpList[(cpIdx - 1 + cpList.length) % cpList.length]);
  }

  function setCockpitGroup(grp) {
    cpGroup = grp;
    cpList = grp === 'all' ? COCKPITS.slice() : COCKPITS.filter(x => x.grp === grp);
    cpIdx = 0;
    cpGrpBtns.forEach(b => {
      const on = b.dataset.cpGroup === grp;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', String(on));
    });
    renderCockpitTabs();
    setCockpit(0, false);
  }

  if (cpDeck) {
    renderCockpitTabs();
    cpGrpBtns.forEach(b => b.addEventListener('click', () => setCockpitGroup(b.dataset.cpGroup)));
    document.getElementById('cp-prev')?.addEventListener('click', () => setCockpit(cpIdx - 1));
    document.getElementById('cp-next')?.addEventListener('click', () => setCockpit(cpIdx + 1));
    document.getElementById('cp-tap-prev')?.addEventListener('click', () => setCockpit(cpIdx - 1));
    document.getElementById('cp-tap-next')?.addEventListener('click', () => setCockpit(cpIdx + 1));

    let cpX0 = 0, cpY0 = 0, cpSwiping = false;
    cpDeck.addEventListener('pointerdown', e => {
      if (e.target.closest('button') && !e.target.classList.contains('cockpit-tap')) return;
      cpX0 = e.clientX; cpY0 = e.clientY; cpSwiping = true;
    }, { passive: true });
    cpDeck.addEventListener('pointerup', e => {
      if (!cpSwiping) return;
      cpSwiping = false;
      const dx = e.clientX - cpX0, dy = e.clientY - cpY0;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        setCockpit(cpIdx + (dx < 0 ? 1 : -1));
      }
    }, { passive: true });
    cpDeck.addEventListener('keydown', e => {
      if (e.key === 'ArrowRight') setCockpit(cpIdx + 1);
      if (e.key === 'ArrowLeft') setCockpit(cpIdx - 1);
    });
  }

  // =========================================================================
  // 6. Sandstorm Scroll Dissolve + Manual Toggle (Wall <-> Inside Headlights)
  // =========================================================================
  const stormStage = document.getElementById('storm-stage');
  const stormCaption = document.getElementById('storm-caption');
  let stormLock = null; // null = follows scroll; 'wall' or 'inside' when user taps toggle

  function applyStormMix(val) {
    stormStage?.style.setProperty('--storm-in', String(val));
    const inside = val > 0.5;
    document.querySelectorAll('[data-storm-pick]').forEach(b => {
      const on = (b.dataset.stormPick === 'inside') === inside;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    if (stormCaption) {
      stormCaption.textContent = inside
        ? 'Inside the gale. Headlights cut a few car lengths through blowing dust.'
        : 'The dust wall rolls in from the west and wipes the tracks clean.';
    }
  }

  document.querySelectorAll('[data-storm-pick]').forEach(btn => {
    btn.addEventListener('click', () => {
      stormLock = btn.dataset.stormPick;
      applyStormMix(stormLock === 'inside' ? 1 : 0);
    });
  });

  // =========================================================================
  // 7. Interactive 3D USGS 3DEP Map Stage + Real Elevation Cross-Section
  // =========================================================================
  const terrainEl = document.getElementById('terrain');
  const terrainHead = document.getElementById('terrain-head');
  const terrainHud = document.getElementById('terrain-hud');
  const terrainArena = document.getElementById('terrain-arena');
  const terrainHint = document.getElementById('terrain-hint');
  const pinsLayer = document.getElementById('pins-layer');
  const lmChips = Array.from(document.querySelectorAll('.lm-chip'));
  const lmTag = document.getElementById('lm-tag');
  const lmElev = document.getElementById('lm-elev');
  const lmName = document.getElementById('lm-name');
  const lmAbout = document.getElementById('lm-about');
  const lmThumb = document.getElementById('lm-thumb');
  const profileFill = document.getElementById('profile-fill');
  const profileLine = document.getElementById('profile-line');
  const profileDot = document.getElementById('profile-dot');

  let terrainMeta = null;
  let pinNodes = [];
  let activeLmId = 'olds';

  function selectLandmark(id) {
    if (!terrainMeta) return;
    const lm = terrainMeta.landmarks.find(x => x.id === id) || terrainMeta.landmarks[0];
    activeLmId = lm.id;
    lmTag.textContent = lm.tag;
    lmElev.textContent = `${lm.ft} FT · ${lm.m.toFixed(1)} M`;
    lmName.textContent = lm.name;
    lmAbout.textContent = lm.about;
    lmThumb.src = `media/l-${lm.clip}.webp`;
    lmThumb.alt = `In-game view near ${lm.name}`;
    lmChips.forEach(c => {
      const on = c.dataset.lm === lm.id;
      c.classList.toggle('on', on);
      c.setAttribute('aria-selected', String(on));
    });
    pinNodes.forEach(({ lm: item, el }) => el.classList.toggle('on', item.id === lm.id));
    if (glEngine) {
      glEngine.state.focusU = lm.u;
      glEngine.state.focusV = lm.v;
    }
    // Position marker along real NW->SE USGS profile ribbon
    if (profileDot && terrainMeta.profile.length) {
      const diagT = Math.max(0, Math.min(1, ((lm.u + lm.v) * 0.5 - 0.14) / 0.72));
      const idx = Math.round(diagT * (terrainMeta.profile.length - 1));
      const h = terrainMeta.profile[idx];
      const norm = (h - terrainMeta.minM) / (terrainMeta.maxM - terrainMeta.minM);
      profileDot.setAttribute('cx', (diagT * 600).toFixed(1));
      profileDot.setAttribute('cy', (40 - norm * 34).toFixed(1));
    }
  }

  lmChips.forEach(c => c.addEventListener('click', () => selectLandmark(c.dataset.lm)));

  fetch('data/terrain-meta.json')
    .then(r => r.json())
    .then(meta => {
      terrainMeta = meta;
      // Draw real USGS cross-section SVG path from glamis.dem samples
      const prof = meta.profile;
      const span = meta.maxM - meta.minM;
      const pts = prof.map((h, i) => {
        const x = (i / (prof.length - 1)) * 600;
        const y = 40 - ((h - meta.minM) / span) * 34;
        return `${x.toFixed(1)} ${y.toFixed(1)}`;
      });
      profileLine.setAttribute('d', 'M' + pts.join(' L'));
      profileFill.setAttribute('d', `M0 44 L${pts.join(' L')} L600 44 Z`);

      // Build 3D-projected whip-flag pins
      pinsLayer.innerHTML = '';
      pinNodes = meta.landmarks.map(lm => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'pin';
        btn.textContent = lm.name;
        btn.addEventListener('click', e => {
          e.stopPropagation();
          selectLandmark(lm.id);
        });
        pinsLayer.appendChild(btn);
        return { lm, el: btn };
      });
      selectLandmark('olds');
    })
    .catch(() => {});

  // Direct finger / mouse drag on the live 3D dunes: orbit + sweep sunlight!
  let dragOn = false, dragX = 0, dragY = 0;
  let targetYaw = 0, targetPitch = 0, targetSun = 0;

  terrainArena?.addEventListener('pointerdown', e => {
    if (e.target.closest('.pin')) return;
    dragOn = true;
    dragX = e.clientX;
    dragY = e.clientY;
    terrainArena.classList.add('dragging');
    terrainArena.setPointerCapture(e.pointerId);
    if (terrainHint) terrainHint.style.opacity = '0.45';
  });
  terrainArena?.addEventListener('pointermove', e => {
    if (!dragOn) return;
    const dx = e.clientX - dragX;
    const dy = e.clientY - dragY;
    dragX = e.clientX;
    dragY = e.clientY;
    targetYaw = Math.max(-1.2, Math.min(1.2, targetYaw - dx * 0.0055));
    targetPitch = Math.max(-0.28, Math.min(0.42, targetPitch + dy * 0.0035));
    targetSun = Math.max(-1.4, Math.min(1.4, targetSun + dx * 0.0075));
  });
  function endDrag() {
    dragOn = false;
    terrainArena?.classList.remove('dragging');
  }
  terrainArena?.addEventListener('pointerup', endDrag);
  terrainArena?.addEventListener('pointercancel', endDrag);

  // =========================================================================
  // 8. Unified 60fps Scroll & Render Loop (Day Clock, Altimeter, Pins, WebGL)
  // =========================================================================
  const topbar = document.getElementById('topbar');
  const whipRail = document.getElementById('whip-rail');
  const whipFlag = document.getElementById('whip-flag');
  const whipTime = document.getElementById('whip-time');
  const whipAlt = document.getElementById('whip-alt');
  const whipMast = document.querySelector('.whip-mast');

  const CLOCK_LABELS = [
    [0.00, '12:00'],
    [0.24, '14:40'],
    [0.48, '16:50'],
    [0.64, '17:35'],
    [0.75, 'STORM'],
    [0.86, '23:40'],
    [0.96, '18:10'],
  ];

  function labelForProgress(p) {
    let best = CLOCK_LABELS[0][1];
    for (const [kp, lbl] of CLOCK_LABELS) {
      if (p >= kp - 0.04) best = lbl;
    }
    return best;
  }

  let lastScrollY = window.scrollY;
  let smoothSpeed = 0;

  function tick(now) {
    const scrollY = window.scrollY;
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const p = Math.max(0, Math.min(1, scrollY / maxScroll));

    // Scroll velocity drives sand grain speed
    const dy = Math.abs(scrollY - lastScrollY);
    lastScrollY = scrollY;
    const instSpeed = Math.min(2.5, dy / 36);
    smoothSpeed += (instSpeed - smoothSpeed) * 0.14;

    // Show floating bar & right-edge whip rail after leaving hero (hide whip rail in finale so text breathes)
    const pastHero = scrollY > window.innerHeight * 0.55;
    const finaleEl = document.getElementById('finale');
    const inFinale = finaleEl ? finaleEl.getBoundingClientRect().top < window.innerHeight * 0.55 : false;
    topbar.classList.toggle('show', pastHero);
    whipRail.classList.toggle('show', pastHero && !inFinale);

    // Update whip flag position & time label
    if (whipMast && whipFlag) {
      const h = whipMast.clientHeight - 12;
      whipFlag.style.setProperty('--whip-y', `${(p * h).toFixed(1)}px`);
    }
    if (whipTime) whipTime.textContent = labelForProgress(p);

    // Storm scroll dissolve (when not manually locked)
    if (stormStage && stormLock === null) {
      const r = stormStage.getBoundingClientRect();
      const mid = (window.innerHeight * 0.65 - r.top) / Math.max(1, r.height * 0.72);
      const stormIn = Math.max(0, Math.min(1, (mid - 0.35) / 0.42));
      stormStage.style.setProperty('--storm-in', stormIn.toFixed(3));
      const inside = stormIn > 0.5;
      document.querySelectorAll('[data-storm-pick]').forEach(b => {
        const on = (b.dataset.stormPick === 'inside') === inside;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
      });
    }

    // Compute how strongly the interactive #terrain stage occupies the screen
    let mapWeight = 0;
    let terrainRect = null;
    if (terrainEl) {
      terrainRect = terrainEl.getBoundingClientRect();
      const vh = window.innerHeight;
      const overlap = Math.max(0, Math.min(terrainRect.bottom, vh) - Math.max(terrainRect.top, 0));
      const frac = overlap / Math.max(1, Math.min(vh, terrainRect.height));
      mapWeight = Math.max(0, Math.min(1, (frac - 0.12) / 0.52));
    }

    if (glEngine) {
      const st = glEngine.state;
      st.progress = p;
      st.mapWeight += (mapWeight - st.mapWeight) * 0.12;
      st.scrollSpeed = smoothSpeed;
      st.yawOffset += (targetYaw - st.yawOffset) * 0.1;
      st.pitchOffset += (targetPitch - st.pitchOffset) * 0.1;
      st.sunOffset += (targetSun - st.sunOffset) * 0.1;

      glEngine.render(now);

      // Update live real USGS elevation altimeter in feet
      if (whipAlt && terrainMeta) {
        const h01 = glEngine.sampleHeight01(st.camU, st.camV);
        const ft = Math.round(terrainMeta.minFt + h01 * (terrainMeta.maxFt - terrainMeta.minFt));
        whipAlt.textContent = `${ft} FT`;
      }

      // Project 3D landmark whip-flag pins strictly inside the open sand between heading and HUD (never over text)
      if (pinNodes.length && terrainArena && mapWeight > 0.08) {
        const ar = terrainArena.getBoundingClientRect();
        const headBottom = terrainHead ? terrainHead.getBoundingClientRect().bottom : ar.top;
        const hudTop = terrainHud ? terrainHud.getBoundingClientRect().top : ar.bottom;
        const minY = Math.max(ar.top, headBottom) + 46;
        const maxY = Math.min(ar.bottom, hudTop) - 18;
        const padX = 56;
        for (const { lm, el } of pinNodes) {
          const pt = glEngine.projectUV(lm.u, lm.v);
          if (!pt || !pt.inView) {
            el.style.opacity = '0';
            el.style.pointerEvents = 'none';
            continue;
          }
          const lx = pt.x - ar.left;
          const ly = pt.y - ar.top;
          const ok = lx > padX && lx < ar.width - padX && pt.y > minY && pt.y < maxY;
          el.style.opacity = ok ? String(Math.min(1, mapWeight * 1.4)) : '0';
          el.style.pointerEvents = ok ? 'auto' : 'none';
          el.style.transform = `translate(${lx.toFixed(1)}px, ${ly.toFixed(1)}px) translate(-50%, -100%)${lm.id === activeLmId ? ' scale(1.08)' : ''}`;
        }
      } else if (pinNodes.length) {
        for (const { el } of pinNodes) {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
        }
      }
    }

    if (!reducedMotion) {
      requestAnimationFrame(tick);
    }
  }

  if (reducedMotion) {
    tick(0);
    window.addEventListener('scroll', () => tick(0), { passive: true });
  } else {
    requestAnimationFrame(tick);
  }
})();
