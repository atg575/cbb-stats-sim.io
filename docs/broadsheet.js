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

// Shared TV / Streaming Channel Extractor & Clickable Badge Renderer
(() => {
  const esc = (s) => String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  const ESPN_FAMILY = new Set([
    'espn', 'espn2', 'espnu', 'espnews', 'espn+', 'espn3',
    'accn', 'acc network', 'accnx', 'secn', 'sec network', 'secn+', 'abc'
  ]);

  // Direct linear channel feeds & OTT CBB hubs used when no per-game watch_url is found
  const NETWORK_HUB_URLS = {
    'fox':                   'https://www.foxsports.com/live/fox',
    'fs1':                   'https://www.foxsports.com/live/fs1',
    'fs2':                   'https://www.foxsports.com/live/fs2',
    'btn':                   'https://www.foxsports.com/live/btn',
    'big ten network':       'https://www.foxsports.com/live/btn',
    'b1g+':                  'https://www.bigtenplus.com/en-int/page/m-basketball',
    'cbs':                   'https://www.paramountplus.com/shows/ncaa-basketball-on-cbs/',
    'paramount+':            'https://www.paramountplus.com/shows/ncaa-basketball-on-cbs/',
    'cbssn':                 'https://www.cbssports.com/watch/cbs-sports-network',
    'cbs sports network':    'https://www.cbssports.com/watch/cbs-sports-network',
    'nbc':                   'https://www.peacocktv.com/sports/college-basketball',
    'peacock':               'https://www.peacocktv.com/sports/college-basketball',
    'usa':                   'https://www.usanetwork.com/live',
    'usa net':               'https://www.usanetwork.com/live',
    'tnt':                   'https://www.tntdrama.com/watchtnt',
    'tbs':                   'https://www.tbs.com/watchtbs',
    'trutv':                 'https://www.trutv.com/watchtrutv',
    'the cw':                'https://www.cwtv.com/sports/',
    'cw':                    'https://www.cwtv.com/sports/',
    'cw network':            'https://www.cwtv.com/sports/',
    'summit league network': 'https://sports.midco.com/watch/midco-sports-plus/summit-league-network/',
    'midco sports plus':     'https://sports.midco.com/watch/midco-sports-plus/',
    'nec front row':         'https://necfrontrow.com/',
    'necfrontrow':           'https://necfrontrow.com/',
    'mwn':                   'https://watch.themw.com/',
    'mw+':                   'https://watch.themw.com/',
    'mountain west network': 'https://watch.themw.com/',
    'flocollege':            'https://www.flocollege.com/',
    'flohoops':              'https://www.flocollege.com/',
    'swac tv':               'https://tv.swac.org/program-group/2f251d9f1db65fcd142e6eb860b49a73',
    'bet':                   'https://www.bet.com/how-to-watch',
    'bet her':               'https://www.bet.com/how-to-watch',
    'bet+':                  'https://www.bet.plus/',
    'youtube':               'https://www.youtube.com/live',
    'youtube tv':            'https://tv.youtube.com/',
  };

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

  function extractWatchUrl(ev, comp) {
    const allLinks = [...(comp?.links || []), ...(ev?.links || [])];
    const watchLink = allLinks.find((l) =>
      l?.href && (
        (Array.isArray(l.rel) && l.rel.some((r) => /watch|stream/i.test(r))) ||
        /espn\.com\/watch/i.test(l.href)
      )
    );
    return watchLink?.href || '';
  }

const CHANNEL_DOMAIN_HINTS = {
    'fox':                   ['foxsports.com', 'fox.com'],
    'fs1':                   ['foxsports.com', 'fox.com'],
    'fs2':                   ['foxsports.com', 'fox.com'],
    'btn':                   ['foxsports.com', 'fox.com'],
    'big ten network':       ['foxsports.com', 'fox.com'],
    'b1g+':                  ['bigtenplus.com'],
    'cbs':                   ['paramountplus.com', 'cbssports.com'],
    'paramount+':            ['paramountplus.com'],
    'cbssn':                 ['cbssports.com'],
    'cbs sports network':    ['cbssports.com'],
    'nbc':                   ['peacocktv.com', 'nbcsports.com'],
    'peacock':               ['peacocktv.com'],
    'usa':                   ['usanetwork.com', 'nbcsports.com'],
    'usa net':               ['usanetwork.com', 'nbcsports.com'],
    'tnt':                   ['tntdrama.com', 'max.com', 'hbomax.com'],
    'tbs':                   ['tbs.com', 'max.com', 'hbomax.com'],
    'trutv':                 ['trutv.com', 'max.com', 'hbomax.com'],
    'the cw':                ['cwtv.com'],
    'cw':                    ['cwtv.com'],
    'cw network':            ['cwtv.com'],
    'summit league network': ['midco'],
    'midco sports plus':     ['midco'],
    'nec front row':         ['necfrontrow.com'],
    'necfrontrow':           ['necfrontrow.com'],
    'mwn':                   ['themw.com'],
    'mw+':                   ['themw.com'],
    'mountain west network': ['themw.com'],
    'flocollege':            ['flocollege.com', 'flohoops.com'],
    'flohoops':              ['flocollege.com', 'flohoops.com'],
    'swac tv':               ['swac.org'],
    'bet':                   ['bet.com', 'bet.plus', 'paramountplus.com'],
    'bet her':               ['bet.com', 'bet.plus', 'paramountplus.com'],
    'bet+':                  ['bet.plus'],
    'youtube':               ['youtube.com', 'youtu.be'],
    'youtube tv':            ['tv.youtube.com', 'youtube.com'],
  };

  function resolveChannelUrl(name, ctx = {}) {
    const key = String(name || '').trim().toLowerCase();
    const eventId = ctx.eventId ? String(ctx.eventId).trim() : '';
    const espnGameUrl = eventId
      ? `https://www.espn.com/mens-college-basketball/game/_/gameId/${encodeURIComponent(eventId)}`
      : '';
    const rawDirect = ctx.watchUrl ? String(ctx.watchUrl).trim() : '';
    const directUrl = /^https?:\/\//i.test(rawDirect) ? rawDirect : '';
    const isEspnNet = ESPN_FAMILY.has(key);

    if (directUrl) {
      const lowUrl = directUrl.toLowerCase();
      if (isEspnNet) {
        if (lowUrl.includes('espn.com')) return directUrl;
      } else {
        const hints = CHANNEL_DOMAIN_HINTS[key];
        if (hints) {
          if (hints.some((h) => lowUrl.includes(h))) return directUrl;
        } else if (!lowUrl.includes('espn.com')) {
          return directUrl;
        }
      }
    }

    if (isEspnNet) {
      return espnGameUrl || 'https://www.espn.com/watch/';
    }
    if (NETWORK_HUB_URLS[key]) {
      return NETWORK_HUB_URLS[key];
    }
    return directUrl || espnGameUrl || '';
  }

  function renderBadges(channelStr, opts = {}) {
    if (!channelStr) return '';
    const allParts = String(channelStr).split('/').map((s) => s.trim()).filter(Boolean);
    if (!allParts.length) return '';

    const maxShow = opts.max || 2;
    const shown = allParts.slice(0, maxShow);
    const extra = allParts.length - shown.length;
    const fullTip = allParts.join(' / ');

    const makeBadge = (label, href, extraCls = '') => {
      if (href) {
        return `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()" class="cbb-tv-badge cbb-tv-link ${extraCls}" title="Watch on ${esc(fullTip)}">${esc(label)}</a>`;
      }
      return `<span class="cbb-tv-badge ${extraCls}" title="Broadcast: ${esc(fullTip)}">${esc(label)}</span>`;
    };

    const items = shown.map((name) => makeBadge(name, resolveChannelUrl(name, opts))).join('');
    const morePill = extra > 0
      ? makeBadge(`+${extra}`, resolveChannelUrl(allParts[maxShow], opts), 'cbb-tv-more')
      : '';

    return `<span class="cbb-tv-group">${items}${morePill}</span>`;
  }

  window.CbbTv = { extractChannels, extractWatchUrl, resolveChannelUrl, renderBadges };

  // Shared 7-Day Model Accuracy Leader & 6/6 Unanimous Lock Helper
(() => {
  const MODEL_NAMES = [
    'Live Morey Z',
    'Consensus Morey Z',
    'Live Log5',
    'Consensus Log5',
    'Adj. Eff.',
    'Base'
  ];
  const CORRECT_GRADES = new Set(['TEAM', 'TEAM AND DIFF', 'ALL', 'SUPER ALL']);
  const EXACT_GRADES = new Set(['ALL', 'SUPER ALL']);

  let cachedGamesRef = null;
  let cachedSummary = null;

  function getBestRecentModel(games, windowSlates = 7) {
    const arr = Array.isArray(games) ? games : [];
    if (arr === cachedGamesRef && cachedSummary && cachedSummary._window === windowSlates) {
      return cachedSummary;
    }

    const dates = Array.from(new Set(arr.map((g) => g.d).filter(Boolean))).sort();
    const lastDates = new Set(dates.slice(-windowSlates));
    const windowGames = arr.filter((g) => lastDates.has(g.d));

    let best = {
      name: 'Live Morey Z',
      pct: 0,
      exactPct: -1,
      right: 0,
      total: 0,
      totalDays: dates.length,
      windowDays: Math.min(windowSlates, dates.length),
      windowGamesCount: windowGames.length,
      _window: windowSlates
    };

    MODEL_NAMES.forEach((mName) => {
      const valid = windowGames.filter((g) => g.m && g.m[mName]);
      if (!valid.length) return;
      const right = valid.filter((g) => CORRECT_GRADES.has(String(g.m[mName][4] || '').toUpperCase())).length;
      const exact = valid.filter((g) => EXACT_GRADES.has(String(g.m[mName][4] || '').toUpperCase())).length;
      const pct = (right / valid.length) * 100;
      const exactPct = (exact / valid.length) * 100;

      // Primary: highest 7-slate straight-up winner %; tie-breaker: ALL + SUPER ALL rate
      if (pct > best.pct + 1e-9 || (Math.abs(pct - best.pct) <= 1e-9 && exactPct > best.exactPct)) {
        best = { ...best, name: mName, pct, exactPct, right, total: valid.length };
      }
    });

    let agreeTot = 0;
    let agreeWins = 0;
    windowGames.forEach((g) => {
      if (!g.m || !MODEL_NAMES.every((mn) => g.m[mn])) return;
      const picks = MODEL_NAMES.map((mn) => (g.m[mn][0] >= g.m[mn][1] ? 1 : 2));
      if (!picks.every((p) => p === picks[0])) return;
      agreeTot++;
      if ((picks[0] === 1 && g.s1 > g.s2) || (picks[0] === 2 && g.s2 > g.s1)) agreeWins++;
    });

    best.unanimousPct = agreeTot ? (agreeWins / agreeTot) * 100 : 0;
    best.unanimousWins = agreeWins;
    best.unanimousTot = agreeTot;

    cachedGamesRef = arr;
    cachedSummary = best;
    return best;
  }

  function getPrimary(game, gamesOrModelName) {
    if (!game || !game.m) return { modelName: 'Live Morey Z', data: null };
    const preferred = typeof gamesOrModelName === 'string'
      ? gamesOrModelName
      : getBestRecentModel(gamesOrModelName).name;

    if (game.m[preferred]) return { modelName: preferred, data: game.m[preferred] };
    if (game.m['Live Morey Z']) return { modelName: 'Live Morey Z', data: game.m['Live Morey Z'] };
    const firstKey = Object.keys(game.m)[0];
    return { modelName: firstKey || preferred, data: firstKey ? game.m[firstKey] : null };
  }

  function getConsensusLock(game) {
    if (!game || !game.m) {
      return { isLock: false, agreeCount: 0, totalModels: 0, pickIsT1: true, pickTeam: '', avgWp: 0, minWp: 0, maxWp: 0 };
    }
    const entries = MODEL_NAMES.map((mn) => game.m[mn]).filter((md) => Array.isArray(md));
    if (entries.length === 0) {
      return { isLock: false, agreeCount: 0, totalModels: 0, pickIsT1: true, pickTeam: '', avgWp: 0, minWp: 0, maxWp: 0 };
    }
    const picks = entries.map((md) => md[0] >= md[1]);
    const t1Count = picks.filter(Boolean).length;
    const pickIsT1 = t1Count >= entries.length - t1Count;
    const agreeCount = pickIsT1 ? t1Count : (entries.length - t1Count);
    const isLock = entries.length === MODEL_NAMES.length && agreeCount === MODEL_NAMES.length;
    const wps = entries.map((md) => (pickIsT1 ? md[0] : md[1]));

    return {
      isLock,
      agreeCount,
      totalModels: entries.length,
      pickIsT1,
      pickTeam: pickIsT1 ? game.t1 : game.t2,
      avgWp: wps.reduce((s, v) => s + v, 0) / wps.length,
      minWp: Math.min(...wps),
      maxWp: Math.max(...wps)
    };
  }

  window.CbbModels = {
    MODEL_NAMES,
    getBestRecentModel,
    getPrimary,
    getConsensusLock
  };
})();
})();