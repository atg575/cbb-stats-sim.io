// docs/broadsheet.js — Shared Masthead, Nav Sync, Editorial Ink Palette & 3D Back-and-Forth Page Turn
(() => {
  'use strict';

  const PAGE_ORDER = [
    'index.html',
    'schedule.html',
    'ratings.html',
    'models.html',
    'climate.html',
    'simulator.html',
    'bracket.html'
  ];

  const NAV_ITEMS = [
    { href: 'index.html', label: 'Home' },
    { href: 'schedule.html', label: 'Schedule' },
    { href: 'ratings.html', label: 'Power Ratings' },
    { href: 'models.html', label: 'Model Performance' },
    { href: 'climate.html', label: 'Climate' },
    { href: 'simulator.html', label: 'Matchup Lab' },
    { href: 'bracket.html', label: 'Bracketology' }
  ];

  const curPage = (window.location.pathname.split('/').pop() || 'index.html').toLowerCase();

  // -------------------------------------------------------------------------
  // 1. SYNC 6-PAGE NAVIGATION & ACTIVE HIGHLIGHT ACROSS EVERY PAGE
  // -------------------------------------------------------------------------
  const headerNav = document.querySelector('header nav');
  if (headerNav) {
    headerNav.id = 'main-nav';
    headerNav.innerHTML = NAV_ITEMS.map((item) => {
      const isMatch = item.href === curPage || (curPage === '' && item.href === 'index.html');
      const cls = isMatch
        ? 'px-3 sm:px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-all bg-orange-500 text-white shadow'
        : 'px-3 sm:px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-all text-slate-300 hover:text-white';
      return `<a href="${item.href}" class="${cls}">${item.label}</a>`;
    }).join('');
  }

  // -------------------------------------------------------------------------
  // 2. INJECT INTERIOR BROADSHEET SECTION MASTHEAD
  // -------------------------------------------------------------------------
  const SECTION_META = {
    'schedule.html': {
      code: 'Daily Schedule & Results',
      title: 'Today’s Slate, Tipoff Times & Model Dots',
      sub: 'Scheduled games sorted chronologically by tipoff, completed finals sorted latest to earliest, with 6-model accuracy dots.'
    },
    'ratings.html': {
      code: 'Section A • Power Ratings',
      title: 'Power Ratings & National Comparisons',
      sub: 'All 365 Division I programs across Consensus, Injury-Adjusted Live, AV Poll, NCAA NET & Human Polls.'
    },
    'models.html': {
      code: 'Section B • Model Performance',
      title: 'Simulation Models & Accuracy Matrix',
      sub: '6 simulation engines audited across 10 confidence tiers, cross-model agreement cohorts & historical game logs.'
    },
    'climate.html': {
      code: 'Section C • National Climate',
      title: 'National Landscape & Momentum',
      sub: 'Conference power hierarchy, 7-day rank stock watch & roster availability injury deltas.'
    },
    'simulator.html': {
      code: 'Section D • Matchup Lab',
      title: 'Head-to-Head Monte Carlo Simulator',
      sub: 'Live custom 6-model Monte Carlo matchup engine & tale of the tape across all 365 Division I teams.'
    },
    'bracket.html': {
      code: 'Section E • 2027 Bracketology',
      title: '76-Team NCAA Tournament Projection',
      sub: 'Interactive 4-region visual bracket, Dayton Opening Round, bubble cutline & national bracketologist comparison.'
    }
  };

  const mainEl = document.querySelector('body > main');
  const meta = SECTION_META[curPage];
  if (mainEl && meta && !document.getElementById('bs-section-masthead')) {
    const dateStr = new Date().toLocaleDateString('en-US', {
      weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'
    });

    const mast = document.createElement('section');
    mast.id = 'bs-section-masthead';
    mast.className = 'bs-masthead';
    mast.innerHTML = `
      <div class="bs-masthead-top">
        <span style="color:#9a3412;font-weight:700;">● ${meta.code}</span>
        <span>${dateStr}</span>
        <a href="index.html" style="color:#181512;font-weight:700;text-decoration:underline;text-underline-offset:2px;">← Return to Front Page</a>
      </div>
      <div class="bs-masthead-main">
        <a href="index.html" class="bs-masthead-brand" title="The Consensus Front Page">The Consensus</a>
        <div style="text-align:right;">
          <div class="bs-masthead-section">${meta.title}</div>
          <div class="bs-masthead-sub">${meta.sub}</div>
        </div>
      </div>
    `;

    const banner = document.getElementById('data-load-banner');
    if (banner && banner.parentElement === mainEl) {
      banner.insertAdjacentElement('afterend', mast);
    } else {
      mainEl.prepend(mast);
    }
  }

  // -------------------------------------------------------------------------
  // 3. EDITORIAL PRINT-INK PALETTE FOR CHARTS & INLINE MODEL DOTS / BARS
  // -------------------------------------------------------------------------
  const EDITORIAL_PALETTE = {
    'Live Morey Z': '#9a3412',      // Burnt Sienna
    'Consensus Morey Z': '#1e4e68', // Prussian Press Blue
    'Live Log5': '#6b2d5c',         // Oxblood Plum
    'Consensus Log5': '#1b5e58',    // Verdigris Teal
    'Adj. Eff.': '#3f6212',         // Editorial Olive
    'Base': '#a16207'               // Antique Ochre
  };
  window.CONSENSUS_MODEL_COLORS = EDITORIAL_PALETTE;

  // Remap legacy neon hex/rgb values to the vintage newsprint ink palette
  const INK_REMAP = {
    '#f97316': '#9a3412', 'rgb(249, 115, 22)': '#9a3412',
    '#38bdf8': '#1e4e68', 'rgb(56, 189, 248)': '#1e4e68',
    '#a855f7': '#6b2d5c', 'rgb(168, 85, 247)': '#6b2d5c',
    '#2dd4bf': '#1b5e58', 'rgb(45, 212, 191)': '#1b5e58',
    '#10b981': '#3f6212', 'rgb(16, 185, 129)': '#3f6212',
    '#facc15': '#a16207', 'rgb(250, 204, 21)': '#a16207',
    '#64748b': '#786f62', 'rgb(100, 116, 139)': '#786f62'
  };

  const mapInkColor = (val) => {
    if (typeof val === 'string') return INK_REMAP[val.toLowerCase().trim()] || val;
    if (Array.isArray(val)) return val.map((c) => INK_REMAP[String(c).toLowerCase().trim()] || c);
    return val;
  };

  // Patch Chart.js charts automatically
  if (typeof window.Chart !== 'undefined') {
    window.Chart.register({
      id: 'consensusNewsprintInk',
      beforeUpdate(chart) {
        const scales = chart.options?.scales || {};
        Object.values(scales).forEach((axis) => {
          if (!axis) return;
          if (axis.grid && axis.grid.display !== false) {
            axis.grid.color = 'rgba(31, 27, 23, 0.13)';
          }
          if (axis.ticks) axis.ticks.color = '#4a443b';
          if (axis.title) axis.title.color = '#4a443b';
          axis.border = { ...(axis.border || {}), color: 'rgba(31, 27, 23, 0.35)' };
        });

        const legendLabels = chart.options?.plugins?.legend?.labels;
        if (legendLabels) legendLabels.color = '#181512';

        const tooltip = chart.options?.plugins?.tooltip;
        if (tooltip && tooltip.enabled !== false) {
          tooltip.backgroundColor = '#181512';
          tooltip.titleColor = '#f3ede0';
          tooltip.bodyColor = '#e8e0ce';
          tooltip.borderColor = '#9a3412';
          tooltip.borderWidth = 1;
        }

        const isScatter = chart.config?.type === 'scatter';
        (chart.data?.datasets || []).forEach((ds) => {
          if (ds.backgroundColor) ds.backgroundColor = mapInkColor(ds.backgroundColor);
          if (isScatter) {
            ds.borderColor = '#f3ede0';
          } else if (ds.borderColor) {
            ds.borderColor = mapInkColor(ds.borderColor);
          }
        });
      }
    });
  }

  // Also remap inline model dots & progress bars rendered dynamically on models.html / climate.html
  function remapInlineModelColors(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll('[style*="background-color"]').forEach((el) => {
      const cur = (el.style.backgroundColor || '').toLowerCase().trim();
      if (INK_REMAP[cur]) el.style.backgroundColor = INK_REMAP[cur];
    });
  }

  if (mainEl && !document.getElementById('uni-scroll-stage')) {
    remapInlineModelColors(mainEl);
    const mo = new MutationObserver((mutations) => {
      mutations.forEach((m) => {
        m.addedNodes.forEach((node) => {
          if (node.nodeType === 1) remapInlineModelColors(node);
        });
      });
    });
    mo.observe(mainEl, { childList: true, subtree: true });
  }

  // -------------------------------------------------------------------------
  // 4. 3D BACK-AND-FORTH NEWSPAPER PAGE-TURN TRANSITION
  // -------------------------------------------------------------------------
  const TURN_KEY = 'cbb_newspaper_page_turn';
  const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function syncHeaderHeightVar() {
    const hdr = document.querySelector('header');
    if (hdr) {
      document.documentElement.style.setProperty('--bs-hdr-h', `${hdr.offsetHeight}px`);
    }
  }

  function ensureTurnOverlay() {
    syncHeaderHeightVar();
    let ov = document.getElementById('bs-page-turn-overlay');
    if (ov) return ov;
    ov = document.createElement('div');
    ov.id = 'bs-page-turn-overlay';
    ov.setAttribute('aria-hidden', 'true');
    ov.innerHTML = `
      <div id="bs-turn-stage">
        <div id="bs-turn-shadow"></div>
        <div id="bs-turn-leaf">
          <div class="bs-leaf-face bs-leaf-front"></div>
          <div class="bs-leaf-face bs-leaf-back"></div>
        </div>
      </div>
    `;
    document.body.appendChild(ov);
    return ov;
  }

  function clearTurnOverlay() {
    const ov = document.getElementById('bs-page-turn-overlay');
    if (ov) ov.className = '';
  }

  function playArrivalPageTurn() {
    if (prefersReduced) return;
    let payload = null;
    try {
      const raw = sessionStorage.getItem(TURN_KEY);
      if (raw) {
        payload = JSON.parse(raw);
        sessionStorage.removeItem(TURN_KEY);
      }
    } catch {
      return;
    }
    if (!payload || (Date.now() - payload.ts) > 4500) return;

    // When turning back to index.html, bypass the cloud opening veil so the page turn lands cleanly
    const cloudVeil = document.getElementById('cloud-opening-veil');
    const entranceWrap = document.getElementById('uni-entrance-wrap');
    if (cloudVeil) cloudVeil.style.display = 'none';
    if (entranceWrap) entranceWrap.style.animation = 'none';

    const ov = ensureTurnOverlay();
    // Force layout flush so the CSS animation always restarts cleanly
    ov.className = '';
    void ov.offsetWidth;
    ov.className = payload.dir === 'backward' ? 'active turn-enter-backward' : 'active turn-enter-forward';

    const leaf = document.getElementById('bs-turn-leaf');
    let cleared = false;
    const done = () => {
      if (cleared) return;
      cleared = true;
      clearTurnOverlay();
    };
    if (leaf) leaf.addEventListener('animationend', done, { once: true });
    setTimeout(done, 460);
  }

  let navigating = false;
  document.addEventListener('click', (e) => {
    if (prefersReduced || navigating) return;
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;

    const link = e.target.closest('a[href]');
    if (!link) return;
    if (link.target === '_blank' || link.hasAttribute('download')) return;

    const rawHref = link.getAttribute('href') || '';
    if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('mailto:') || rawHref.startsWith('javascript:')) return;

    let destUrl;
    try {
      destUrl = new URL(link.href, window.location.href);
    } catch {
      return;
    }
    if (destUrl.origin !== window.location.origin) return;

    const destPage = (destUrl.pathname.split('/').pop() || 'index.html').toLowerCase();
    if (!destPage.endsWith('.html')) return;
    if (destPage === curPage && destUrl.search === window.location.search) return;

    e.preventDefault();
    navigating = true;

    const curIdx = PAGE_ORDER.indexOf(curPage);
    const destIdx = PAGE_ORDER.indexOf(destPage);
    const dir = (curIdx !== -1 && destIdx !== -1 && destIdx < curIdx) ? 'backward' : 'forward';

    try {
      sessionStorage.setItem(TURN_KEY, JSON.stringify({ dir, from: curPage, to: destPage, ts: Date.now() }));
    } catch {}

    const ov = ensureTurnOverlay();
    ov.className = '';
    void ov.offsetWidth;
    ov.className = dir === 'backward' ? 'active turn-exit-backward' : 'active turn-exit-forward';

    setTimeout(() => {
      window.location.href = destUrl.href;
    }, 315);
  });

window.addEventListener('resize', syncHeaderHeightVar);
  window.addEventListener('pageshow', (e) => {
    navigating = false;
    if (e.persisted) clearTurnOverlay();
  });

  syncHeaderHeightVar();
  playArrivalPageTurn();
})();

// Shared TV / Streaming Channel Extractor & Logo Badge Renderer
(() => {
  const TV_LOGO_MAP = {
    'espn': 'espn.svg',
    'espn2': 'espn2.svg',
    'espnu': 'espnu.svg',
    'espnews': 'espnews.svg',
    'espn+': 'espn-plus.svg',
    'accn': 'accn.svg',
    'acc network': 'accn.svg',
    'accnx': 'accn.svg',
    'secn': 'secn.svg',
    'sec network': 'secn.svg',
    'secn+': 'secn.svg',
    'abc': 'abc.svg',
    'fox': 'fox.svg',
    'fs1': 'fs1.svg',
    'fs2': 'fs2.svg',
    'btn': 'btn.svg',
    'big ten network': 'btn.svg',
    'b1g+': 'b1g-plus.svg',
    'cbs': 'cbs.svg',
    'cbssn': 'cbssn.svg',
    'cbs sports network': 'cbssn.svg',
    'paramount+': 'paramount-plus.svg',
    'nbc': 'nbc.svg',
    'peacock': 'peacock.svg',
    'usa': 'usa.svg',
    'usa net': 'usa.svg',
    'tnt': 'tnt.svg',
    'tbs': 'tbs.svg',
    'trutv': 'trutv.svg',
    'the cw': 'cw.svg',
    'cw': 'cw.svg',
    'cw network': 'cw.svg',
    'flocollege': 'flocollege.svg',
    'flohoops': 'flocollege.svg',
    'mwn': 'mwn.svg',
    'mountain west network': 'mwn.svg',
    'nec front row': 'nec-front-row.svg',
    'necfrontrow': 'nec-front-row.svg',
  };

  const esc = (s) => String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  function extractChannels(comp) {
    const seen = new Set();
    const tv = [];
    const stream = [];

    (comp?.geoBroadcasts || []).forEach((b) => {
      const name = (b?.media?.shortName || '').trim();
      if (!name || seen.has(name)) return;
      seen.add(name);
      if ((b?.type?.shortName || '').toUpperCase() === 'TV') tv.push(name);
      else stream.push(name);
    });

    if (!tv.length && !stream.length) {
      (comp?.broadcasts || []).forEach((b) => {
        const mediaName = (b?.media?.shortName || '').trim();
        if (mediaName && !seen.has(mediaName)) { seen.add(mediaName); tv.push(mediaName); }
        (b?.names || []).forEach((raw) => {
          const name = String(raw || '').trim();
          if (name && !seen.has(name)) { seen.add(name); tv.push(name); }
        });
      });
    }

    if (!tv.length && !stream.length && comp?.broadcast) {
      return String(comp.broadcast).trim();
    }
    return [...tv, ...stream].slice(0, 2).join(' / ');
  }

  function onLogoError(img) {
    const lbl = img.getAttribute('data-tv-label') || '';
    const span = document.createElement('span');
    span.className = 'tv-fallback-txt';
    span.textContent = lbl;
    img.replaceWith(span);
  }

  function renderBadges(channelStr, opts = {}) {
    if (!channelStr) return '';
    const heightPx = opts.height || 13;
    const parts = String(channelStr).split('/').map((s) => s.trim()).filter(Boolean).slice(0, 2);
    if (!parts.length) return '';

    const items = parts.map((name) => {
      const file = TV_LOGO_MAP[name.toLowerCase()];
      const inner = file
        ? `<img src="tv-logos/${file}" alt="${esc(name)}" data-tv-label="${esc(name)}" loading="lazy"
                style="height:${heightPx}px;width:auto;max-width:88px;object-fit:contain;display:block;"
                onerror="window.CbbTv.onLogoError(this)" />`
        : `<span class="tv-fallback-txt">${esc(name)}</span>`;

      return `<span class="cbb-tv-badge" title="Broadcast: ${esc(name)}">${inner}</span>`;
    }).join('');

    return `<span class="cbb-tv-group">${items}</span>`;
  }

  window.CbbTv = { extractChannels, renderBadges, onLogoError };
})();