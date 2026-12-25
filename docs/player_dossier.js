// docs/player_dossier.js — Shared Newsprint Player Scouting Dossier for The Consensus CBB
(() => {
  'use strict';

  const STATE = {
    playersPayload: null,
    playerBySlug: new Map(),
    playerByPid: new Map(),
    teamMap: new Map(),
    historyCache: new Map(), // teamSlug -> { dates, players }
    monolithicHistory: null, // fallback for docs/player_rank_history.json
    loadingPlayers: null,
    activePlayer: null,
    activeMetric: 'pts',
    chartInstance: null
  };

  const METRIC_META = {
    pts:         { label: 'PPG',   full: 'Points Per Game',           fmt: (v) => v.toFixed(1) },
    treb:        { label: 'RPG',   full: 'Rebounds Per Game',         fmt: (v) => v.toFixed(1) },
    ast:         { label: 'APG',   full: 'Assists Per Game',          fmt: (v) => v.toFixed(1) },
    o_rtg:       { label: 'ORtg',  full: 'Offensive Rating',          fmt: (v) => v.toFixed(1) },
    e_fg:        { label: 'eFG%',  full: 'Effective FG%',             fmt: (v) => `${v.toFixed(1)}%` },
    three_p_pct: { label: '3P%',   full: '3-Point Shooting %',        fmt: (v) => `${v.toFixed(1)}%` },
    ast_pct:     { label: 'AST%',  full: 'Assist Rate',               fmt: (v) => `${v.toFixed(1)}%` },
    to_pct:      { label: 'TOV%',  full: 'Turnover Rate (Lower = Better)', fmt: (v) => `${v.toFixed(1)}%` },
    drb_pct:     { label: 'DRB%',  full: 'Defensive Rebound %',       fmt: (v) => `${v.toFixed(1)}%` },
    blk_pct:     { label: 'BLK%',  full: 'Block Rate',                fmt: (v) => `${v.toFixed(1)}%` },
    porpag:      { label: 'PORPAG',full: 'Points Over Replacement',   fmt: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}` },
    bpm:         { label: 'BPM',   full: 'Box Plus-Minus',            fmt: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}` },
    ts_pct:      { label: 'TS%',   full: 'True Shooting %',           fmt: (v) => `${v.toFixed(1)}%` },
    two_p_pct:   { label: '2P%',   full: '2-Point %',                 fmt: (v) => `${v.toFixed(1)}%` },
    ft_pct:      { label: 'FT%',   full: 'Free Throw %',              fmt: (v) => `${v.toFixed(1)}%` },
    rim_pct:     { label: 'Rim%',  full: 'At-Rim Finishing %',        fmt: (v) => `${v.toFixed(1)}%` },
    orb_pct:     { label: 'ORB%',  full: 'Offensive Rebound %',       fmt: (v) => `${v.toFixed(1)}%` },
    stl_pct:     { label: 'STL%',  full: 'Steal Rate',                fmt: (v) => `${v.toFixed(1)}%` },
    ftr:         { label: 'FTr',   full: 'Free Throw Rate',           fmt: (v) => `${v.toFixed(1)}%` },
    dbpm:        { label: 'DBPM',  full: 'Defensive BPM',             fmt: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}` },
    obpm:        { label: 'OBPM',  full: 'Offensive BPM',             fmt: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}` },
    gmsc:        { label: 'GmSc',  full: 'Avg Hollinger Game Score',  fmt: (v) => v.toFixed(1) },
    em_bpr:      { label: 'BPR',   full: 'EvanMiya BPR',              fmt: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}` },
    em_obpr:     { label: 'OBPR',  full: 'EvanMiya Offensive BPR',    fmt: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}` },
    em_dbpr:     { label: 'DBPR',  full: 'EvanMiya Defensive BPR',    fmt: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}` },
  };

  const POSITION_GRID_METRICS = {
    Guard: ['ast_pct', 'to_pct', 'three_p_pct', 'ts_pct', 'ft_pct', 'stl_pct'],
    Wing:  ['e_fg', 'three_p_pct', 'two_p_pct', 'ftr', 'drb_pct', 'bpm'],
    Big:   ['two_p_pct', 'rim_pct', 'orb_pct', 'drb_pct', 'blk_pct', 'dbpm']
  };

  const HISTORY_TABS = ['bpm', 'em_bpr', 'gmsc', 'pts', 'treb', 'ast', 'o_rtg', 'e_fg', 'three_p_pct', 'ast_pct', 'to_pct', 'drb_pct', 'blk_pct', 'porpag'];

  const esc = (s) => String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const escJs = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const teamSlug = (name) => String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  const fmtVal = (metric, v) => {
    if (v === null || v === undefined || Number.isNaN(v)) return '—';
    const meta = METRIC_META[metric];
    return meta ? meta.fmt(Number(v)) : String(v);
  };
  const ordinal = (n) => {
    const v = Math.round(n);
    const m = v % 100;
    if (m >= 11 && m <= 13) return `${v}th`;
    return `${v}${['th', 'st', 'nd', 'rd'][v % 10] || 'th'}`;
  };

  // -------------------------------------------------------------------------
  // 1. NORMALIZE FULL OR COMPACT players.json RECORDS
  // -------------------------------------------------------------------------
  function normalizePlayer(raw, teamName, meta) {
    if (raw._norm) return raw;
    const rankKeys = meta?.rank_keys || [];
    const rubric = meta?.rubric || {};

    let natRk = raw.nat_rk || {};
    let posRk = raw.pos_rk || {};
    let posPct = raw.pos_pct || {};

    if (!raw.nat_rk && Array.isArray(raw.nrk) && rankKeys.length) {
      natRk = {}; posRk = {}; posPct = {};
      rankKeys.forEach((k, i) => {
        if (raw.nrk[i] != null) natRk[k] = raw.nrk[i];
        if (raw.prk && raw.prk[i] != null) posRk[k] = raw.prk[i];
        if (raw.ppct && raw.ppct[i] != null) posPct[k] = raw.ppct[i];
      });
    }

    const expandTags = (arr, isStrength) => {
      if (!Array.isArray(arr)) return [];
      return arr.map((item) => {
        if (!Array.isArray(item)) return item;
        const [metric, val, pct, prk, nrk] = item;
        const rInfo = (rubric[raw.pos_group] && rubric[raw.pos_group][metric]) || {};
        return {
          metric,
          label: rInfo.label || (METRIC_META[metric]?.full || metric),
          val,
          pos_pct: pct,
          pos_rk: prk,
          nat_rk: nrk,
          note: isStrength ? (rInfo.s || '') : (rInfo.w || '')
        };
      });
    };

    let rkSummary = raw.rk_summary || {};
    if (!raw.rk_summary && raw.rks) {
      rkSummary = {};
      Object.entries(raw.rks).forEach(([m, arr]) => {
        if (Array.isArray(arr)) rkSummary[m] = { hi: arr[0], lo: arr[1], d7: arr[2] };
      });
    }

    return {
      ...raw,
      team: raw.team || teamName,
      qualified: raw.qualified !== undefined ? Boolean(raw.qualified) : Boolean(raw.q),
      nat_rk: natRk,
      pos_rk: posRk,
      pos_pct: posPct,
      strengths: raw.strengths || expandTags(raw.str, true),
      weaknesses: raw.weaknesses || expandTags(raw.wk, false),
      rk_summary: rkSummary,
      _norm: true
    };
  }

  function indexPlayers(payload, teamsList) {
    if (Array.isArray(teamsList)) {
      STATE.teamMap = new Map();
      teamsList.forEach((t) => STATE.teamMap.set(String(t.team || '').toLowerCase(), t));
    }
    if (!payload || !payload.rosters) return;
    STATE.playersPayload = payload;
    STATE.playerBySlug = new Map();
    STATE.playerByPid = new Map();
    const meta = payload.meta || {};
    Object.entries(payload.rosters).forEach(([teamName, list]) => {
      list.forEach((raw) => {
        const p = normalizePlayer(raw, teamName, meta);
        STATE.playerBySlug.set(p.slug, p);
        STATE.playerByPid.set(String(p.pid), p);
      });
    });
  }

  async function ensurePlayersLoaded() {
    if (STATE.playersPayload) return true;
    if (!STATE.loadingPlayers) {
      STATE.loadingPlayers = fetch(`players.json?v=${Date.now()}`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((payload) => {
          if (payload && payload.rosters) {
            indexPlayers(payload, window.RAW_DATA?.teams);
            return true;
          }
          return false;
        })
        .catch(() => false);
    }
    return STATE.loadingPlayers;
  }

  async function fetchPlayerHistory(p) {
    const slug = teamSlug(p.team);
    if (STATE.historyCache.has(slug)) return STATE.historyCache.get(slug);

    // 1. Try compact per-team split file first: docs/player_history/<team_slug>.json
    try {
      const r = await fetch(`player_history/${slug}.json?v=${Date.now()}`, { cache: 'no-store' });
      if (r.ok) {
        const j = await r.json();
        STATE.historyCache.set(slug, j);
        return j;
      }
    } catch {}

    // 2. Fallback to monolithic docs/player_rank_history.json
    if (!STATE.monolithicHistory) {
      try {
        const r = await fetch(`player_rank_history.json?v=${Date.now()}`, { cache: 'no-store' });
        if (r.ok) STATE.monolithicHistory = await r.json();
      } catch {}
    }
    return STATE.monolithicHistory;
  }

  // -------------------------------------------------------------------------
  // 2. INJECT IDENTICAL NEWSPRINT CSS & MODAL DOM (MATCHING dossier.js)
  // -------------------------------------------------------------------------
  function ensureFonts() {
    if (document.getElementById('cbb-dossier-fonts')) return;
    const link = document.createElement('link');
    link.id = 'cbb-dossier-fonts';
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,600;0,6..72,700;1,6..72,400&family=Playfair+Display:ital,wght@0,700;0,800;0,900;1,700&display=swap';
    document.head.appendChild(link);
  }

  function ensureStyles() {
    if (document.getElementById('cbb-player-dossier-styles')) return;
    const style = document.createElement('style');
    style.id = 'cbb-player-dossier-styles';
    style.textContent = `
      #cbb-player-modal {
        --pd-paper: #f3ede0;
        --pd-layer-1: #eae1ce;
        --pd-layer-2: #e0d5be;
        --pd-ink: #181512;
        --pd-sub: #4a443b;
        --pd-muted: #6f675b;
        --pd-rule: #1f1b17;
        --pd-fiber: url("data:image/svg+xml,%3Csvg viewBox='0 0 240 240' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='f'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.88' numOctaves='4' stitchTiles='stitch'/%3E%3CfeColorMatrix type='matrix' values='0.35 0 0 0 0.22  0.30 0 0 0 0.17  0.22 0 0 0 0.11  0 0 0 0.16 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23f)'/%3E%3C/svg%3E");
        --pd-pulp: url("data:image/svg+xml,%3Csvg viewBox='0 0 320 320' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='p'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.032' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix type='matrix' values='0.45 0 0 0 0.30  0.38 0 0 0 0.24  0.26 0 0 0 0.15  0 0 0 0.085 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23p)'/%3E%3C/svg%3E");
        position: fixed;
        inset: 0;
        z-index: 65;
        background-color: rgba(24, 21, 18, 0.76) !important;
        backdrop-filter: blur(4px);
        -webkit-backdrop-filter: blur(4px);
        padding: 16px;
        align-items: center;
        justify-content: center;
      }
      #cbb-player-modal.hidden { display: none !important; }
      #cbb-player-modal.flex { display: flex !important; }

      #cbb-player-card {
        position: relative;
        overflow-x: hidden;
        width: 100%;
        max-width: 58rem;
        max-height: 91vh;
        overflow-y: auto;
        padding: 20px 26px 24px;
        background-color: var(--pd-paper) !important;
        background-image:
          var(--pd-fiber),
          var(--pd-pulp),
          repeating-linear-gradient(to bottom, rgba(78, 64, 46, 0.022) 0px, rgba(78, 64, 46, 0.022) 1px, transparent 1px, transparent 4px),
          linear-gradient(to right, rgba(128, 108, 80, 0.11) 0%, rgba(255, 252, 244, 0.18) 8%, rgba(255, 253, 248, 0.06) 50%, rgba(255, 252, 244, 0.16) 92%, rgba(128, 108, 80, 0.11) 100%) !important;
        background-size: 240px 240px, 320px 320px, 100% 4px, 100% 100%;
        color: var(--pd-ink) !important;
        border: 1px solid #c9bca2 !important;
        border-radius: 2px;
        box-shadow:
          -6px -5px 0 0 var(--pd-layer-1),
          -12px -10px 0 0 var(--pd-layer-2),
          0 28px 65px -10px rgba(10, 9, 8, 0.72) !important;
      }
      #cbb-player-card > *:not(#pd-mascot-bg) { position: relative; z-index: 1; }
      #cbb-player-card #pd-mascot-bg {
        position: absolute; inset: 0; overflow: hidden; pointer-events: none; user-select: none; z-index: 0;
      }
      #cbb-player-card #pd-mascot-bg img {
        position: absolute; right: -18px; top: 24px; width: 280px; height: 280px;
        object-fit: contain; opacity: 0.085; mix-blend-mode: multiply; filter: grayscale(15%);
      }

      #cbb-player-card .pd-headline { font-family: 'Playfair Display', Georgia, serif; color: var(--pd-ink) !important; }
      #cbb-player-card .pd-editorial { font-family: 'Newsreader', Georgia, serif; }
      #cbb-player-card .pd-mono { font-family: 'JetBrains Mono', ui-monospace, monospace; font-variant-numeric: tabular-nums; }
      #cbb-player-card .pd-ink { color: var(--pd-ink) !important; }
      #cbb-player-card .pd-sub { color: var(--pd-sub) !important; }
      #cbb-player-card .pd-muted { color: var(--pd-muted) !important; }
      #cbb-player-card .pd-sienna { color: #9a3412 !important; }
      #cbb-player-card .pd-green { color: #065f46 !important; }
      #cbb-player-card .pd-blue { color: #075985 !important; }
      #cbb-player-card .pd-red { color: #9f1239 !important; }

      #cbb-player-card .pd-rule-b { border-bottom: 1px solid var(--pd-rule) !important; }
      #cbb-player-card .pd-rule-t { border-top: 1px solid var(--pd-rule) !important; }
      #cbb-player-card .pd-rule-soft-t { border-top: 1px solid rgba(31, 27, 23, 0.22) !important; }
      @media (min-width: 768px) {
        #cbb-player-card .pd-md-rule-r { border-right: 1px solid var(--pd-rule) !important; }
      }

      #cbb-player-card .pd-logo-box {
        background-color: #faf6ec !important;
        border: 1px solid rgba(31, 27, 23, 0.30) !important;
      }
      #cbb-player-card .pd-stat-box {
        background-color: rgba(24, 21, 18, 0.035) !important;
        border: 1px solid rgba(31, 27, 23, 0.22) !important;
        border-radius: 2px;
      }
      #cbb-player-card .pd-pct-track {
        width: 100%; height: 5px; background: rgba(31, 27, 23, 0.14); border-radius: 1px; overflow: hidden;
      }
      #cbb-player-card .pd-pct-fill { height: 100%; border-radius: 1px; }

      #cbb-player-card .pd-stamp {
        display: inline-block; padding: 2px 7px; border-radius: 2px;
        font-family: 'JetBrains Mono', ui-monospace, monospace;
        font-size: 10.5px; font-weight: 700; text-transform: uppercase; line-height: 1.3;
      }
      #cbb-player-card .pd-stamp-sm { padding: 1px 4px; font-size: 9px; }
      #cbb-player-card .pd-stamp-all { background: #d1fae5 !important; color: #065f46 !important; border: 1px solid #059669 !important; }
      #cbb-player-card .pd-stamp-sienna { background: #ffedd5 !important; color: #9a3412 !important; border: 1px solid #c2410c !important; }
      #cbb-player-card .pd-stamp-blue { background: #e0f2fe !important; color: #075985 !important; border: 1px solid #0284c7 !important; }
      #cbb-player-card .pd-stamp-total { background: #fef3c7 !important; color: #92400e !important; border: 1px solid #d97706 !important; }
      #cbb-player-card .pd-stamp-wrong { background: #ffe4e6 !important; color: #9f1239 !important; border: 1px solid #e11d48 !important; }
      #cbb-player-card .pd-stamp-muted { background: #e8e0ce !important; color: #4a443b !important; border: 1px solid #9c917d !important; }

      #cbb-player-card .pd-tab {
        padding: 3px 8px; border-radius: 2px; cursor: pointer;
        font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: 10.5px; font-weight: 700;
        border: 1px solid rgba(31, 27, 23, 0.30); background: rgba(24, 21, 18, 0.04); color: #4a443b !important;
      }
      #cbb-player-card .pd-tab:hover { background: rgba(24, 21, 18, 0.10); color: #181512 !important; }
      #cbb-player-card .pd-tab-active { background: #181512 !important; color: #f3ede0 !important; border-color: #181512 !important; }

      #cbb-player-card .pd-btn-secondary {
        background-color: var(--pd-layer-1) !important; color: var(--pd-ink) !important;
        border: 1px solid rgba(31, 27, 23, 0.55) !important; border-radius: 2px; text-decoration: none;
      }
      #cbb-player-card .pd-btn-secondary:hover { background-color: var(--pd-layer-2) !important; }
      #cbb-player-card .pd-btn-primary {
        background-color: #9a3412 !important; color: #f8f4eb !important;
        border: 1px solid #7c2d12 !important; border-radius: 2px; text-decoration: none;
      }
      #cbb-player-card .pd-btn-primary:hover { background-color: #7c2d12 !important; }
    `;
    document.head.appendChild(style);
  }

  function ensureModalDOM() {
    let modal = document.getElementById('cbb-player-modal');
    if (modal) return modal;

    modal = document.createElement('div');
    modal.id = 'cbb-player-modal';
    modal.className = 'hidden';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.innerHTML = `
      <div id="cbb-player-card" class="space-y-4">
        <div id="pd-mascot-bg" aria-hidden="true"></div>

        <div class="pd-rule-b pb-1.5 flex items-center justify-between text-[10px] pd-mono uppercase tracking-[0.14em] pd-muted">
          <span class="font-bold pd-sienna">● The Consensus • Player Scouting Dossier</span>
          <span id="pd-meta-right">2026-27 Division I Player File</span>
        </div>

        <div class="flex items-start justify-between gap-4 pd-rule-b pb-4">
          <div class="flex items-center gap-3.5 min-w-0">
            <div id="pd-logo-wrap" class="hidden w-14 h-14 p-1.5 pd-logo-box shrink-0 flex items-center justify-center">
              <img id="pd-logo-img" src="" alt="" class="w-full h-full object-contain" />
            </div>
            <div class="min-w-0">
              <div id="pd-badges" class="flex flex-wrap items-center gap-1.5"></div>
              <h2 id="pd-name" class="pd-headline font-black text-2xl sm:text-3xl mt-1 leading-tight">Player Name</h2>
              <p id="pd-sub" class="text-xs pd-sub pd-mono mt-0.5">Team • Role • Class • Height</p>
            </div>
          </div>
          <button type="button" id="pd-close-btn" class="pd-btn-secondary px-3 py-1.5 text-xs pd-mono font-bold shrink-0 cursor-pointer">
            ✕ Close
          </button>
        </div>

        <div id="pd-content" class="space-y-4"></div>
      </div>
    `;

    modal.addEventListener('click', (e) => { if (e.target === modal) closePlayerDossier(); });
    document.body.appendChild(modal);
    document.getElementById('pd-close-btn')?.addEventListener('click', closePlayerDossier);
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePlayerDossier(); });
    return modal;
  }

  // -------------------------------------------------------------------------
  // 3. SCOUTING SUMMARY & SEASON RANKING CHART
  // -------------------------------------------------------------------------
  function buildScoutingSummary(p, posPool) {
    if (!p.qualified) {
      return `${p.name} has logged ${p.g} games (${Number(p.min_pct || 0).toFixed(1)}% of team minutes) — below the national qualification threshold for full positional percentiles.`;
    }
    const pos = p.pos_group;
    const s = p.strengths || [];
    const w = p.weaknesses || [];
    const bpmRk = p.pos_rk?.bpm ? `#${p.pos_rk.bpm} of ${posPool || '?'} ${pos}s in BPM` : `${pos} rotation contributor`;

    if (s.length && w.length) {
      return `${p.name} grades as a ${bpmRk}, separating from peers via ${s[0].label} (${ordinal(s[0].pos_pct)} pct)${s[1] ? ` and ${s[1].label} (${ordinal(s[1].pos_pct)} pct)` : ''}, while ${w[0].label} (${ordinal(w[0].pos_pct)} pct) stands out as the main vulnerability.`;
    }
    if (s.length) {
      return `${p.name} profiles as a well-rounded ${pos.toLowerCase()} (${bpmRk}), led by elite marks in ${s.slice(0, 2).map((x) => `${x.label} (${ordinal(x.pos_pct)} pct)`).join(' and ')} with no glaring statistical weaknesses for the position.`;
    }
    if (w.length) {
      return `${p.name} (${bpmRk}) faces primary positional hurdles in ${w.slice(0, 2).map((x) => `${x.label} (${ordinal(x.pos_pct)} pct)`).join(' and ')}.`;
    }
    return `${p.name} posts balanced, near-median marks across core ${pos.toLowerCase()} benchmarks (${bpmRk}).`;
  }

  async function renderHistoryChart(p, metric) {
    STATE.activeMetric = metric;

    document.querySelectorAll('#pd-metric-tabs button').forEach((btn) => {
      const on = btn.dataset.metric === metric;
      btn.className = on ? 'pd-tab pd-tab-active' : 'pd-tab';
    });

    const summaryEl = document.getElementById('pd-chart-summary');
    const canvas = document.getElementById('pd-rank-chart');
    if (!canvas || typeof window.Chart === 'undefined') return;

    const hist = await fetchPlayerHistory(p);
    const allDates = hist?.dates || [];
    const rec = hist?.players?.[String(p.pid)];
    const dIndices = rec?.d || [];
    const rawRanks = rec?.r?.[metric] || [];

    const labels = [];
    const points = [];
    for (let i = 0; i < dIndices.length; i++) {
      const rk = rawRanks[i];
      if (rk != null) {
        labels.push(allDates[dIndices[i]] || `Day ${i + 1}`);
        points.push(rk);
      }
    }

    const curRk = p.nat_rk?.[metric] ?? (points.length ? points[points.length - 1] : null);
    const natPool = STATE.playersPayload?.meta?.nat_pools?.[metric] || STATE.playersPayload?.meta?.qualified_players || 3500;
    const sum = p.rk_summary?.[metric];
    const hi = sum?.hi ?? (points.length ? Math.min(...points) : curRk);
    const lo = sum?.lo ?? (points.length ? Math.max(...points) : curRk);
    const d7 = sum?.d7;
    const d7Html = d7 == null
      ? ''
      : (d7 > 0
        ? `<span class="pd-stamp pd-stamp-sm pd-stamp-all">▲ +${d7} (7d)</span>`
        : (d7 < 0
          ? `<span class="pd-stamp pd-stamp-sm pd-stamp-wrong">▼ ${d7} (7d)</span>`
          : `<span class="pd-stamp pd-stamp-sm pd-stamp-muted">— Flat (7d)</span>`));

    if (summaryEl) {
      summaryEl.innerHTML = curRk != null
        ? `
          <div class="flex flex-wrap items-center gap-2 text-[11px] pd-mono">
            <span>Current: <strong class="pd-sienna">#${curRk}</strong> <span class="pd-muted">/ ${natPool.toLocaleString()}</span></span>
            <span>•</span>
            <span>Season High: <strong class="pd-green">#${hi}</strong></span>
            <span>•</span>
            <span>Season Low: <strong class="pd-ink">#${lo}</strong></span>
            ${d7Html}
          </div>
          <div class="text-[10px] pd-mono pd-muted">
            ${points.length <= 1 ? 'Day 1 baseline recorded — daily curve builds automatically each morning.' : `${points.length} daily snapshots tracked this season`}
          </div>
        `
        : `<span class="text-[11px] pd-mono pd-muted">Unranked in ${esc(METRIC_META[metric]?.label || metric)} (below volume or minutes gate).</span>`;
    }

    if (STATE.chartInstance) {
      STATE.chartInstance.destroy();
      STATE.chartInstance = null;
    }

    if (!points.length && curRk != null) {
      labels.push(STATE.playersPayload?.meta?.build_date || 'Today');
      points.push(curRk);
    }

    const minR = points.length ? Math.max(1, Math.min(...points) - Math.max(10, Math.round(Math.min(...points) * 0.15))) : 1;
    const maxR = points.length ? Math.min(natPool, Math.max(...points) + Math.max(25, Math.round(Math.max(...points) * 0.20))) : natPool;

    STATE.chartInstance = new window.Chart(canvas.getContext('2d'), {
      type: 'line',
      data: {
        labels: labels.map((d) => d.length === 10 ? d.slice(5) : d),
        datasets: [{
          label: `${METRIC_META[metric]?.label || metric} National Rank`,
          data: points,
          borderColor: '#9a3412',
          backgroundColor: 'rgba(154, 52, 18, 0.12)',
          pointBackgroundColor: '#9a3412',
          pointBorderColor: '#faf6ec',
          pointBorderWidth: 1.5,
          pointRadius: points.length <= 3 ? 5 : 3,
          pointHoverRadius: 6,
          borderWidth: 2.2,
          tension: 0.22,
          fill: false
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#181512',
            titleColor: '#f3ede0',
            bodyColor: '#e8e0ce',
            borderColor: '#9a3412',
            borderWidth: 1,
            callbacks: {
              label: (ctx) => `National Rank: #${ctx.parsed.y} of ${natPool.toLocaleString()}`
            }
          }
        },
        scales: {
          x: {
            grid: { color: 'rgba(31, 27, 23, 0.10)' },
            ticks: { color: '#4a443b', font: { family: 'JetBrains Mono', size: 10 }, maxTicksLimit: 10 }
          },
          y: {
            reverse: true, // #1 at the top!
            suggestedMin: minR,
            suggestedMax: maxR,
            title: { display: true, text: 'National Rank (#1 Top)', color: '#4a443b', font: { family: 'JetBrains Mono', size: 10 } },
            grid: { color: 'rgba(31, 27, 23, 0.13)' },
            ticks: {
              color: '#4a443b',
              font: { family: 'JetBrains Mono', size: 10 },
              callback: (v) => `#${Math.round(v)}`
            }
          }
        }
      }
    });
  }

  // -------------------------------------------------------------------------
  // 4. OPEN & RENDER PLAYER DOSSIER
  // -------------------------------------------------------------------------
  async function openPlayerDossier(playerInput) {
    ensureFonts();
    ensureStyles();
    const modal = ensureModalDOM();

    if (window.closeTeamModal) window.closeTeamModal();
    if (window.closeGameDossier) window.closeGameDossier();

    const ok = await ensurePlayersLoaded();
    if (!ok) return;

    let p = null;
    if (playerInput && typeof playerInput === 'object') {
      p = STATE.playerBySlug.get(playerInput.slug) || STATE.playerByPid.get(String(playerInput.pid)) || normalizePlayer(playerInput, playerInput.team, STATE.playersPayload?.meta);
    } else if (playerInput) {
      const key = String(playerInput);
      p = STATE.playerBySlug.get(key) || STATE.playerByPid.get(key) || null;
    }
    if (!p) return;

    STATE.activePlayer = p;
    const tObj = STATE.teamMap.get(String(p.team || '').toLowerCase());
    const meta = STATE.playersPayload?.meta || {};
    const posPool = meta.pos_pools?.[p.pos_group] || 0;
    const natPool = meta.qualified_players || 3500;

    // ESPN Player Headshot (falls back cleanly to Team Logo)
    const logoWrap = document.getElementById('pd-logo-wrap');
    const logoImg = document.getElementById('pd-logo-img');
    const activeLogo = (window.CbbMarks ? window.CbbMarks.getLogo(tObj) : tObj?.logo) || '';
    const headshotUrl = p.espn_id
      ? `https://a.espncdn.com/i/headshots/mens-college-basketball/players/full/${encodeURIComponent(p.espn_id)}.png`
      : '';

    if (logoWrap && logoImg) {
      if (headshotUrl) {
        logoWrap.className = 'w-16 h-16 pd-logo-box shrink-0 flex items-center justify-center overflow-hidden';
        logoImg.className = 'w-full h-full object-cover object-top';
        logoImg.onerror = () => {
          logoImg.onerror = null;
          if (activeLogo) {
            logoWrap.className = 'w-14 h-14 p-1.5 pd-logo-box shrink-0 flex items-center justify-center';
            logoImg.className = 'w-full h-full object-contain';
            logoImg.src = activeLogo;
          } else {
            logoWrap.classList.add('hidden');
          }
        };
        logoImg.src = headshotUrl;
        logoImg.alt = p.name;
        logoWrap.classList.remove('hidden');
      } else if (activeLogo) {
        logoWrap.className = 'w-14 h-14 p-1.5 pd-logo-box shrink-0 flex items-center justify-center';
        logoImg.className = 'w-full h-full object-contain';
        logoImg.src = activeLogo;
        logoImg.alt = p.team;
        logoWrap.classList.remove('hidden');
      } else {
        logoWrap.classList.add('hidden');
      }
    }

    const mascotBg = document.getElementById('pd-mascot-bg');
    if (mascotBg) {
      const wm = window.CbbMarks ? window.CbbMarks.getMascotWatermark(tObj) : '';
      mascotBg.innerHTML = wm ? `<img src="${esc(wm)}" alt="" loading="lazy" onerror="this.remove()" />` : '';
    }

    document.getElementById('pd-meta-right').textContent = `2026-27 • ${p.pos_group} Cohort (${posPool.toLocaleString()} Qualified)`;
    document.getElementById('pd-name').textContent = `${p.name}${p.num ? ` #${p.num}` : ''}`;
    document.getElementById('pd-sub').innerHTML = `
      <span onclick="window.CbbPlayerDossier.close(); if(window.openTeamModalByName) window.openTeamModalByName('${escJs(p.team)}');"
            class="underline decoration-dotted cursor-pointer font-bold pd-ink hover:text-[#9a3412]">${esc(p.team)}</span>
      ${tObj ? ` (${esc(tObj.conf_short)})` : ''} • ${esc(p.role)} • ${esc(p.cls || '—')} • ${esc(p.ht || '—')}${p.hometown ? ` • ${esc(p.hometown)}` : ''}
    `;

    const bpmRk = p.nat_rk?.bpm;
    const bprRk = p.em_rk || p.nat_rk?.em_bpr;
    document.getElementById('pd-badges').innerHTML = `
      <span class="pd-stamp pd-stamp-sienna">${esc(p.pos_group)} • ${esc(p.pos)}</span>
      ${bpmRk ? `<span class="pd-stamp pd-stamp-all">BPM Nat'l #${bpmRk}</span>` : ''}
      ${p.em_bpr != null ? `<span class="pd-stamp pd-stamp-blue">EM BPR ${p.em_bpr >= 0 ? '+' : ''}${p.em_bpr.toFixed(2)}${bprRk ? ` (#${bprRk})` : ''}</span>` : ''}
      ${p.gmsc != null ? `<span class="pd-stamp pd-stamp-total">Avg GmSc ${p.gmsc.toFixed(1)}</span>` : ''}
      ${!p.qualified ? `<span class="pd-stamp pd-stamp-muted">Low Sample (${p.g}G • ${Number(p.min_pct || 0).toFixed(0)}% Min)</span>` : ''}
    `;

    const rkTag = (m) => p.nat_rk?.[m] ? `<div class="text-[10px] pd-muted">Nat'l #${p.nat_rk[m]}</div>` : `<div class="text-[10px] pd-muted">—</div>`;

    const renderTraitRow = (item, isStr) => `
      <div class="py-2 space-y-1">
        <div class="flex items-center justify-between gap-2">
          <span class="text-xs font-bold pd-ink">${esc(item.label)}</span>
          <span class="pd-stamp pd-stamp-sm ${isStr ? 'pd-stamp-all' : 'pd-stamp-wrong'}">${ordinal(item.pos_pct)} pct (${esc(p.pos_group)})</span>
        </div>
        <div class="flex items-baseline justify-between gap-2 pd-mono text-xs">
          <span class="font-extrabold ${isStr ? 'pd-green' : 'pd-red'}">${fmtVal(item.metric, item.val)}</span>
          <span class="text-[10.5px] pd-sub">
            ${item.pos_rk ? `${esc(p.pos_group)} #${item.pos_rk}` : ''}${item.nat_rk ? ` • Nat'l #${item.nat_rk}` : ''}
          </span>
        </div>
        <div class="pd-pct-track">
          <div class="pd-pct-fill" style="width:${Math.max(4, Math.min(100, item.pos_pct))}%; background:${isStr ? '#065f46' : '#9f1239'};"></div>
        </div>
        ${item.note ? `<div class="text-[11.5px] pd-editorial italic pd-sub leading-snug">${esc(item.note)}</div>` : ''}
      </div>
    `;

    const gridMetrics = POSITION_GRID_METRICS[p.pos_group] || POSITION_GRID_METRICS.Wing;
    const summaryText = buildScoutingSummary(p, posPool);

    document.getElementById('pd-content').innerHTML = `
      <!-- BOX SCORE & ADVANCED PROFILES (MATCHING TEAM DOSSIER 2-COL STRUCTURE) -->
      <div class="grid grid-cols-1 md:grid-cols-2 pd-rule-b pb-4">
        <div class="md:pr-5 pd-md-rule-r pb-3.5 md:pb-0 space-y-2">
          <div class="text-[10px] pd-mono font-extrabold uppercase tracking-[0.14em] pd-sienna">Per-Game Production &amp; Splits</div>
          <div class="grid grid-cols-4 gap-2 pd-mono">
            <div><div class="text-[10px] pd-muted uppercase">PPG</div><div class="text-lg font-extrabold pd-ink">${Number(p.pts || 0).toFixed(1)}</div>${rkTag('pts')}</div>
            <div><div class="text-[10px] pd-muted uppercase">RPG</div><div class="text-lg font-extrabold pd-ink">${Number(p.treb || 0).toFixed(1)}</div>${rkTag('treb')}</div>
            <div><div class="text-[10px] pd-muted uppercase">APG</div><div class="text-lg font-extrabold pd-ink">${Number(p.ast || 0).toFixed(1)}</div>${rkTag('ast')}</div>
            <div><div class="text-[10px] pd-muted uppercase">MPG</div><div class="text-lg font-extrabold pd-ink">${Number(p.mpg || 0).toFixed(1)}</div><div class="text-[10px] pd-muted">${Number(p.min_pct || 0).toFixed(0)}% Min</div></div>
          </div>
          <div class="text-[11px] pd-sub pd-mono pt-2 pd-rule-soft-t">
            FG <strong class="pd-ink">${p.fg_pct != null ? p.fg_pct.toFixed(1) + '%' : '—'}</strong>
            • 2P <strong class="pd-ink">${p.two_p_pct != null ? p.two_p_pct.toFixed(1) + '%' : '—'}</strong>
            • 3P <strong class="pd-ink">${p.three_p_pct != null ? p.three_p_pct.toFixed(1) + '%' : '—'}</strong>
            • FT <strong class="pd-ink">${p.ft_pct != null ? p.ft_pct.toFixed(1) + '%' : '—'}</strong>
          </div>
        </div>

        <div class="md:pl-5 pt-3.5 md:pt-0 pd-rule-soft-t md:border-t-0 space-y-2">
          <div class="text-[10px] pd-mono font-extrabold uppercase tracking-[0.14em] pd-blue">Efficiency &amp; Impact Profile</div>
          <div class="grid grid-cols-4 gap-2 pd-mono">
            <div><div class="text-[10px] pd-muted uppercase">ORtg</div><div class="text-lg font-extrabold pd-green">${p.o_rtg != null ? p.o_rtg.toFixed(1) : '—'}</div>${rkTag('o_rtg')}</div>
            <div><div class="text-[10px] pd-muted uppercase">USG%</div><div class="text-lg font-extrabold pd-ink">${p.usage != null ? p.usage.toFixed(1) + '%' : '—'}</div>${rkTag('usage')}</div>
            <div><div class="text-[10px] pd-muted uppercase">BPM</div><div class="text-lg font-extrabold ${Number(p.bpm) >= 0 ? 'pd-green' : 'pd-red'}">${p.bpm != null ? (p.bpm >= 0 ? '+' : '') + p.bpm.toFixed(1) : '—'}</div>${rkTag('bpm')}</div>
            <div><div class="text-[10px] pd-muted uppercase">PORPAG</div><div class="text-lg font-extrabold pd-blue">${p.porpag != null ? (p.porpag >= 0 ? '+' : '') + p.porpag.toFixed(1) : '—'}</div>${rkTag('porpag')}</div>
          </div>
          <div class="text-[11px] pd-sub pd-mono pt-2 pd-rule-soft-t">
            GmSc <strong class="pd-ink">${p.gmsc != null ? p.gmsc.toFixed(1) : '—'}</strong>
            • eFG <strong class="pd-ink">${p.e_fg != null ? p.e_fg.toFixed(1) + '%' : '—'}</strong>
            • EM BPR <strong class="${Number(p.em_bpr) >= 0 ? 'pd-green' : 'pd-red'}">${p.em_bpr != null ? (p.em_bpr >= 0 ? '+' : '') + p.em_bpr.toFixed(2) : '—'}</strong>
            ${p.em_obpr != null ? `(O ${p.em_obpr >= 0 ? '+' : ''}${p.em_obpr.toFixed(1)} / D ${p.em_dbpr >= 0 ? '+' : ''}${p.em_dbpr.toFixed(1)})` : ''}
          </div>
        </div>
      </div>

      <!-- POSITION-SPECIFIC SCOUTING REPORT -->
      <section class="space-y-3.5 pd-rule-b pb-4">
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <span class="text-[10px] pd-mono font-bold uppercase tracking-[0.14em] pd-sienna">Position-Adjusted Evaluation (${esc(p.pos_group)} Benchmarks)</span>
            <h3 class="pd-headline font-black text-xl sm:text-2xl leading-tight">Scouting Profile: ${esc(p.pos_group)}</h3>
          </div>
          <span class="text-[10.5px] pd-mono pd-muted">Graded vs. ${posPool.toLocaleString()} Qualified D1 ${esc(p.pos_group)}s</span>
        </div>

        <p class="pd-editorial italic text-sm sm:text-[15px] pd-sub leading-snug">${esc(summaryText)}</p>

        <!-- CORE POSITION BENCHMARKS GRID -->
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
          ${gridMetrics.map((m) => {
            const val = p[m];
            const pct = p.pos_pct?.[m];
            const prk = p.pos_rk?.[m];
            const nrk = p.nat_rk?.[m];
            const tone = pct == null ? 'muted' : (pct >= 80 ? 'str' : (pct <= 25 ? 'wk' : 'mid'));
            const stampCls = tone === 'str' ? 'pd-stamp-all' : (tone === 'wk' ? 'pd-stamp-wrong' : 'pd-stamp-muted');
            const stampLbl = tone === 'str' ? 'STRENGTH' : (tone === 'wk' ? 'WEAKNESS' : (pct != null ? ordinal(pct) : 'N/A'));
            const valCls = tone === 'str' ? 'pd-green' : (tone === 'wk' ? 'pd-red' : 'pd-ink');
            return `
              <div class="pd-stat-box p-2.5 flex flex-col justify-between space-y-1">
                <div class="flex items-center justify-between gap-1">
                  <span class="text-[10px] pd-mono font-bold uppercase pd-sub truncate">${esc(METRIC_META[m]?.label || m)}</span>
                  <span class="pd-stamp pd-stamp-sm ${stampCls}">${stampLbl}</span>
                </div>
                <div class="flex items-baseline justify-between gap-2 pd-mono">
                  <span class="text-base font-extrabold ${valCls}">${fmtVal(m, val)}</span>
                  <span class="text-[10.5px] font-bold pd-ink">${prk ? `#${prk} ${esc(p.pos_group[0])}` : '—'}${nrk ? ` • #${nrk}` : ''}</span>
                </div>
              </div>
            `;
          }).join('')}
        </div>

        <!-- STRENGTHS VS WEAKNESSES (2-COLUMN EDITORIAL SPLIT) -->
        <div class="grid grid-cols-1 md:grid-cols-2 pd-rule-t pt-1">
          <div class="md:pr-4 pd-md-rule-r pt-2 pb-3 md:pb-0">
            <div class="text-[10px] pd-mono font-extrabold uppercase tracking-[0.14em] pd-green pb-1 pd-rule-b">
              ▲ Position Strengths (≥ 80th Pct)
            </div>
            <div class="divide-y divide-[#1f1b17]/15">
              ${(p.strengths && p.strengths.length)
                ? p.strengths.map((x) => renderTraitRow(x, true)).join('')
                : `<div class="py-3 text-xs pd-editorial italic pd-muted">${p.qualified ? `No metrics currently at or above the 80th percentile among ${esc(p.pos_group)}s.` : 'Requires qualification threshold.'}</div>`}
            </div>
          </div>

          <div class="md:pl-4 pt-2 pd-rule-soft-t md:border-t-0">
            <div class="text-[10px] pd-mono font-extrabold uppercase tracking-[0.14em] pd-red pb-1 pd-rule-b">
              ▼ Position Weaknesses (≤ 25th Pct)
            </div>
            <div class="divide-y divide-[#1f1b17]/15">
              ${(p.weaknesses && p.weaknesses.length)
                ? p.weaknesses.map((x) => renderTraitRow(x, false)).join('')
                : `<div class="py-3 text-xs pd-editorial italic pd-muted">${p.qualified ? `No red-flag metrics at or below the 25th percentile for a ${esc(p.pos_group)}.` : 'Requires qualification threshold.'}</div>`}
            </div>
          </div>
        </div>
      </section>

      <!-- SEASON-LONG NATIONAL RANKINGS TRAJECTORY -->
      <section class="space-y-2.5 pd-rule-b pb-4">
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <span class="text-[10px] pd-mono font-bold uppercase tracking-[0.14em] pd-sienna">Season-Long National Rankings</span>
            <h3 class="pd-headline font-black text-xl leading-tight">National Rank Trajectory</h3>
          </div>
          <span class="text-[10px] pd-mono pd-muted">Out of ${natPool.toLocaleString()} Qualified D1 Players</span>
        </div>

        <div id="pd-metric-tabs" class="flex flex-wrap gap-1.5">
          ${HISTORY_TABS.map((m) => `
            <button type="button" data-metric="${m}" onclick="window.CbbPlayerDossier.setMetric('${m}')" class="pd-tab">
              ${esc(METRIC_META[m]?.label || m)}${p.nat_rk?.[m] ? ` #${p.nat_rk[m]}` : ''}
            </button>
          `).join('')}
        </div>

        <div id="pd-chart-summary" class="flex flex-wrap items-center justify-between gap-2 pt-0.5"></div>

        <div class="pd-stat-box p-3" style="height:220px;">
          <canvas id="pd-rank-chart"></canvas>
        </div>
      </section>

      <!-- FOOTER -->
      <div class="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <span class="text-[10.5px] pd-mono pd-muted">Source: Bart Torvik D-I Player Feed • Press Esc to close</span>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" onclick="window.CbbPlayerDossier.close(); if(window.openTeamModalByName) window.openTeamModalByName('${escJs(p.team)}');" class="pd-btn-secondary px-3 py-1.5 text-xs pd-mono font-bold cursor-pointer">
            Team Dossier →
          </button>
          <a href="teams.html?team=${encodeURIComponent(p.team)}&tab=compare" class="pd-btn-primary px-3.5 py-1.5 text-xs pd-mono font-bold">
            Compare ${esc(p.team)} →
          </a>
        </div>
      </div>
    `;

    modal.classList.remove('hidden');
    modal.classList.add('flex');

    const defaultMetric = p.nat_rk?.bpm ? 'bpm' : (p.nat_rk?.em_bpr ? 'em_bpr' : 'pts');
    renderHistoryChart(p, defaultMetric);
  }

  function closePlayerDossier() {
    const modal = document.getElementById('cbb-player-modal');
    if (modal) {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
    }
    if (STATE.chartInstance) {
      STATE.chartInstance.destroy();
      STATE.chartInstance = null;
    }
  }

  window.CbbPlayerDossier = {
    init: indexPlayers,
    normalizePlayer,
    open: openPlayerDossier,
    close: closePlayerDossier,
    setMetric: (m) => { if (STATE.activePlayer) renderHistoryChart(STATE.activePlayer, m); }
  };
  window.openPlayerDossier = openPlayerDossier;
})();