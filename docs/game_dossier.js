// docs/game_dossier.js — Shared Newsprint Game Dossier, "Paper Poppers" & Box Score for The Consensus CBB
(() => {
  'use strict';

  const STATE = {
    raw: null,
    teamMap: new Map(),
    statDist: new Map(),
    statRanks: new Map(),
    loadingDataPromise: null,
    scoreboardCache: new Map(), // 'YYYY-MM-DD' -> Map(pairKey -> { eventId, ts, timeLabel, statusDetail, isLive, isFinal })
    summaryCache: new Map(),    // eventId -> summary JSON
    activeContext: null,        // current modal payload for Basic/Advanced & Team tab toggles
    statMode: 'basic',          // 'basic' | 'advanced' (defaults to basic)
    activeBoxSide: 0            // 0 = team1 (away), 1 = team2 (home)
  };

  const MODEL_NAMES = ['Live Morey Z', 'Consensus Morey Z', 'Live Log5', 'Consensus Log5', 'Adj. Eff.', 'Base'];
  const MODEL_COLORS = {
    'Live Morey Z': '#9a3412',
    'Consensus Morey Z': '#1e4e68',
    'Live Log5': '#6b2d5c',
    'Consensus Log5': '#1b5e58',
    'Adj. Eff.': '#3f6212',
    'Base': '#a16207'
  };

  // Season-backed Four-Factor / box metrics + ESPN single-game scoring splits (PTS & ORtg intentionally excluded)
  const POPPER_SPECS = [
    { key: 'efg_pct',           family: 'shooting',    label: 'Shooting (eFG%)',               dir: 'desc', unit: '%', weight: 1.35, gameKey: 'efgPct',          gameSpread: 2.2 },
    { key: 'opp_efg_pct',       family: 'defense',     label: 'Shot Defense (Opp eFG%)',       dir: 'asc',  unit: '%', weight: 1.30, gameKey: 'oppEfgPct',       gameSpread: 2.2 },
    { key: 'tov_pct',           family: 'turnovers',   label: 'Ball Security (TOV%)',          dir: 'asc',  unit: '%', weight: 1.25, gameKey: 'tovPct',          gameSpread: 2.5 },
    { key: 'opp_tov_pct',       family: 'turnovers',   label: 'Forced TOV%',                   dir: 'desc', unit: '%', weight: 1.15, gameKey: 'oppTovPct',       gameSpread: 2.5 },
    { key: 'orb_pct',           family: 'rebounding',  label: 'Off. Rebounding %',             dir: 'desc', unit: '%', weight: 1.15, gameKey: 'orbPct',          gameSpread: 2.1 },
    { key: 'opp_orb_pct',       family: 'rebounding',  label: 'Def. Glass (Opp ORB%)',         dir: 'asc',  unit: '%', weight: 1.15, gameKey: 'oppOrbPct',       gameSpread: 2.1 },
    { key: 'second_c_pct',      family: 'rebounding',  label: '2nd-Chance Conv. (2C%)',        dir: 'desc', unit: '%', weight: 1.05, gameKey: 'secondCPct',      gameSpread: 2.1, minAttKey: 'misses', minAtt: 10 },
    { key: 'poss_edge',         family: 'possessions', label: 'Extra Possessions (ORB − TOV)', dir: 'desc', unit: '',  weight: 1.15, gameKey: 'possEdge',        gameSpread: 2.2, allowNegative: true },
    { key: 'three_pct',         family: 'shooting',    label: '3-Point Shooting',              dir: 'desc', unit: '%', weight: 1.15, gameKey: 'threePct',        gameSpread: 2.7, minAttKey: 'tpa', minAtt: 8 },
    { key: 'two_pct',           family: 'shooting',    label: '2-Point Efficiency',            dir: 'desc', unit: '%', weight: 1.10, gameKey: 'twoPct',          gameSpread: 2.3, minAttKey: 'twoPa', minAtt: 10 },
    { key: 'three_pts',         family: 'shooting',    label: '3-Point Scoring (3PM × 3)',     dir: 'desc', unit: '',  weight: 1.05, gameKey: 'threePts',        gameOnly: true, d1Mean: 23.0, d1Std: 8.5, minDiff: 9 },
    { key: 'ftr',               family: 'freethrows',  label: 'Free Throw Rate (FTr)',         dir: 'desc', unit: '%', weight: 1.00, gameKey: 'ftr',             gameSpread: 2.2 },
    { key: 'opp_ftr',           family: 'freethrows',  label: 'Foul Discipline (Opp FTr)',     dir: 'asc',  unit: '%', weight: 0.95, gameKey: 'oppFtr',          gameSpread: 2.2 },
    { key: 'ft_pct',            family: 'freethrows',  label: 'Free Throw %',                  dir: 'desc', unit: '%', weight: 0.85, gameKey: 'ftPct',           gameSpread: 2.5, minAttKey: 'fta', minAtt: 8 },
    { key: 'ftm_pts',           family: 'freethrows',  label: 'Free-Throw Margin (FTM)',       dir: 'desc', unit: '',  weight: 1.00, gameKey: 'ftm',             gameOnly: true, d1Mean: 14.3, d1Std: 6.2, minDiff: 6 },
    { key: 'ast_tov',           family: 'playmaking',  label: 'Assist-to-Turnover (AST/TOV)',  dir: 'desc', unit: '',  weight: 1.00, gameKey: 'astTov',          gameSpread: 2.4, decimals: 2 },
    { key: 'ast',               family: 'playmaking',  label: 'Ball Movement (AST)',           dir: 'desc', unit: '',  weight: 0.85, gameKey: 'ast',             gameSpread: 1.9 },
    { key: 'stocks',            family: 'disruption',  label: 'Disruption (STL + BLK)',        dir: 'desc', unit: '',  weight: 0.90, gameKey: 'stocks',          gameSpread: 2.0 },
    { key: 'paint_pts',         family: 'interior',    label: 'Points in the Paint',           dir: 'desc', unit: '',  weight: 1.05, gameKey: 'paintPts',        gameOnly: true, d1Mean: 32.0, d1Std: 9.5, minDiff: 10 },
    { key: 'tov_pts',           family: 'turnovers',   label: 'Points off Turnovers',          dir: 'desc', unit: '',  weight: 1.00, gameKey: 'tovPts',          gameOnly: true, d1Mean: 13.0, d1Std: 6.0, minDiff: 7 },
    { key: 'second_chance_pts', family: 'rebounding',  label: 'Second-Chance Points',          dir: 'desc', unit: '',  weight: 1.00, gameKey: 'secondChancePts', gameOnly: true, d1Mean: 10.5, d1Std: 5.2, minDiff: 6 },
    { key: 'fast_break_pts',    family: 'transition',  label: 'Fast-Break Points',             dir: 'desc', unit: '',  weight: 0.90, gameKey: 'fastBreakPts',    gameOnly: true, d1Mean: 10.0, d1Std: 5.8, minDiff: 7 },
    { key: 'bench_pts',         family: 'depth',       label: 'Bench Points',                  dir: 'desc', unit: '',  weight: 0.90, gameKey: 'benchPts',        gameOnly: true, d1Mean: 20.5, d1Std: 9.5, minDiff: 10 },
  ];

  const esc = (s) => String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const escJs = (s) => String(s ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'");

  const num = (v, fb = 0) => (typeof v === 'number' && !isNaN(v) ? v : fb);

  function normKey(name) {
    return String(name || '')
      .toLowerCase()
      .replace(/\bst\.\b/g, 'state')
      .replace(/\bsaint\b/g, 'st')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function ordinal(n) {
    const v = Math.round(n);
    const mod100 = v % 100;
    if (mod100 >= 11 && mod100 <= 13) return `${v}th`;
    const last = v % 10;
    if (last === 1) return `${v}st`;
    if (last === 2) return `${v}nd`;
    if (last === 3) return `${v}rd`;
    return `${v}th`;
  }

  function shiftIsoDate(isoStr, deltaDays) {
    const m = String(isoStr || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return isoStr;
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays));
    return d.toISOString().slice(0, 10);
  }

  function formatPrettyDate(isoStr) {
    const m = String(isoStr || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return isoStr || '';
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  }

  // -------------------------------------------------------------------------
  // 1. INJECT SCOPED NEWSPRINT STYLES & MODAL SHELL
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
    if (document.getElementById('cbb-game-dossier-styles')) return;
    const style = document.createElement('style');
    style.id = 'cbb-game-dossier-styles';
    style.textContent = `
      #cbb-game-modal {
        --gd-paper: #f3ede0;
        --gd-layer-1: #eae1ce;
        --gd-layer-2: #e0d5be;
        --gd-ink: #181512;
        --gd-sub: #4a443b;
        --gd-muted: #6f675b;
        --gd-rule: #1f1b17;
        --gd-sienna: #9a3412;
        --gd-green: #065f46;
        --gd-red: #9f1239;
        --gd-blue: #1e4e68;
        --gd-fiber: url("data:image/svg+xml,%3Csvg viewBox='0 0 240 240' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='f'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.88' numOctaves='4' stitchTiles='stitch'/%3E%3CfeColorMatrix type='matrix' values='0.35 0 0 0 0.22  0.30 0 0 0 0.17  0.22 0 0 0 0.11  0 0 0 0.16 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23f)'/%3E%3C/svg%3E");
        --gd-pulp: url("data:image/svg+xml,%3Csvg viewBox='0 0 320 320' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='p'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.032' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix type='matrix' values='0.45 0 0 0 0.30  0.38 0 0 0 0.24  0.26 0 0 0 0.15  0 0 0 0.085 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23p)'/%3E%3C/svg%3E");
        position: fixed;
        inset: 0;
        z-index: 62;
        background-color: rgba(24, 21, 18, 0.78) !important;
        backdrop-filter: blur(4px);
        -webkit-backdrop-filter: blur(4px);
        padding: 14px;
        align-items: center;
        justify-content: center;
      }
      #cbb-game-modal.hidden { display: none !important; }
      #cbb-game-modal.flex { display: flex !important; }

      #cbb-game-card {
        width: 100%;
        max-width: 64rem;
        max-height: 92vh;
        overflow-y: auto;
        padding: 20px 26px 24px;
        background-color: var(--gd-paper) !important;
        background-image:
          var(--gd-fiber),
          var(--gd-pulp),
          repeating-linear-gradient(to bottom, rgba(78, 64, 46, 0.022) 0px, rgba(78, 64, 46, 0.022) 1px, transparent 1px, transparent 4px),
          linear-gradient(to right, rgba(128, 108, 80, 0.11) 0%, rgba(255, 252, 244, 0.18) 8%, rgba(255, 253, 248, 0.06) 50%, rgba(255, 252, 244, 0.16) 92%, rgba(128, 108, 80, 0.11) 100%) !important;
        background-size: 240px 240px, 320px 320px, 100% 4px, 100% 100%;
        color: var(--gd-ink) !important;
        border: 1px solid #c9bca2 !important;
        border-radius: 2px;
        box-shadow:
          -6px -5px 0 0 var(--gd-layer-1),
          -12px -10px 0 0 var(--gd-layer-2),
          0 28px 65px -10px rgba(10, 9, 8, 0.74) !important;
      }

      #cbb-game-card .gd-headline { font-family: 'Playfair Display', Georgia, serif; color: var(--gd-ink) !important; }
      #cbb-game-card .gd-editorial { font-family: 'Newsreader', Georgia, serif; }
      #cbb-game-card .gd-mono { font-family: 'JetBrains Mono', ui-monospace, monospace; font-variant-numeric: tabular-nums; }
      #cbb-game-card .gd-ink { color: var(--gd-ink) !important; }
      #cbb-game-card .gd-sub { color: var(--gd-sub) !important; }
      #cbb-game-card .gd-muted { color: var(--gd-muted) !important; }
      #cbb-game-card .gd-sienna { color: var(--gd-sienna) !important; }
      #cbb-game-card .gd-green { color: var(--gd-green) !important; }
      #cbb-game-card .gd-red { color: var(--gd-red) !important; }
      #cbb-game-card .gd-blue { color: var(--gd-blue) !important; }

      #cbb-game-card .gd-rule-b { border-bottom: 1px solid var(--gd-rule) !important; }
      #cbb-game-card .gd-rule-t { border-top: 1px solid var(--gd-rule) !important; }
      #cbb-game-card .gd-rule-soft { border-color: rgba(31, 27, 23, 0.22) !important; }
      #cbb-game-card .gd-divide > :not([hidden]) ~ :not([hidden]) { border-top: 1px solid rgba(31, 27, 23, 0.18) !important; }
      @media (min-width: 768px) {
        #cbb-game-card .gd-md-rule-r { border-right: 1px solid var(--gd-rule) !important; }
      }

      #cbb-game-card .gd-box {
        background-color: rgba(24, 21, 18, 0.032) !important;
        border: 1px solid rgba(31, 27, 23, 0.24) !important;
        border-radius: 2px;
      }
      #cbb-game-card .gd-popper-card {
        background-color: rgba(250, 246, 236, 0.72) !important;
        border: 1px solid rgba(31, 27, 23, 0.28) !important;
        border-radius: 2px;
      }
      #cbb-game-card .gd-popper-win { border-left: 3px solid var(--gd-green) !important; }
      #cbb-game-card .gd-popper-loss { border-left: 3px solid var(--gd-red) !important; }
      #cbb-game-card .gd-popper-watch { border-left: 3px solid var(--gd-sienna) !important; }

      #cbb-game-card .gd-player-portrait {
        position: relative;
        width: 66px;
        height: 66px;
        border: 1px solid rgba(31, 27, 23, 0.42);
        background: linear-gradient(to bottom, #faf6ec 0%, #eae1ce 100%);
        border-radius: 2px;
        overflow: hidden;
        flex-shrink: 0;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      #cbb-game-card .gd-player-portrait img.gd-headshot-img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        object-position: top center;
      }
      #cbb-game-card .gd-player-portrait img.gd-logo-fallback {
        width: 72%;
        height: 72%;
        object-fit: contain;
        opacity: 0.85;
      }

      #cbb-game-card .gd-pct-track {
        width: 100%; height: 5px; background: rgba(31, 27, 23, 0.14); border-radius: 1px; overflow: hidden;
      }
      #cbb-game-card .gd-pct-fill { height: 100%; border-radius: 1px; }

      #cbb-game-card .gd-stamp {
        display: inline-flex; align-items: center; white-space: nowrap;
        padding: 1.5px 6px; border-radius: 2px;
        font-family: 'JetBrains Mono', ui-monospace, monospace;
        font-size: 9.5px; font-weight: 700; text-transform: uppercase; line-height: 1.3;
      }
      #cbb-game-card .gd-stamp-green { background: #d1fae5 !important; color: #065f46 !important; border: 1px solid #059669 !important; }
      #cbb-game-card .gd-stamp-red { background: #ffe4e6 !important; color: #9f1239 !important; border: 1px solid #e11d48 !important; }
      #cbb-game-card .gd-stamp-sienna { background: #ffedd5 !important; color: #9a3412 !important; border: 1px solid #c2410c !important; }
      #cbb-game-card .gd-stamp-blue { background: #e0f2fe !important; color: #075985 !important; border: 1px solid #0284c7 !important; }
      #cbb-game-card .gd-stamp-purple { background: #f3e8ff !important; color: #6b21a8 !important; border: 1px solid #9333ea !important; }
      #cbb-game-card .gd-stamp-amber { background: #fef3c7 !important; color: #92400e !important; border: 1px solid #d97706 !important; }
      #cbb-game-card .gd-stamp-muted { background: #e8e0ce !important; color: #4a443b !important; border: 1px solid #9c917d !important; }

      #cbb-game-card .gd-seg {
        display: inline-flex; align-items: center; gap: 2px; padding: 2px;
        border: 1px solid rgba(31, 27, 23, 0.42); border-radius: 2px;
        background: rgba(24, 21, 18, 0.04);
      }
      #cbb-game-card .gd-seg-btn {
        padding: 4px 10px; border-radius: 1px; cursor: pointer;
        font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: 11px; font-weight: 700;
        text-transform: uppercase; border: none; transition: background-color 0.14s ease, color 0.14s ease;
      }
      #cbb-game-card .gd-seg-active { background: #181512 !important; color: #f3ede0 !important; }
      #cbb-game-card .gd-seg-inactive { background: transparent !important; color: #4a443b !important; }
      #cbb-game-card .gd-seg-inactive:hover { background: rgba(24, 21, 18, 0.08) !important; color: #181512 !important; }

      #cbb-game-card .gd-btn-secondary {
        background-color: var(--gd-layer-1) !important; color: var(--gd-ink) !important;
        border: 1px solid rgba(31, 27, 23, 0.55) !important; border-radius: 2px; text-decoration: none;
      }
      #cbb-game-card .gd-btn-secondary:hover { background-color: var(--gd-layer-2) !important; }
      #cbb-game-card .gd-btn-primary {
        background-color: #9a3412 !important; color: #faf6ec !important;
        border: 1px solid #7c2d12 !important; border-radius: 2px; text-decoration: none;
      }
      #cbb-game-card .gd-btn-primary:hover { background-color: #7c2d12 !important; }

      #cbb-game-card table.gd-table { width: 100%; border-collapse: collapse; }
      #cbb-game-card table.gd-table thead th {
        background: #e7decb !important; color: #4a443b !important;
        border-bottom: 1px solid #1f1b17 !important;
        font-family: 'JetBrains Mono', ui-monospace, monospace;
        font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em;
        padding: 6px 8px; white-space: nowrap;
      }
      #cbb-game-card table.gd-table tbody td {
        padding: 5.5px 8px; border-bottom: 1px solid rgba(31, 27, 23, 0.14);
        font-size: 11.5px; color: #181512 !important;
      }
      #cbb-game-card table.gd-table tbody tr:hover { background: rgba(24, 21, 18, 0.05) !important; }
      #cbb-game-card table.gd-table tbody tr.gd-totals-row td {
        background: #eae1ce !important; border-top: 1.5px solid #1f1b17 !important; font-weight: 800;
      }
      #cbb-game-card table.gd-table tbody tr.gd-subhead-row td {
        background: rgba(24, 21, 18, 0.06) !important; font-family: 'JetBrains Mono', monospace;
        font-size: 9.5px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.1em; color: #6f675b !important;
        padding: 4px 8px;
      }

      #cbb-game-card table.gd-linescore {
        border-collapse: collapse;
        background: #eae1ce !important;
        border: 1px solid #1f1b17 !important;
        font-family: 'JetBrains Mono', ui-monospace, monospace;
        font-variant-numeric: tabular-nums;
      }
      #cbb-game-card table.gd-linescore th {
        padding: 3px 9px;
        font-size: 9.5px;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        color: #6f675b !important;
        background: #e1d6bf !important;
        border-bottom: 1px solid #1f1b17 !important;
      }
      #cbb-game-card table.gd-linescore td {
        padding: 3.5px 9px;
        font-size: 11px;
        color: #181512 !important;
        border-bottom: 1px solid rgba(31, 27, 23, 0.16);
      }
      #cbb-game-card table.gd-linescore tr:last-child td { border-bottom: none; }
      #cbb-game-card table.gd-linescore th.gd-ls-tot,
      #cbb-game-card table.gd-linescore td.gd-ls-tot {
        border-left: 1px solid rgba(31, 27, 23, 0.35);
        background: rgba(24, 21, 18, 0.05);
        font-weight: 800;
      }
    `;
    document.head.appendChild(style);
  }

  function ensureModalDOM() {
    let modal = document.getElementById('cbb-game-modal');
    if (modal) return modal;

    modal = document.createElement('div');
    modal.id = 'cbb-game-modal';
    modal.className = 'hidden';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.innerHTML = `
      <div id="cbb-game-card" class="space-y-4">
        <div class="gd-rule-b pb-1.5 flex flex-wrap items-center justify-between gap-2 text-[10px] gd-mono uppercase tracking-[0.14em] gd-muted">
          <span class="font-bold gd-sienna">● The Consensus • Game Scouting Dossier</span>
          <span id="gd-meta-right">Loading game file...</span>
        </div>

        <div class="flex items-start justify-between gap-3 gd-rule-b pb-3.5">
          <div id="gd-header-body" class="flex-1 min-w-0"></div>
          <button type="button" id="gd-close-btn" class="gd-btn-secondary px-3 py-1.5 text-xs gd-mono font-bold shrink-0 cursor-pointer">
            ✕ Close
          </button>
        </div>

        <div id="gd-content" class="space-y-5"></div>
      </div>
    `;

    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeGameDossier();
    });
    document.body.appendChild(modal);

    document.getElementById('gd-close-btn')?.addEventListener('click', closeGameDossier);
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeGameDossier();
    });

    return modal;
  }

  // -------------------------------------------------------------------------
  // 2. DATA INDEXING, NATIONAL DISTRIBUTIONS & PERCENTILE ENGINE
  // -------------------------------------------------------------------------
  function indexData(payload) {
    if (!payload || !Array.isArray(payload.teams) || payload.teams.length === 0) return;

    const teams = payload.teams;
    teams.forEach((t) => {
      if (typeof t.net_score !== 'number' || isNaN(t.net_score)) {
        t.net_score = Number(((num(t.con_net) + num(t.live_net)) / 2).toFixed(2));
      }
      if (typeof t.orb_pg === 'number' && typeof t.tov === 'number' && (t.orb_pg > 0 || t.tov > 0)) {
        t.poss_edge = Number((t.orb_pg - t.tov).toFixed(1));
      }
      if (typeof t.ast === 'number' && typeof t.tov === 'number' && t.tov > 0) {
        t.ast_tov = Number((t.ast / t.tov).toFixed(2));
      }
      if (typeof t.stl === 'number' && typeof t.blk === 'number' && (t.stl > 0 || t.blk > 0)) {
        t.stocks = Number((t.stl + t.blk).toFixed(1));
      }
    });
    [...teams].sort((a, b) => b.net_score - a.net_score).forEach((t, i) => {
      if (typeof t.av_rk !== 'number' || isNaN(t.av_rk)) t.av_rk = i + 1;
    });

    STATE.raw = {
      teams,
      games: Array.isArray(payload.games) ? payload.games : [],
      upcoming_games: Array.isArray(payload.upcoming_games) ? payload.upcoming_games : []
    };

    STATE.teamMap = new Map();
    STATE.statRanks = new Map();
    STATE.statDist = new Map();

    teams.forEach((t) => {
      const k = String(t.team || '').toLowerCase();
      STATE.teamMap.set(k, t);
      if (t.espn_name) STATE.teamMap.set(String(t.espn_name).toLowerCase(), t);
      STATE.statRanks.set(k, {});
    });

    POPPER_SPECS.forEach(({ key, dir, allowNegative, gameOnly }) => {
      if (gameOnly) return;
      const valid = teams.filter(
        (t) => typeof t[key] === 'number' && !isNaN(t[key]) && (allowNegative || t[key] > 0)
      );
      valid.sort((a, b) => (dir === 'desc' ? b[key] - a[key] : a[key] - b[key]));
      const vals = valid.map((t) => t[key]);
      const mean = vals.length ? vals.reduce((s, x) => s + x, 0) / vals.length : 0;
      const variance = vals.length ? vals.reduce((s, x) => s + Math.pow(x - mean, 2), 0) / vals.length : 1;
      const std = Math.max(0.15, Math.sqrt(variance));

      STATE.statDist.set(key, { vals, mean, std, n: vals.length, dir });
      valid.forEach((t, idx) => {
        const rec = STATE.statRanks.get(String(t.team || '').toLowerCase());
        if (rec) rec[key] = idx + 1;
      });
    });
  }

  async function ensureDataLoaded() {
    if (STATE.raw && STATE.raw.teams.length > 0) return true;
    if (window.RAW_DATA && Array.isArray(window.RAW_DATA.teams) && window.RAW_DATA.teams.length > 0) {
      indexData(window.RAW_DATA);
      return true;
    }
    if (!STATE.loadingDataPromise) {
      STATE.loadingDataPromise = fetch(`data.json?v=${Date.now()}`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((payload) => {
          if (payload && Array.isArray(payload.teams)) indexData(payload);
          return Boolean(STATE.raw);
        })
        .catch(() => false);
    }
    return STATE.loadingDataPromise;
  }

  function computeNationalPercentile(value, specKey) {
    const dist = STATE.statDist.get(specKey);
    if (!dist || !dist.vals.length || typeof value !== 'number' || isNaN(value)) return 50;
    const { vals, dir } = dist;
    let worse = 0;
    let ties = 0;
    for (let i = 0; i < vals.length; i++) {
      if (vals[i] === value) ties++;
      else if (dir === 'desc' ? vals[i] < value : vals[i] > value) worse++;
    }
    const raw = Math.round(((worse + 0.5 * ties) / vals.length) * 100);
    return Math.max(1, Math.min(99, raw));
  }

  function normCdf(z) {
    const t = 1 / (1 + 0.2316419 * Math.abs(z));
    const d = 0.3989422804014327 * Math.exp((-z * z) / 2);
    const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    return z >= 0 ? 1 - p : p;
  }

  function computeSingleGamePercentile(value, spec) {
    if (typeof value !== 'number' || isNaN(value)) return 50;
    const sign = spec.dir === 'desc' ? 1 : -1;
    if (spec.gameOnly) {
      const gameStd = Math.max(0.5, spec.d1Std || 5.0);
      const z = ((value - (spec.d1Mean || 0)) * sign) / gameStd;
      return Math.max(1, Math.min(99, Math.round(normCdf(z) * 100)));
    }
    const dist = STATE.statDist.get(spec.key);
    if (!dist) return 50;
    const gameStd = Math.max(0.25, dist.std * (spec.gameSpread || 2.0));
    const z = ((value - dist.mean) * sign) / gameStd;
    return Math.max(1, Math.min(99, Math.round(normCdf(z) * 100)));
  }

  function findTeamObj(name) {
    if (!name) return null;
    const low = String(name).trim().toLowerCase();
    return STATE.teamMap.get(low) || null;
  }

  function findGameInRaw(query) {
    if (!STATE.raw) return null;
    const dStr = String(query.d || '').slice(0, 10);
    const k1 = normKey(query.t1);
    const k2 = normKey(query.t2);
    const matchIn = (arr, isCompleted) => {
      for (const g of arr) {
        if (dStr && String(g.d || '').slice(0, 10) !== dStr) continue;
        const gk1 = normKey(g.t1);
        const gk2 = normKey(g.t2);
        if ((gk1 === k1 && gk2 === k2) || (gk1 === k2 && gk2 === k1)) {
          return { ...g, completed: isCompleted };
        }
      }
      return null;
    };
    return matchIn(STATE.raw.games, true) || matchIn(STATE.raw.upcoming_games, false) || null;
  }

  // -------------------------------------------------------------------------
  // 3. ESPN SCOREBOARD & BOX SCORE FETCHING + PARSING
  // -------------------------------------------------------------------------
  async function fetchEspnScoreboardMap(isoDate) {
    if (!isoDate) return new Map();
    if (STATE.scoreboardCache.has(isoDate)) return STATE.scoreboardCache.get(isoDate);

    const yyyymmdd = isoDate.replace(/-/g, '');
    const map = new Map();
    try {
      const url = `https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/scoreboard?dates=${yyyymmdd}&groups=50&limit=400`;
      const resp = await fetch(url);
      if (!resp.ok) throw new Error();
      const data = await resp.json();

      (data.events || []).forEach((ev) => {
        const comp = ev.competitions && ev.competitions[0];
        if (!comp || !comp.competitors || comp.competitors.length < 2) return;
        const ts = Date.parse(ev.date || comp.date || '');
        const timeLabel = !isNaN(ts)
          ? new Date(ts).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
          : '';
        const st = comp.status?.type || {};
        const info = {
          eventId: String(ev.id || comp.id || ''),
          ts: isNaN(ts) ? null : ts,
          timeLabel,
          channel: extractEspnChannels(comp),
          watchUrl: window.CbbTv ? window.CbbTv.extractWatchUrl(ev, comp) : '',
          statusDetail: st.shortDetail || st.description || '',
          isLive: st.state === 'in',
          isFinal: st.state === 'post'
        };
        const c0 = comp.competitors[0];
        const c1 = comp.competitors[1];
        const names0 = [c0.team?.location, c0.team?.shortDisplayName, c0.team?.displayName, c0.team?.abbreviation].filter(Boolean).map(normKey);
        const names1 = [c1.team?.location, c1.team?.shortDisplayName, c1.team?.displayName, c1.team?.abbreviation].filter(Boolean).map(normKey);
        names0.forEach((a) => {
          names1.forEach((b) => {
            map.set([a, b].sort().join('|'), info);
          });
        });
      });
    } catch {
      // ignore network failure
    }
    STATE.scoreboardCache.set(isoDate, map);
    return map;
  }

  function matchPairInScoreboard(map, t1, t2) {
    if (!map || map.size === 0) return null;
    const o1 = findTeamObj(t1);
    const o2 = findTeamObj(t2);
    const k1s = [t1, o1?.espn_name].filter(Boolean).map(normKey);
    const k2s = [t2, o2?.espn_name].filter(Boolean).map(normKey);
    for (const a of k1s) {
      for (const b of k2s) {
        const hit = map.get([a, b].sort().join('|'));
        if (hit) return hit;
      }
    }
    return null;
  }

  async function resolveEspnEvent(game) {
    if (game.espnEventId) {
      return {
        eventId: String(game.espnEventId),
        timeLabel: game.timeLabel || '',
        channel: game.channel || game.tv || ''
      };
    }
    const dateStr = String(game.d || '').slice(0, 10);
    if (!dateStr) return null;

    const map0 = await fetchEspnScoreboardMap(dateStr);
    const hit0 = matchPairInScoreboard(map0, game.t1, game.t2);
    if (hit0 && hit0.eventId) return hit0;

    // Fallback: late West Coast games occasionally roll into next UTC date on ESPN
    const map1 = await fetchEspnScoreboardMap(shiftIsoDate(dateStr, 1));
    const hit1 = matchPairInScoreboard(map1, game.t1, game.t2);
    if (hit1 && hit1.eventId) return hit1;

    return null;
  }

  async function fetchEspnSummary(eventId) {
    if (!eventId) return null;
    if (STATE.summaryCache.has(eventId)) return STATE.summaryCache.get(eventId);
    try {
      const url = `https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/summary?event=${encodeURIComponent(eventId)}`;
      const resp = await fetch(url);
      if (!resp.ok) throw new Error();
      const json = await resp.json();
      STATE.summaryCache.set(eventId, json);
      return json;
    } catch {
      return null;
    }
  }

  function parseMadeAtt(str) {
    const m = String(str || '').match(/(\d+)\s*[-–/]\s*(\d+)/);
    return m ? [parseInt(m[1], 10), parseInt(m[2], 10)] : [0, 0];
  }

  function parseNumVal(str) {
    const v = parseFloat(String(str ?? '').replace(/[^0-9.-]/g, ''));
    return isNaN(v) ? 0 : v;
  }

  function parseOptNum(str) {
    if (str === null || str === undefined) return null;
    const cleaned = String(str).replace(/[^0-9.-]/g, '');
    if (!cleaned || cleaned === '-' || cleaned === '.') return null;
    const v = parseFloat(cleaned);
    return isNaN(v) ? null : v;
  }

  function espnTeamMatchesCanonical(espnTeam, canonName) {
    if (!espnTeam || !canonName) return false;
    const obj = findTeamObj(canonName);
    const targets = new Set([canonName, obj?.espn_name].filter(Boolean).map(normKey));
    const cands = [espnTeam.location, espnTeam.shortDisplayName, espnTeam.displayName, espnTeam.abbreviation, espnTeam.name]
      .filter(Boolean)
      .map(normKey);
    return cands.some((c) => targets.has(c));
  }

  function extractTeamStatsFromEspn(teamEntry, scoreVal, oppRaw) {
    const statMap = {};
    (teamEntry?.statistics || []).forEach((st) => {
      if (st && st.name) statMap[st.name] = st.displayValue;
    });

    const [fgm, fga] = parseMadeAtt(statMap['fieldGoalsMade-fieldGoalsAttempted']);
    const [tpm, tpa] = parseMadeAtt(statMap['threePointFieldGoalsMade-threePointFieldGoalsAttempted']);
    const [ftm, fta] = parseMadeAtt(statMap['freeThrowsMade-freeThrowsAttempted']);
    const twoPm = Math.max(0, fgm - tpm);
    const twoPa = Math.max(0, fga - tpa);

    const orb = parseNumVal(statMap['offensiveRebounds']);
    const drb = parseNumVal(statMap['defensiveRebounds']);
    const trb = parseNumVal(statMap['totalRebounds']) || (orb + drb);
    const ast = parseNumVal(statMap['assists']);
    const stl = parseNumVal(statMap['steals']);
    const blk = parseNumVal(statMap['blocks']);
    const tov = parseNumVal(statMap['turnovers'] ?? statMap['totalTurnovers']);
    const pf = parseNumVal(statMap['fouls']);
    const pts = typeof scoreVal === 'number' && !isNaN(scoreVal) ? scoreVal : (2 * twoPm + 3 * tpm + ftm);

    const fgPct = fga > 0 ? (fgm / fga) * 100 : parseNumVal(statMap['fieldGoalPct']);
    const twoPct = twoPa > 0 ? (twoPm / twoPa) * 100 : 0;
    const threePct = tpa > 0 ? (tpm / tpa) * 100 : parseNumVal(statMap['threePointFieldGoalPct']);
    const ftPct = fta > 0 ? (ftm / fta) * 100 : parseNumVal(statMap['freeThrowPct']);

    const efgPct = fga > 0 ? ((fgm + 0.5 * tpm) / fga) * 100 : 0;
    const tsDen = 2 * (fga + 0.44 * fta);
    const tsPct = tsDen > 0 ? (pts / tsDen) * 100 : 0;
    const tovDen = fga + 0.44 * fta + tov;
    const tovPct = tovDen > 0 ? (tov / tovDen) * 100 : 0;
    const ftr = fga > 0 ? (fta / fga) * 100 : 0;
    const astPct = fgm > 0 ? (ast / fgm) * 100 : 0;
    const threePAr = fga > 0 ? (tpa / fga) * 100 : 0;
    const rawPoss = Math.max(1, fga - orb + tov + 0.475 * fta);

    const misses = Math.max(0, fga - fgm);
    const secondCPct = misses > 0 ? (orb / misses) * 100 : null;
    const astTov = ast / Math.max(1, tov);

    return {
      pts, fgm, fga, fgPct, twoPm, twoPa, twoPct, tpm, tpa, threePct, ftm, fta, ftPct,
      orb, drb, trb, ast, stl, blk, tov, pf,
      misses,
      possEdge: orb - tov,
      threePts: tpm * 3,
      astTov,
      secondCPct,
      stocks: stl + blk,
      paintPts: parseOptNum(statMap['pointsInPaint']),
      fastBreakPts: parseOptNum(statMap['fastBreakPoints']),
      tovPts: parseOptNum(statMap['turnoverPoints']),
      secondChancePts: parseOptNum(statMap['secondChancePoints'] ?? statMap['secondChancePts']),
      benchPts: parseOptNum(statMap['benchPoints']),
      largestLead: statMap['largestLead'] ?? null,
      efgPct, tsPct, tovPct, ftr, astPct, threePAr, rawPoss,
      orbPct: 0, oppEfgPct: 0, oppTovPct: 0, oppOrbPct: 0, oppFtr: 0, ortg: 0, drtg: 0, pace: rawPoss
    };
  }

  function finalizePairedTeamStats(sA, sB) {
    const pace = (sA.rawPoss + sB.rawPoss) / 2;
    const orbDenA = sA.orb + sB.drb;
    const orbDenB = sB.orb + sA.drb;

    sA.pace = pace;
    sB.pace = pace;
    sA.orbPct = orbDenA > 0 ? (sA.orb / orbDenA) * 100 : 0;
    sB.orbPct = orbDenB > 0 ? (sB.orb / orbDenB) * 100 : 0;
    sA.oppEfgPct = sB.efgPct;
    sB.oppEfgPct = sA.efgPct;
    sA.oppTovPct = sB.tovPct;
    sB.oppTovPct = sA.tovPct;
    sA.oppOrbPct = sB.orbPct;
    sB.oppOrbPct = sA.orbPct;
    sA.oppFtr = sB.ftr;
    sB.oppFtr = sA.ftr;
    sA.ortg = pace > 0 ? (sA.pts / pace) * 100 : 0;
    sA.drtg = pace > 0 ? (sB.pts / pace) * 100 : 0;
    sB.ortg = pace > 0 ? (sB.pts / pace) * 100 : 0;
    sB.drtg = pace > 0 ? (sA.pts / pace) * 100 : 0;
  }

  function parsePlayerBoxScore(playerBlock, teamStats) {
    const group = playerBlock?.statistics && playerBlock.statistics[0];
    if (!group || !Array.isArray(group.athletes)) return [];

    const labels = (group.labels || group.names || []).map((l) => String(l).toUpperCase());
    const idxOf = (...keys) => {
      for (const k of keys) {
        const i = labels.indexOf(k);
        if (i !== -1) return i;
      }
      return -1;
    };

    const iMin = idxOf('MIN');
    const iFg  = idxOf('FG');
    const i3pt = idxOf('3PT', '3PM-A');
    const iFt  = idxOf('FT');
    const iOrb = idxOf('OREB', 'OR');
    const iDrb = idxOf('DREB', 'DR');
    const iReb = idxOf('REB');
    const iAst = idxOf('AST');
    const iStl = idxOf('STL');
    const iBlk = idxOf('BLK');
    const iTov = idxOf('TO', 'TOV');
    const iPf  = idxOf('PF');
    const iPts = idxOf('PTS');

    const rows = [];
    let totalMin = 0;

    group.athletes.forEach((a) => {
      if (a.didNotPlay || !Array.isArray(a.stats) || a.stats.length === 0) return;
      const st = a.stats;
      const min = iMin >= 0 ? parseNumVal(st[iMin]) : 0;
      const fgStr = iFg >= 0 ? st[iFg] : '0-0';
      const tpStr = i3pt >= 0 ? st[i3pt] : '0-0';
      const ftStr = iFt >= 0 ? st[iFt] : '0-0';
      const [fgm, fga] = parseMadeAtt(fgStr);
      const [tpm, tpa] = parseMadeAtt(tpStr);
      const [ftm, fta] = parseMadeAtt(ftStr);
      const oreb = iOrb >= 0 ? parseNumVal(st[iOrb]) : 0;
      const dreb = iDrb >= 0 ? parseNumVal(st[iDrb]) : 0;
      const reb  = iReb >= 0 ? parseNumVal(st[iReb]) : (oreb + dreb);
      const ast  = iAst >= 0 ? parseNumVal(st[iAst]) : 0;
      const stl  = iStl >= 0 ? parseNumVal(st[iStl]) : 0;
      const blk  = iBlk >= 0 ? parseNumVal(st[iBlk]) : 0;
      const tov  = iTov >= 0 ? parseNumVal(st[iTov]) : 0;
      const pf   = iPf  >= 0 ? parseNumVal(st[iPf])  : 0;
      const pts  = iPts >= 0 ? parseNumVal(st[iPts]) : (2 * (fgm - tpm) + 3 * tpm + ftm);

      totalMin += min;
      const efgPct = fga > 0 ? ((fgm + 0.5 * tpm) / fga) * 100 : null;
      const tsDen = 2 * (fga + 0.44 * fta);
      const tsPct = tsDen > 0 ? (pts / tsDen) * 100 : null;
      const tovDen = fga + 0.44 * fta + tov;
      const tovPct = tovDen > 0 ? (tov / tovDen) * 100 : null;
      const ftr = fga > 0 ? (fta / fga) * 100 : null;
      const threePAr = fga > 0 ? (tpa / fga) * 100 : null;
      const gmSc = pts + 0.4 * fgm - 0.7 * fga - 0.4 * (fta - ftm) + 0.7 * oreb + 0.3 * dreb + stl + 0.7 * ast + 0.7 * blk - 0.4 * pf - tov;

      const athleteId = a.athlete?.id ? String(a.athlete.id) : '';
      const rawHeadshot = typeof a.athlete?.headshot === 'string'
        ? a.athlete.headshot
        : (a.athlete?.headshot?.href || '');
      const headshot = rawHeadshot || (athleteId
        ? `https://a.espncdn.com/i/headshots/mens-college-basketball/players/full/${encodeURIComponent(athleteId)}.png`
        : '');

      rows.push({
        name: a.athlete?.shortName || a.athlete?.displayName || 'Player',
        fullName: a.athlete?.displayName || a.athlete?.shortName || 'Player',
        athleteId,
        headshot,
        jersey: a.athlete?.jersey || '',
        pos: a.athlete?.position?.abbreviation || '',
        starter: Boolean(a.starter),
        min, pts, fgStr, tpStr, ftStr, fgm, fga, tpm, tpa, ftm, fta,
        oreb, dreb, reb, ast, stl, blk, tov, pf,
        efgPct, tsPct, tovPct, ftr, threePAr, gmSc, usgPct: null
      });
    });

    const teamMin = totalMin > 0 ? totalMin : 200;
    const teamPossUsed = (teamStats?.fga || 0) + 0.44 * (teamStats?.fta || 0) + (teamStats?.tov || 0);
    rows.forEach((r) => {
      if (r.min > 0 && teamPossUsed > 0) {
        r.usgPct = 100 * ((r.fga + 0.44 * r.fta + r.tov) * (teamMin / 5)) / (r.min * teamPossUsed);
      }
    });

    rows.sort((a, b) => (b.starter - a.starter) || (b.gmSc - a.gmSc) || (b.pts - a.pts) || (b.min - a.min));
    return rows;
  }

  function parseSummaryPayload(summary, game) {
    if (!summary) return null;
    const comp = summary.header?.competitions && summary.header.competitions[0];
    const competitors = comp?.competitors || [];
    const boxTeams = summary.boxscore?.teams || [];
    const boxPlayers = summary.boxscore?.players || [];

    const alignTwo = (arr, getter) => {
      if (arr.length < 2) return [arr[0] || null, arr[1] || null];
      if (espnTeamMatchesCanonical(getter(arr[0]), game.t1) || espnTeamMatchesCanonical(getter(arr[1]), game.t2)) {
        return [arr[0], arr[1]];
      }
      if (espnTeamMatchesCanonical(getter(arr[1]), game.t1) || espnTeamMatchesCanonical(getter(arr[0]), game.t2)) {
        return [arr[1], arr[0]];
      }
      // Fallback: match away -> t1, home -> t2
      const awayIdx = arr.findIndex((x) => x.homeAway === 'away');
      if (awayIdx === 1) return [arr[1], arr[0]];
      return [arr[0], arr[1]];
    };

    const [c1, c2] = alignTwo(competitors, (c) => c?.team);
    const [bt1, bt2] = alignTwo(boxTeams, (b) => b?.team);
    const [bp1, bp2] = alignTwo(boxPlayers, (b) => b?.team);

    // In parseSummaryPayload():
    const s1 = game.s1 ?? parseOptNum(c1?.score);
    const s2 = game.s2 ?? parseOptNum(c2?.score);

    const stType = comp?.status?.type || {};
    const isFinal = Boolean(game.completed || stType.state === 'post');
    const isLive = stType.state === 'in';
    const hasBoxStats = Boolean((isLive || isFinal) && bt1?.statistics?.length && bt2?.statistics?.length);

    let teamStats = null;
    let players = [[], []];
    if (hasBoxStats) {
      const ts1 = extractTeamStatsFromEspn(bt1, s1);
      const ts2 = extractTeamStatsFromEspn(bt2, s2);
      if (ts1.fga > 0 || ts2.fga > 0 || ts1.pts > 0 || ts2.pts > 0) {
        finalizePairedTeamStats(ts1, ts2);
        players = [parsePlayerBoxScore(bp1, ts1), parsePlayerBoxScore(bp2, ts2)];
        // Compute exact Bench Points from player rows whenever ESPN omits benchPoints
        if (ts1.benchPts === null && players[0].some((p) => p.starter)) {
          ts1.benchPts = players[0].filter((p) => !p.starter).reduce((s, p) => s + p.pts, 0);
        }
        if (ts2.benchPts === null && players[1].some((p) => p.starter)) {
          ts2.benchPts = players[1].filter((p) => !p.starter).reduce((s, p) => s + p.pts, 0);
        }
        teamStats = [ts1, ts2];
      }
    }

    const venue = summary.gameInfo?.venue?.fullName || '';
    const city = summary.gameInfo?.venue?.address?.city || '';
    const state = summary.gameInfo?.venue?.address?.state || '';
    const attendance = summary.gameInfo?.attendance || null;
    const linescores = [
      (c1?.linescores || []).map((l) => l.displayValue ?? l.value ?? '-'),
      (c2?.linescores || []).map((l) => l.displayValue ?? l.value ?? '-')
    ];

    return {
      s1, s2, isFinal, isLive,
      channel: extractEspnChannels(comp) || game.channel || game.tv || '',
      watchUrl: (window.CbbTv ? window.CbbTv.extractWatchUrl(summary.header, comp) : '') || game.watchUrl || '',
      statusDetail: stType.shortDetail || stType.description || '',
      venue: [venue, [city, state].filter(Boolean).join(', ')].filter(Boolean).join(' • '),
      attendance,
      linescores,
      teamStats,
      players
    };
  }

  // -------------------------------------------------------------------------
  // 4. "PAPER POPPERS" ENGINE (WINNING / LOSING DRIVERS VS SEASON & COUNTRY)
  // -------------------------------------------------------------------------
  const MIRROR_PAIRS = [
    { a: 'efg_pct', b: 'opp_efg_pct', title: 'Shooting vs. Shot Defense (eFG%)' },
    { a: 'tov_pct', b: 'opp_tov_pct', title: 'Turnover Battle (TOV% / Forced TOV%)' },
    { a: 'orb_pct', b: 'opp_orb_pct', title: 'Glass Battle (ORB% / Opp ORB%)' },
    { a: 'ftr',     b: 'opp_ftr',     title: 'Foul Line Battle (FTr / Opp FTr)' }
  ];

  function getMirrorKey(key) {
    for (const p of MIRROR_PAIRS) {
      if (p.a === key) return p.b;
      if (p.b === key) return p.a;
    }
    return null;
  }

  function scorePaperPopperCandidates(sideStats, oppStats, teamObj, isWinner) {
    if (!sideStats || !oppStats) return [];
    const teamKey = String(teamObj?.team || '').toLowerCase();
    const ranks = STATE.statRanks.get(teamKey) || {};
    const totalN = STATE.raw?.teams?.length || 365;
    const clampZ = (z) => Math.max(-3.5, Math.min(3.5, z));

    const candidates = [];
    POPPER_SPECS.forEach((spec) => {
      if (spec.minAttKey && (sideStats[spec.minAttKey] || 0) < spec.minAtt) return;
      const gameVal = sideStats[spec.gameKey];
      const oppGameVal = oppStats[spec.gameKey];
      if (typeof gameVal !== 'number' || isNaN(gameVal)) return;

      const sign = spec.dir === 'desc' ? 1 : -1;
      const orientation = isWinner ? 1 : -1;
      const gamePctile = computeSingleGamePercentile(gameVal, spec);

      if (spec.gameOnly) {
        if (typeof oppGameVal !== 'number' || isNaN(oppGameVal)) return;
        const rawDelta = gameVal - oppGameVal;
        if (spec.minDiff && Math.abs(rawDelta) < spec.minDiff) return;

        const d1Mean = spec.d1Mean || 0;
        const d1Std = Math.max(0.5, spec.d1Std || 5.0);
        const oppStd = d1Std * Math.SQRT2;
        const favorableDelta = rawDelta * sign;
        const zVsOpp = clampZ(favorableDelta / oppStd);
        const zVsNat = clampZ(((gameVal - d1Mean) * sign) / d1Std);

        const ownScore = orientation * (0.65 * zVsOpp + 0.35 * zVsNat);
        let impact = orientation * (0.65 * zVsOpp + 0.35 * zVsNat) * spec.weight;
        if (ownScore < 0.05) impact -= 1.25;

        candidates.push({
          spec, gameVal, oppGameVal, seasonAvg: d1Mean, rawDelta, favorableDelta,
          seasonRk: null, totalN, gamePctile, ownScore, impact, isGameOnly: true
        });
        return;
      }

      const dist = STATE.statDist.get(spec.key);
      if (!dist) return;
      const gameStd = Math.max(0.25, dist.std * (spec.gameSpread || 2.0));
      const hasTeamAvg = teamObj && typeof teamObj[spec.key] === 'number' && !isNaN(teamObj[spec.key])
        && (spec.allowNegative || teamObj[spec.key] > 0);
      const seasonAvg = hasTeamAvg ? teamObj[spec.key] : dist.mean;
      const seasonRk = ranks[spec.key] || null;

      const rawDelta = gameVal - seasonAvg;
      const favorableDelta = rawDelta * sign;
      const zVsSelf = clampZ(favorableDelta / gameStd);
      const zVsNat = clampZ(((gameVal - dist.mean) * sign) / gameStd);
      const zVsOpp = typeof oppGameVal === 'number' && !isNaN(oppGameVal)
        ? clampZ(((gameVal - oppGameVal) * sign) / (gameStd * Math.SQRT2))
        : 0;

      const ownScore = orientation * (0.55 * zVsSelf + 0.45 * zVsNat);
      let impact = orientation * (0.45 * zVsSelf + 0.30 * zVsNat + 0.25 * zVsOpp) * spec.weight;

      // Require own performance to actually support the narrative (prevents mediocre stats riding opponent blowups)
      if (ownScore < 0.05) impact -= 1.25;

      candidates.push({
        spec, gameVal, oppGameVal, seasonAvg, rawDelta, favorableDelta,
        seasonRk, totalN, gamePctile, ownScore, impact, isGameOnly: false
      });
    });

    candidates.sort((a, b) => b.impact - a.impact);
    return candidates;
  }

  function buildPairedPaperPoppers(stats0, stats1, obj0, obj1, winIdx) {
    const c0 = scorePaperPopperCandidates(stats0, stats1, obj0, winIdx === 0);
    const c1 = scorePaperPopperCandidates(stats1, stats0, obj1, winIdx === 1);

    const top0 = c0.filter((x) => x.ownScore >= 0.05).slice(0, 5);
    const top1 = c1.filter((x) => x.ownScore >= 0.05).slice(0, 5);
    const sharedCandidates = [];

    // 1. Cross-side mirror pairs (e.g., eFG% vs Opp eFG%, TOV% vs Forced TOV%)
    MIRROR_PAIRS.forEach((pair) => {
      for (const [kLeft, kRight] of [[pair.a, pair.b], [pair.b, pair.a]]) {
        const hit0 = top0.find((x) => x.spec.key === kLeft);
        const hit1 = top1.find((x) => x.spec.key === kRight);
        if (hit0 && hit1) {
          sharedCandidates.push({
            title: pair.title,
            leftItem: hit0,
            rightItem: hit1,
            families: [hit0.spec.family, hit1.spec.family],
            combinedImpact: hit0.impact + hit1.impact
          });
        }
      }
    });

    // 2. Same-stat head-to-head battles where BOTH sides had genuine own-performance swings
    top0.forEach((hit0) => {
      const hit1 = top1.find((x) => x.spec.key === hit0.spec.key);
      if (hit1) {
        sharedCandidates.push({
          title: `${hit0.spec.label} Battle`,
          leftItem: hit0,
          rightItem: hit1,
          families: [hit0.spec.family],
          combinedImpact: hit0.impact + hit1.impact
        });
      }
    });

    sharedCandidates.sort((a, b) => b.combinedImpact - a.combinedImpact);

    const mainShared = [];
    const used0 = new Set();
    const used1 = new Set();
    const sharedFamilies = new Set();

    for (const sh of sharedCandidates) {
      if (mainShared.length >= 2) break;
      const k0 = sh.leftItem.spec.key;
      const k1 = sh.rightItem.spec.key;
      if (used0.has(k0) || used1.has(k1)) continue;
      if (sh.families.some((f) => sharedFamilies.has(f))) continue;
      mainShared.push(sh);
      used0.add(k0);
      used1.add(k1);
      sh.families.forEach((f) => sharedFamilies.add(f));
    }

    const sideLimit = mainShared.length >= 1 ? 2 : 3;
    const leftSide = [];
    const rightSide = [];
    const fam0 = new Set(sharedFamilies);
    const fam1 = new Set(sharedFamilies);

    const isEligible = (c, ownUsed, oppUsed, ownFam) => {
      const k = c.spec.key;
      const mirror = getMirrorKey(k);
      if (ownUsed.has(k) || oppUsed.has(k)) return false;
      if (mirror && oppUsed.has(mirror)) return false;
      if (ownFam.has(c.spec.family)) return false;
      return true;
    };

    // Alternate picks across sides so neither side monopolizes a stat/mirror
    for (let round = 0; round < sideLimit; round++) {
      if (leftSide.length < sideLimit) {
        const nextL = c0.find((c) => isEligible(c, used0, used1, fam0));
        if (nextL) { leftSide.push(nextL); used0.add(nextL.spec.key); fam0.add(nextL.spec.family); }
      }
      if (rightSide.length < sideLimit) {
        const nextR = c1.find((c) => isEligible(c, used1, used0, fam1));
        if (nextR) { rightSide.push(nextR); used1.add(nextR.spec.key); fam1.add(nextR.spec.family); }
      }
    }

    // Fallback fill if strict family cap leaves a slot empty
    const fillSide = (pool, ownUsed, targetArr) => {
      for (const c of pool) {
        if (targetArr.length >= sideLimit) break;
        if (!ownUsed.has(c.spec.key)) {
          targetArr.push(c);
          ownUsed.add(c.spec.key);
        }
      }
    };
    fillSide(c0, used0, leftSide);
    fillSide(c1, used1, rightSide);

    return { mainShared, leftSide, rightSide };
  }

  function renderSharedPopperCard(sharedItem, name0, name1, winIdx) {
    const renderHalf = (item, teamName, isWinSide) => {
      const { spec, gameVal, oppGameVal, seasonAvg, rawDelta, favorableDelta, seasonRk, totalN, gamePctile, isGameOnly } = item;
      const isAbove = rawDelta >= 0;
      const isGood = favorableDelta >= 0;
      const deltaDec = isGameOnly ? 0 : (spec.decimals || 1);
      const deltaStr = `${rawDelta >= 0 ? '+' : ''}${rawDelta.toFixed(deltaDec)}${spec.unit}`;
      const dirWord = isGameOnly
        ? 'VS OPP'
        : (Math.abs(rawDelta) < 0.05 ? 'ON AVG' : (isAbove ? 'ABOVE AVG' : 'BELOW AVG'));
      const badgeCls = isGood ? 'gd-stamp-green' : 'gd-stamp-red';
      const barCol = gamePctile >= 75 ? '#065f46' : (gamePctile <= 25 ? '#9f1239' : '#9a3412');
      const vsHtml = isGameOnly
        ? `vs <strong>${fmtStat(oppGameVal, spec)}</strong> opp`
        : `vs <strong>${fmtStat(seasonAvg, spec)}</strong> avg`;
      const rightMetaHtml = isGameOnly
        ? `D1 Game Avg: ${fmtStat(seasonAvg, { unit: spec.unit, decimals: 1 })}`
        : `Nat'l Avg: ${seasonRk ? '#' + seasonRk : '—'}<span class="gd-muted font-normal">/${totalN}</span>`;
      return `
        <div class="space-y-1.5">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[10.5px] gd-mono font-extrabold uppercase ${isWinSide ? 'gd-green' : 'gd-red'} truncate">
              ${isWinSide ? '▲' : '▼'} ${esc(teamName)} • ${esc(spec.label)}
            </span>
            <span class="gd-stamp ${badgeCls}">${isAbove ? '▲' : '▼'} ${deltaStr} ${dirWord}</span>
          </div>
          <div class="flex items-baseline justify-between gap-2 gd-mono">
            <div class="flex items-baseline gap-2">
              <span class="text-xl font-extrabold ${isGood ? 'gd-green' : 'gd-red'}">${fmtStat(gameVal, spec)}</span>
              <span class="text-[10.5px] gd-sub">${vsHtml}</span>
            </div>
            <span class="text-[10.5px] font-bold gd-ink shrink-0">
              ${rightMetaHtml}
            </span>
          </div>
          <div class="space-y-1">
            <div class="flex items-center justify-between text-[10px] gd-mono">
              <span class="gd-muted">Game Performance Percentile (vs D1)</span>
              <span class="font-extrabold" style="color:${barCol};">${ordinal(gamePctile)} Percentile</span>
            </div>
            <div class="gd-pct-track">
              <div class="gd-pct-fill" style="width:${gamePctile}%; background-color:${barCol};"></div>
            </div>
          </div>
        </div>
      `;
    };

    const borderStyle = winIdx === 0
      ? 'border-left: 3px solid var(--gd-green) !important; border-right: 3px solid var(--gd-red) !important;'
      : 'border-left: 3px solid var(--gd-red) !important; border-right: 3px solid var(--gd-green) !important;';

    return `
      <div class="gd-popper-card p-3 space-y-2.5" style="${borderStyle}">
        <div class="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[#1f1b17]/20">
          <span class="text-[10px] gd-mono font-extrabold uppercase tracking-[0.14em] gd-sienna">
            ★ Main Paper Popper • ${esc(sharedItem.title)}
          </span>
          <span class="gd-stamp gd-stamp-sienna">Head-to-Head Swing Driver</span>
        </div>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4 md:divide-x md:divide-[#1f1b17]/20">
          <div>${renderHalf(sharedItem.leftItem, name0, winIdx === 0)}</div>
          <div class="md:pl-4">${renderHalf(sharedItem.rightItem, name1, winIdx === 1)}</div>
        </div>
      </div>
    `;
  }

  function buildPlayerPaperPoppers(players, teamStats, teamNames, teamObjs, winIdx) {
    if (!Array.isArray(players) || !Array.isArray(teamStats)) return [];
    const qualified = [];

    [0, 1].forEach((side) => {
      const roster = players[side] || [];
      const tStats = teamStats[side];
      if (!roster.length || !tStats) return;

      const teamPts = Math.max(1, tStats.pts || 0);
      const sortedByGmSc = [...roster].sort((a, b) => (b.gmSc || 0) - (a.gmSc || 0));
      const secondGmSc = sortedByGmSc.length > 1 ? (sortedByGmSc[1].gmSc || 0) : 0;
      const isWinSide = side === winIdx;

      roster.forEach((p) => {
        if ((p.min || 0) < 12) return;
        const ptsShare = p.pts / teamPts;
        const offenseShare = (p.pts + p.ast * 2.1) / teamPts;
        const gmSc = p.gmSc || 0;
        const gmScGap = gmSc - secondGmSc;
        const ddCats = [p.pts, p.reb, p.ast, p.stl, p.blk].filter((v) => v >= 10).length;
        const stocks = (p.stl || 0) + (p.blk || 0);

        const isTripleDouble = ddCats >= 3;
        const isMonster =
          gmSc >= 22 ||
          (p.pts >= 28 && (p.tsPct ?? 0) >= 52) ||
          isTripleDouble ||
          (ddCats >= 2 && gmSc >= 19 && (p.reb >= 12 || p.ast >= 10)) ||
          ((p.ast >= 11 || p.reb >= 16 || stocks >= 7) && gmSc >= 16);

        const isCarry =
          (p.pts >= 20 && ptsShare >= 0.34 && gmSc >= 15) ||
          (p.pts >= 18 && ptsShare >= 0.30 && offenseShare >= 0.48 && gmSc >= 16) ||
          (gmSc >= 18.5 && gmScGap >= 8.5);

        if (!isMonster && !isCarry) return;

        let badgeLabel = isWinSide ? '★ Monster Night' : '★ Valiant Carry';
        let badgeCls = isWinSide ? 'gd-stamp-green' : 'gd-stamp-sienna';
        if (isTripleDouble) {
          badgeLabel = '★ Triple-Double';
          badgeCls = 'gd-stamp-purple';
        } else if (isCarry && isMonster) {
          badgeLabel = isWinSide ? '★ Carry Job • MVP' : '★ Solo Carry (In Loss)';
          badgeCls = isWinSide ? 'gd-stamp-green' : 'gd-stamp-sienna';
        } else if (isCarry) {
          badgeLabel = isWinSide ? '★ Carried the Load' : '★ Lone Bright Spot';
          badgeCls = isWinSide ? 'gd-stamp-blue' : 'gd-stamp-sienna';
        } else if (gmSc >= 27 || p.pts >= 32) {
          badgeLabel = '★ Nuclear Performance';
          badgeCls = 'gd-stamp-purple';
        }

        const gmScPctile = Math.max(1, Math.min(99, Math.round(normCdf((gmSc - 8.0) / 5.8) * 100)));
        const score = gmSc + (isCarry ? ptsShare * 18 : 0) + (isTripleDouble ? 8 : 0) + (isWinSide ? 2 : 0);

        qualified.push({
          side,
          player: p,
          teamName: teamNames[side],
          teamObj: teamObjs[side],
          isWinSide,
          ptsShare,
          offenseShare,
          gmSc,
          gmScPctile,
          badgeLabel,
          badgeCls,
          score
        });
      });
    });

    qualified.sort((a, b) => b.score - a.score);

    // Show up to 2 player poppers (preferring top performer from each side if both teams had one)
    const picked = [];
    const side0 = qualified.find((x) => x.side === 0);
    const side1 = qualified.find((x) => x.side === 1);
    if (side0 && side1) {
      picked.push(side0, side1);
    } else {
      picked.push(...qualified.slice(0, 2));
    }
    return picked;
  }

  function renderPlayerPopperCard(entry) {
    const { player: p, teamName, teamObj, isWinSide, ptsShare, gmSc, gmScPctile, badgeLabel, badgeCls } = entry;
    const pctPts = Math.round(ptsShare * 100);
    const barCol = isWinSide ? '#065f46' : '#9a3412';
    const fallbackLogo = teamObj?.logo ? esc(teamObj.logo) : '';
    const jerseyFallback = p.jersey ? `#${esc(p.jersey)}` : esc(String(p.fullName || p.name).slice(0, 2).toUpperCase());

    // Gracefully fall back from ESPN headshot -> team logo -> jersey badge on 404
    const onErrAttr = fallbackLogo
      ? `onerror="if(!this.dataset.fb){this.dataset.fb='1';this.className='gd-logo-fallback';this.src='${fallbackLogo}';}else{this.outerHTML='<span class=\\'gd-mono font-extrabold text-sm gd-muted\\'>${jerseyFallback}</span>';}"`
      : `onerror="this.outerHTML='<span class=\\'gd-mono font-extrabold text-sm gd-muted\\'>${jerseyFallback}</span>'"`;

    const portraitHtml = p.headshot
      ? `<img src="${esc(p.headshot)}" alt="${esc(p.fullName || p.name)}" loading="lazy" class="gd-headshot-img" ${onErrAttr} />`
      : (fallbackLogo
        ? `<img src="${fallbackLogo}" alt="${esc(teamName)}" class="gd-logo-fallback" />`
        : `<span class="gd-mono font-extrabold text-sm gd-muted">${jerseyFallback}</span>`);

    const statBits = [
      `<strong>${p.pts}</strong> PTS`,
      `<strong>${p.reb}</strong> REB`,
      `<strong>${p.ast}</strong> AST`
    ];
    if (p.stl >= 2) statBits.push(`<strong>${p.stl}</strong> STL`);
    if (p.blk >= 2) statBits.push(`<strong>${p.blk}</strong> BLK`);

    const splits = [
      `${esc(p.fgStr)} FG`,
      p.tpa > 0 ? `${esc(p.tpStr)} 3PT` : '',
      p.fta > 0 ? `${esc(p.ftStr)} FT` : '',
      p.tsPct != null ? `${p.tsPct.toFixed(1)}% TS` : ''
    ].filter(Boolean).join(' • ');

    return `
      <div class="gd-popper-card ${isWinSide ? 'gd-popper-win' : 'gd-popper-watch'} p-3 flex items-start gap-3 cursor-pointer"
           onmouseenter="window.CbbPlayerDossier?.showHoverTip(event, null, '${escJs(teamName)}', '${escJs(p.fullName || p.name)}', '${escJs(p.athleteId || '')}')"
           onmousemove="window.CbbPlayerDossier?.moveHoverTip(event)"
           onmouseleave="window.CbbPlayerDossier?.hideHoverTip()"
           onclick="const hit=window.CbbPlayerDossier?.findByTeamAndName('${escJs(teamName)}','${escJs(p.fullName || p.name)}','${escJs(p.athleteId || '')}'); if(hit){window.CbbPlayerDossier.hideHoverTip(); window.openPlayerDossier(hit.slug);}">

        <div class="flex-1 min-w-0 space-y-1.5">
          <div class="flex flex-wrap items-center justify-between gap-1.5">
            <div class="min-w-0">
              <div class="gd-headline font-black text-base leading-tight gd-ink truncate">
                ${esc(p.fullName || p.name)}
                ${p.jersey || p.pos ? `<span class="text-[10px] gd-mono font-bold gd-muted ml-1">${[p.pos, p.jersey ? '#' + p.jersey : ''].filter(Boolean).join(' ')}</span>` : ''}
              </div>
              <div class="text-[10px] gd-mono gd-muted uppercase tracking-wider">
                ${esc(teamName)} • ${p.min} MIN${p.usgPct != null ? ` • ${p.usgPct.toFixed(0)}% USG` : ''}
              </div>
            </div>
            <span class="gd-stamp ${badgeCls}">${esc(badgeLabel)}</span>
          </div>

          <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 gd-mono">
            <div class="text-xs sm:text-[13px] gd-ink">${statBits.join(' <span class="gd-muted">•</span> ')}</div>
            <div class="text-[10.5px] font-bold ${isWinSide ? 'gd-green' : 'gd-sienna'} shrink-0">
              ${pctPts}% of Team PTS • GmSc ${gmSc.toFixed(1)}
            </div>
          </div>

          <div class="text-[10px] gd-mono gd-sub">${splits}</div>

          <div class="space-y-0.5 pt-0.5">
            <div class="flex items-center justify-between text-[9.5px] gd-mono">
              <span class="gd-muted">Single-Game Dominance (Hollinger GmSc)</span>
              <span class="font-extrabold" style="color:${barCol};">${ordinal(gmScPctile)} Percentile</span>
            </div>
            <div class="gd-pct-track">
              <div class="gd-pct-fill" style="width:${gmScPctile}%; background-color:${barCol};"></div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function buildPreGamePoppers(tObj, oppObj) {
    if (!tObj) return [];
    const ranks = STATE.statRanks.get(String(tObj.team || '').toLowerCase()) || {};
    const totalN = STATE.raw?.teams?.length || 365;
    const sorted = POPPER_SPECS
      .filter((spec) => !spec.gameOnly && typeof tObj[spec.key] === 'number' && !isNaN(tObj[spec.key])
        && (spec.allowNegative || tObj[spec.key] > 0) && ranks[spec.key])
      .map((spec) => {
        const val = tObj[spec.key];
        const pctile = computeNationalPercentile(val, spec.key);
        return { spec, val, rk: ranks[spec.key], totalN, pctile };
      })
      .sort((a, b) => a.rk - b.rk);

    const picked = [];
    const usedFams = new Set();
    for (const row of sorted) {
      if (picked.length >= 3) break;
      if (usedFams.has(row.spec.family)) continue;
      picked.push(row);
      usedFams.add(row.spec.family);
    }
    return picked;
  }

  function fmtStat(val, specOrUnit) {
    if (typeof val !== 'number' || isNaN(val)) return '—';
    const isObj = specOrUnit && typeof specOrUnit === 'object';
    const unit = isObj ? (specOrUnit.unit || '') : (specOrUnit || '');
    const signed = isObj ? Boolean(specOrUnit.allowNegative) : false;
    const dec = isObj && typeof specOrUnit.decimals === 'number' ? specOrUnit.decimals : null;
    const prefix = signed && val > 0 ? '+' : '';
    if (unit === '%') return `${prefix}${val.toFixed(dec ?? 1)}%`;
    if (dec !== null) return `${prefix}${val.toFixed(dec)}`;
    return `${prefix}${Number.isInteger(val) ? val : val.toFixed(1)}`;
  }

  function renderPopperCard(item, isWinnerSide) {
    const { spec, gameVal, oppGameVal, seasonAvg, rawDelta, favorableDelta, seasonRk, totalN, gamePctile, isGameOnly } = item;
    const isAbove = rawDelta >= 0;
    const isGood = favorableDelta >= 0;
    const deltaSign = rawDelta >= 0 ? '+' : '';
    const deltaDec = isGameOnly ? 0 : (spec.decimals || 1);
    const deltaStr = `${deltaSign}${rawDelta.toFixed(deltaDec)}${spec.unit}`;
    const dirWord = isGameOnly
      ? 'VS OPP'
      : (Math.abs(rawDelta) < 0.05 ? 'ON AVG' : (isAbove ? 'ABOVE AVG' : 'BELOW AVG'));
    const badgeCls = isGood ? 'gd-stamp-green' : 'gd-stamp-red';
    const barCol = gamePctile >= 75 ? '#065f46' : (gamePctile <= 25 ? '#9f1239' : '#9a3412');
    const vsHtml = isGameOnly
      ? `vs <strong>${fmtStat(oppGameVal, spec)}</strong> opp`
      : `vs <strong>${fmtStat(seasonAvg, spec)}</strong> avg`;
    const rightMetaHtml = isGameOnly
      ? `D1 Game Avg: ${fmtStat(seasonAvg, { unit: spec.unit, decimals: 1 })}`
      : `Nat'l Avg: ${seasonRk ? '#' + seasonRk : '—'}<span class="gd-muted font-normal">/${totalN}</span>`;

    return `
      <div class="gd-popper-card ${isWinnerSide ? 'gd-popper-win' : 'gd-popper-loss'} p-2.5 space-y-1.5">
        <div class="flex items-center justify-between gap-2">
          <span class="text-[10.5px] gd-mono font-extrabold uppercase gd-ink truncate">${esc(spec.label)}</span>
          <span class="gd-stamp ${badgeCls}">${isAbove ? '▲' : '▼'} ${deltaStr} ${dirWord}</span>
        </div>

        <div class="flex items-baseline justify-between gap-2 gd-mono">
          <div class="flex items-baseline gap-2">
            <span class="text-xl font-extrabold ${isGood ? 'gd-green' : 'gd-red'}">${fmtStat(gameVal, spec)}</span>
            <span class="text-[10.5px] gd-sub">${vsHtml}</span>
          </div>
          <span class="text-[10.5px] font-bold gd-ink shrink-0">
            ${rightMetaHtml}
          </span>
        </div>

        <div class="space-y-1">
          <div class="flex items-center justify-between text-[10px] gd-mono">
            <span class="gd-muted">Game Performance Percentile (vs D1)</span>
            <span class="font-extrabold" style="color:${barCol};">${ordinal(gamePctile)} Percentile</span>
          </div>
          <div class="gd-pct-track">
            <div class="gd-pct-fill" style="width:${gamePctile}%; background-color:${barCol};"></div>
          </div>
        </div>
      </div>
    `;
  }

  // -------------------------------------------------------------------------
  // 5. TEAM STAT SHEET & PLAYER BOX SCORE (BASIC / ADVANCED TOGGLE)
  // -------------------------------------------------------------------------

  function buildProjectedMatchupStats(game, t1Obj, t2Obj) {
  if (!t1Obj || !t2Obj) return null;

  const leadModel = window.CbbModels
    ? window.CbbModels.getBestRecentModel(STATE.raw?.games || []).name
    : 'Live Morey Z';

  // Exact 250k-sim box averages are tracked for Live Morey Z in batch_sim.py
  if (leadModel === 'Live Morey Z' && game.proj_stats && Array.isArray(game.proj_stats) && game.proj_stats.length === 2) {
    return { sourceLabel: 'Live Morey Z (7d Lead) • 250,000-Sim Averages', stats: game.proj_stats };
  }

  let ps1 = null, ps2 = null, modelLabel = 'Matchup Model';
  if (game.m && Object.keys(game.m).length > 0) {
    const primary = window.CbbModels
      ? window.CbbModels.getPrimary(game, leadModel)
      : { modelName: 'Live Morey Z', data: game.m['Live Morey Z'] };
    if (primary.data && typeof primary.data[2] === 'number' && typeof primary.data[3] === 'number') {
      ps1 = primary.data[2];
      ps2 = primary.data[3];
      modelLabel = `${primary.modelName} (7d Lead)`;
    }
  }

    const pace = Number((((num(t1Obj.live_tempo, 68.5) + num(t2Obj.live_tempo, 68.5)) / 2)).toFixed(1));
    if (ps1 === null || ps2 === null) {
      const d1O = STATE.statDist.get('ppg')?.mean ? (STATE.statDist.get('ppg').mean / 0.69) : 106.5;
      ps1 = Math.round(((num(t1Obj.live_ortg, d1O) + num(t2Obj.live_drtg, d1O) - d1O) / 100) * pace);
      ps2 = Math.round(((num(t2Obj.live_ortg, d1O) + num(t1Obj.live_drtg, d1O) - d1O) / 100) * pace);
    }

    const d1Efg = STATE.statDist.get('efg_pct')?.mean || 52.0;
    const d1Tov = STATE.statDist.get('tov_pct')?.mean || 15.1;
    const d1Orb = STATE.statDist.get('orb_pct')?.mean || 33.0;
    const d1Ftr = STATE.statDist.get('ftr')?.mean || 35.8;

    const projectSide = (off, def, projPts, oppProjPts) => {
      const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
      const efg = clamp(num(off.efg_pct, d1Efg) + num(def.opp_efg_pct, d1Efg) - d1Efg, 35, 68);
      const tovPct = clamp(num(off.tov_pct, d1Tov) + num(def.opp_tov_pct, d1Tov) - d1Tov, 7, 28);
      const orbPct = clamp(num(off.orb_pct, d1Orb) + num(def.opp_orb_pct, d1Orb) - d1Orb, 14, 50);
      const ftr = clamp(num(off.ftr, d1Ftr) + num(def.opp_ftr, d1Ftr) - d1Ftr, 12, 65);

      const tov = pace * (tovPct / 100);
      const ftPct = clamp(num(off.ft_pct, 71), 50, 88) / 100;
      const twoPct = clamp(num(off.two_pct, 52), 35, 72) / 100;
      const threePct = clamp(num(off.three_pct, 33.5), 22, 46) / 100;
      const fgBase = clamp(num(off.fg_pct, 45), 34, 58) / 100;
      const threePar = clamp((2 * Math.max(0.02, (num(off.efg_pct, 52) - num(off.fg_pct, 45)) / 100)) / Math.max(0.20, threePct), 0.18, 0.55);

      const ptsPerFgaRaw = 2 * (efg / 100) + (ftr / 100) * ftPct;
      const estFga = clamp((pace - tov) / (1 - (orbPct / 100) * (1 - fgBase) + 0.44 * (ftr / 100)), 42, 78);
      const ratio = projPts / Math.max(40, estFga * ptsPerFgaRaw);

      const fga = Math.round(estFga * Math.pow(ratio, 0.35));
      const fta = Math.max(4, Math.round(fga * (ftr / 100)));
      let ftm = Math.min(fta, Math.round(fta * ftPct));
      const tpa = Math.max(6, Math.round(fga * threePar));
      const twoPa = Math.max(10, fga - tpa);

      const remPts = Math.max(20, Math.round(projPts) - ftm);
      const shotScale = remPts / Math.max(10, 2 * twoPa * twoPct + 3 * tpa * threePct);
      const tpm = Math.min(tpa, Math.max(1, Math.round(tpa * threePct * shotScale)));
      const twoPm = Math.min(twoPa, Math.max(1, Math.round((remPts - 3 * tpm) / 2)));
      const fgm = twoPm + tpm;

      // Reconcile ±1 rounding drift into FTM so 2*2PM + 3*3PM + FTM equals projected PTS
      const ptsDiff = Math.round(projPts) - (2 * twoPm + 3 * tpm + ftm);
      if (Math.abs(ptsDiff) <= 2 && ftm + ptsDiff >= 0 && ftm + ptsDiff <= fta) ftm += ptsDiff;
      const pts = 2 * twoPm + 3 * tpm + ftm;

      const misses = Math.max(1, fga - fgm);
      const orb = Math.round(misses * (orbPct / 100));
      const paceScale = pace / Math.max(58, num(off.live_tempo, pace));
      const ast = Math.round(num(off.ast, 14) * paceScale);
      const stl = Math.round(num(off.stl, 6.5) * paceScale);
      const blk = Math.round(num(off.blk, 3.5) * paceScale);

      const efgFinal = ((fgm + 0.5 * tpm) / fga) * 100;
      const tsPct = (pts / (2 * (fga + 0.44 * fta))) * 100;

      return {
        pts, fgm, fga, fgPct: (fgm / fga) * 100,
        twoPm, twoPa, twoPct: (twoPm / twoPa) * 100,
        tpm, tpa, threePct: (tpm / tpa) * 100,
        ftm, fta, ftPct: (ftm / fta) * 100,
        orb, drb: 0, trb: 0, ast, stl, blk, tov: Math.round(tov),
        efgPct: efgFinal, tsPct, tovPct, orbPct, ftr: (fta / fga) * 100,
        astPct: (ast / Math.max(1, fgm)) * 100, threePAr: (tpa / fga) * 100,
        ortg: (pts / pace) * 100, drtg: (oppProjPts / pace) * 100, pace
      };
    };

    const p1 = projectSide(t1Obj, t2Obj, ps1, ps2);
    const p2 = projectSide(t2Obj, t1Obj, ps2, ps1);
    p1.drb = Math.max(10, (p2.fga - p2.fgm) - p2.orb);
    p2.drb = Math.max(10, (p1.fga - p1.fgm) - p1.orb);
    p1.trb = p1.orb + p1.drb;
    p2.trb = p2.orb + p2.drb;

    return { sourceLabel: `${modelLabel} Projected Box Score`, stats: [p1, p2] };
  }

  function renderTeamStatSheetHtml(ctx) {
    const { game, parsed, t1Obj, t2Obj } = ctx;
    const isAdv = STATE.statMode === 'advanced';
    const hasLiveBox = Boolean(parsed && parsed.teamStats);

    // Pre-game: show simulation-projected matchup box score (falls back cleanly if team missing)
    if (!hasLiveBox) {
      const proj = buildProjectedMatchupStats(game, t1Obj, t2Obj);
      if (!proj) {
        return `<div class="gd-box p-4 text-center text-xs gd-mono gd-muted">Box score stats will populate automatically once tipoff begins.</div>`;
      }
      const [a, b] = proj.stats;
      const avgNote = (tObj, key, unit = '') => {
        if (!tObj || typeof tObj[key] !== 'number' || tObj[key] <= 0) return '';
        return ` <span class="text-[9.5px] gd-muted font-normal">(avg ${tObj[key].toFixed(1)}${unit})</span>`;
      };

      const rows = isAdv
        ? [
            ['Proj. Off. Rating (ORtg)', a.ortg.toFixed(1), b.ortg.toFixed(1), 'desc'],
            ['Proj. Def. Rating (DRtg)', a.drtg.toFixed(1), b.drtg.toFixed(1), 'asc'],
            ['Proj. Possessions (Pace)', a.pace.toFixed(1), b.pace.toFixed(1), null],
            ['Proj. eFG%', `${a.efgPct.toFixed(1)}%${avgNote(t1Obj, 'efg_pct', '%')}`, `${b.efgPct.toFixed(1)}%${avgNote(t2Obj, 'efg_pct', '%')}`, 'desc', a.efgPct, b.efgPct],
            ['Proj. True Shooting % (TS%)', `${a.tsPct.toFixed(1)}%`, `${b.tsPct.toFixed(1)}%`, 'desc', a.tsPct, b.tsPct],
            ['Proj. Turnover Rate (TOV%)', `${a.tovPct.toFixed(1)}%${avgNote(t1Obj, 'tov_pct', '%')}`, `${b.tovPct.toFixed(1)}%${avgNote(t2Obj, 'tov_pct', '%')}`, 'asc', a.tovPct, b.tovPct],
            ['Proj. Off. Rebound % (ORB%)', `${a.orbPct.toFixed(1)}%${avgNote(t1Obj, 'orb_pct', '%')}`, `${b.orbPct.toFixed(1)}%${avgNote(t2Obj, 'orb_pct', '%')}`, 'desc', a.orbPct, b.orbPct],
            ['Proj. Free Throw Rate (FTr)', `${a.ftr.toFixed(1)}%${avgNote(t1Obj, 'ftr', '%')}`, `${b.ftr.toFixed(1)}%${avgNote(t2Obj, 'ftr', '%')}`, 'desc', a.ftr, b.ftr],
            ...(a.astPct != null ? [['Proj. Assist Rate (AST%)', `${a.astPct.toFixed(1)}%`, `${b.astPct.toFixed(1)}%`, 'desc', a.astPct, b.astPct]] : []),
            ['Proj. 3-Point Attempt Rate', `${a.threePAr.toFixed(1)}%`, `${b.threePAr.toFixed(1)}%`, null]
          ]
        : [
            ['Projected Points', `${a.pts}`, `${b.pts}`, 'desc', a.pts, b.pts],
            ['Field Goals', `${a.fgm}-${a.fga} (${a.fgPct.toFixed(1)}%)`, `${b.fgm}-${b.fga} (${b.fgPct.toFixed(1)}%)`, 'desc', a.fgPct, b.fgPct],
            ['2-Point FGs', `${a.twoPm}-${a.twoPa} (${a.twoPct.toFixed(1)}%)`, `${b.twoPm}-${b.twoPa} (${b.twoPct.toFixed(1)}%)`, 'desc', a.twoPct, b.twoPct],
            ['3-Point FGs', `${a.tpm}-${a.tpa} (${a.threePct.toFixed(1)}%)`, `${b.tpm}-${b.tpa} (${b.threePct.toFixed(1)}%)`, 'desc', a.threePct, b.threePct],
            ['Free Throws', `${a.ftm}-${a.fta} (${a.ftPct.toFixed(1)}%)`, `${b.ftm}-${b.fta} (${b.ftPct.toFixed(1)}%)`, 'desc', a.ftPct, b.ftPct],
            ['Rebounds (ORB / DRB)', `${a.trb} (${a.orb} / ${a.drb})`, `${b.trb} (${b.orb} / ${b.drb})`, 'desc', a.trb, b.trb],
            ...(a.ast != null ? [['Assists', `${a.ast}`, `${b.ast}`, 'desc', a.ast, b.ast]] : []),
            ...(a.stl != null ? [['Steals / Blocks', `${a.stl} / ${a.blk}`, `${b.stl} / ${b.blk}`, null]] : []),
            ['Turnovers', `${a.tov}`, `${b.tov}`, 'asc', a.tov, b.tov],
            ...(a.pf != null ? [['Personal Fouls', `${a.pf}`, `${b.pf}`, 'asc', a.pf, b.pf]] : [])
          ];

      const caption = isAdv
        ? `${proj.sourceLabel} • Advanced`
        : `${proj.sourceLabel} • Basic`;
      return buildComparisonTableHtml(game.t1, game.t2, rows, caption);
    }

    const [a, b] = parsed.teamStats;
    const avgNote = (tObj, key, unit = '') => {
      if (!tObj || typeof tObj[key] !== 'number' || tObj[key] <= 0) return '';
      return ` <span class="text-[9.5px] gd-muted font-normal">(avg ${tObj[key].toFixed(1)}${unit})</span>`;
    };

    const rows = isAdv
      ? [
          ['Game Off. Rating (ORtg)', a.ortg.toFixed(1), b.ortg.toFixed(1), 'desc'],
          ['Game Def. Rating (DRtg)', a.drtg.toFixed(1), b.drtg.toFixed(1), 'asc'],
          ['Est. Possessions (Pace)', a.pace.toFixed(1), b.pace.toFixed(1), null],
          ['Effective FG% (eFG%)', `${a.efgPct.toFixed(1)}%${avgNote(t1Obj, 'efg_pct', '%')}`, `${b.efgPct.toFixed(1)}%${avgNote(t2Obj, 'efg_pct', '%')}`, 'desc', a.efgPct, b.efgPct],
          ['True Shooting % (TS%)', `${a.tsPct.toFixed(1)}%`, `${b.tsPct.toFixed(1)}%`, 'desc', a.tsPct, b.tsPct],
          ['Turnover Rate (TOV%)', `${a.tovPct.toFixed(1)}%${avgNote(t1Obj, 'tov_pct', '%')}`, `${b.tovPct.toFixed(1)}%${avgNote(t2Obj, 'tov_pct', '%')}`, 'asc', a.tovPct, b.tovPct],
          ['Off. Rebound % (ORB%)', `${a.orbPct.toFixed(1)}%${avgNote(t1Obj, 'orb_pct', '%')}`, `${b.orbPct.toFixed(1)}%${avgNote(t2Obj, 'orb_pct', '%')}`, 'desc', a.orbPct, b.orbPct],
          ['Free Throw Rate (FTr)', `${a.ftr.toFixed(1)}%${avgNote(t1Obj, 'ftr', '%')}`, `${b.ftr.toFixed(1)}%${avgNote(t2Obj, 'ftr', '%')}`, 'desc', a.ftr, b.ftr],
          ['Assist Rate (AST%)', `${a.astPct.toFixed(1)}%`, `${b.astPct.toFixed(1)}%`, 'desc', a.astPct, b.astPct],
          ['3-Point Attempt Rate (3PAr)', `${a.threePAr.toFixed(1)}%`, `${b.threePAr.toFixed(1)}%`, null]
        ]
      : [
          ['Points', `${a.pts}`, `${b.pts}`, 'desc', a.pts, b.pts],
          ['Field Goals', `${a.fgm}-${a.fga} (${a.fgPct.toFixed(1)}%)`, `${b.fgm}-${b.fga} (${b.fgPct.toFixed(1)}%)`, 'desc', a.fgPct, b.fgPct],
          ['2-Point FGs', `${a.twoPm}-${a.twoPa} (${a.twoPct.toFixed(1)}%)`, `${b.twoPm}-${b.twoPa} (${b.twoPct.toFixed(1)}%)`, 'desc', a.twoPct, b.twoPct],
          ['3-Point FGs', `${a.tpm}-${a.tpa} (${a.threePct.toFixed(1)}%)`, `${b.tpm}-${b.tpa} (${b.threePct.toFixed(1)}%)`, 'desc', a.threePct, b.threePct],
          ['Free Throws', `${a.ftm}-${a.fta} (${a.ftPct.toFixed(1)}%)`, `${b.ftm}-${b.fta} (${b.ftPct.toFixed(1)}%)`, 'desc', a.ftPct, b.ftPct],
          ['Rebounds (ORB / DRB)', `${a.trb} (${a.orb} / ${a.drb})`, `${b.trb} (${b.orb} / ${b.drb})`, 'desc', a.trb, b.trb],
          ['Assists', `${a.ast}`, `${b.ast}`, 'desc', a.ast, b.ast],
          ['Steals', `${a.stl}`, `${b.stl}`, 'desc', a.stl, b.stl],
          ['Blocks', `${a.blk}`, `${b.blk}`, 'desc', a.blk, b.blk],
          ['Turnovers', `${a.tov}`, `${b.tov}`, 'asc', a.tov, b.tov],
          ['Personal Fouls', `${a.pf}`, `${b.pf}`, 'asc', a.pf, b.pf],
          ...(a.paintPts != null ? [['Points in Paint', `${a.paintPts}`, `${b.paintPts ?? '—'}`, 'desc', a.paintPts, b.paintPts]] : []),
          ...(a.fastBreakPts != null ? [['Fast Break Points', `${a.fastBreakPts}`, `${b.fastBreakPts ?? '—'}`, 'desc', a.fastBreakPts, b.fastBreakPts]] : []),
          ...(a.tovPts != null ? [['Points off Turnovers', `${a.tovPts}`, `${b.tovPts ?? '—'}`, 'desc', a.tovPts, b.tovPts]] : []),
          ...(a.secondChancePts != null ? [['Second-Chance Points', `${a.secondChancePts}`, `${b.secondChancePts ?? '—'}`, 'desc', a.secondChancePts, b.secondChancePts]] : []),
          ...(a.benchPts != null ? [['Bench Points', `${a.benchPts}`, `${b.benchPts ?? '—'}`, 'desc', a.benchPts, b.benchPts]] : [])
        ];

    return buildComparisonTableHtml(game.t1, game.t2, rows, isAdv ? 'Team Advanced Stat Sheet' : 'Team Basic Stat Sheet');
  }

  function buildComparisonTableHtml(t1Name, t2Name, rows, caption) {
    return `
      <div class="gd-box overflow-x-auto">
        <table class="gd-table">
          <thead>
            <tr>
              <th class="text-left">${esc(caption)}</th>
              <th class="text-right">${esc(t1Name)}</th>
              <th class="text-right">${esc(t2Name)}</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((r) => {
              const [label, v1Html, v2Html, dir, n1, n2] = r;
              const valA = n1 !== undefined ? n1 : parseFloat(String(v1Html).replace(/[^0-9.-]/g, ''));
              const valB = n2 !== undefined ? n2 : parseFloat(String(v2Html).replace(/[^0-9.-]/g, ''));
              let c1 = '', c2 = '';
              if (dir && !isNaN(valA) && !isNaN(valB) && valA !== valB) {
                const aWins = dir === 'desc' ? valA > valB : valA < valB;
                c1 = aWins ? 'font-extrabold gd-green' : 'gd-sub';
                c2 = !aWins ? 'font-extrabold gd-green' : 'gd-sub';
              }
              return `
                <tr>
                  <td class="font-semibold gd-sub">${esc(label)}</td>
                  <td class="text-right gd-mono ${c1}">${v1Html}</td>
                  <td class="text-right gd-mono ${c2}">${v2Html}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function renderPlayerBoxScoreHtml(ctx) {
    const { game, parsed } = ctx;
    if (!parsed || !parsed.players || (!parsed.players[0].length && !parsed.players[1].length)) {
      return '';
    }

    const side = STATE.activeBoxSide;
    const boxTeamName = side === 0 ? game.t1 : game.t2;
    const rows = parsed.players[side] || [];
    const teamSt = parsed.teamStats ? parsed.teamStats[side] : null;
    const isAdv = STATE.statMode === 'advanced';
    const starters = rows.filter((r) => r.starter);
    const bench = rows.filter((r) => !r.starter);

    const fmtPct = (v) => (v === null || isNaN(v) ? '—' : `${v.toFixed(1)}%`);

    const renderPlayerRow = (p) => {
      const tipAttrs = `
        onmouseenter="window.CbbPlayerDossier?.showHoverTip(event, null, '${escJs(boxTeamName)}', '${escJs(p.fullName || p.name)}', '${escJs(p.athleteId || '')}')"
        onmousemove="window.CbbPlayerDossier?.moveHoverTip(event)"
        onmouseleave="window.CbbPlayerDossier?.hideHoverTip()"
        onclick="const hit=window.CbbPlayerDossier?.findByTeamAndName('${escJs(boxTeamName)}','${escJs(p.fullName || p.name)}','${escJs(p.athleteId || '')}'); if(hit){window.CbbPlayerDossier.hideHoverTip(); window.openPlayerDossier(hit.slug);}"
        class="cursor-pointer"
      `;
      const nameCell = `
        <td class="whitespace-nowrap">
          <span class="font-bold gd-ink">${esc(p.name)}</span>
          ${p.pos ? `<span class="text-[9.5px] gd-mono gd-muted ml-1">${esc(p.pos)}</span>` : ''}
        </td>`;
      if (isAdv) {
        return `
          <tr ${tipAttrs}>
            ${nameCell}
            <td class="text-right gd-mono">${p.min}</td>
            <td class="text-right gd-mono font-bold">${p.pts}</td>
            <td class="text-right gd-mono">${fmtPct(p.efgPct)}</td>
            <td class="text-right gd-mono">${fmtPct(p.tsPct)}</td>
            <td class="text-right gd-mono">${fmtPct(p.usgPct)}</td>
            <td class="text-right gd-mono">${fmtPct(p.tovPct)}</td>
            <td class="text-right gd-mono">${fmtPct(p.ftr)}</td>
            <td class="text-right gd-mono">${fmtPct(p.threePAr)}</td>
            <td class="text-right gd-mono font-bold ${p.gmSc >= 15 ? 'gd-green' : (p.gmSc < 0 ? 'gd-red' : '')}">${p.gmSc.toFixed(1)}</td>
          </tr>`;
      }
      return `
        <tr ${tipAttrs}>
          ${nameCell}
          <td class="text-right gd-mono">${p.min}</td>
          <td class="text-right gd-mono font-extrabold">${p.pts}</td>
          <td class="text-right gd-mono whitespace-nowrap">${esc(p.fgStr)}</td>
          <td class="text-right gd-mono whitespace-nowrap">${esc(p.tpStr)}</td>
          <td class="text-right gd-mono whitespace-nowrap">${esc(p.ftStr)}</td>
          <td class="text-right gd-mono">${p.reb}</td>
          <td class="text-right gd-mono">${p.oreb}</td>
          <td class="text-right gd-mono">${p.ast}</td>
          <td class="text-right gd-mono">${p.stl}</td>
          <td class="text-right gd-mono">${p.blk}</td>
          <td class="text-right gd-mono">${p.tov}</td>
          <td class="text-right gd-mono">${p.pf}</td>
        </tr>`;
    };

    const headCols = isAdv
      ? ['Player', 'MIN', 'PTS', 'eFG%', 'TS%', 'USG%', 'TOV%', 'FTr', '3PAr', 'GmSc']
      : ['Player', 'MIN', 'PTS', 'FG', '3PT', 'FT', 'REB', 'ORB', 'AST', 'STL', 'BLK', 'TO', 'PF'];

    const totalsRow = teamSt
      ? (isAdv
        ? `<tr class="gd-totals-row">
            <td>TEAM TOTALS</td>
            <td class="text-right gd-mono">—</td>
            <td class="text-right gd-mono">${teamSt.pts}</td>
            <td class="text-right gd-mono">${teamSt.efgPct.toFixed(1)}%</td>
            <td class="text-right gd-mono">${teamSt.tsPct.toFixed(1)}%</td>
            <td class="text-right gd-mono">100%</td>
            <td class="text-right gd-mono">${teamSt.tovPct.toFixed(1)}%</td>
            <td class="text-right gd-mono">${teamSt.ftr.toFixed(1)}%</td>
            <td class="text-right gd-mono">${teamSt.threePAr.toFixed(1)}%</td>
            <td class="text-right gd-mono">ORtg ${teamSt.ortg.toFixed(1)}</td>
          </tr>`
        : `<tr class="gd-totals-row">
            <td>TEAM TOTALS</td>
            <td class="text-right gd-mono">—</td>
            <td class="text-right gd-mono">${teamSt.pts}</td>
            <td class="text-right gd-mono">${teamSt.fgm}-${teamSt.fga}</td>
            <td class="text-right gd-mono">${teamSt.tpm}-${teamSt.tpa}</td>
            <td class="text-right gd-mono">${teamSt.ftm}-${teamSt.fta}</td>
            <td class="text-right gd-mono">${teamSt.trb}</td>
            <td class="text-right gd-mono">${teamSt.orb}</td>
            <td class="text-right gd-mono">${teamSt.ast}</td>
            <td class="text-right gd-mono">${teamSt.stl}</td>
            <td class="text-right gd-mono">${teamSt.blk}</td>
            <td class="text-right gd-mono">${teamSt.tov}</td>
            <td class="text-right gd-mono">${teamSt.pf}</td>
          </tr>`)
      : '';

    return `
      <div class="space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="text-[10px] gd-mono font-extrabold uppercase tracking-[0.14em] gd-sienna">
            Player Box Score (${isAdv ? 'Advanced' : 'Basic'})
          </div>
          <div class="gd-seg">
            <button type="button" onclick="window.CbbGameDossier.setBoxSide(0)" class="gd-seg-btn ${side === 0 ? 'gd-seg-active' : 'gd-seg-inactive'}">${esc(game.t1)}</button>
            <button type="button" onclick="window.CbbGameDossier.setBoxSide(1)" class="gd-seg-btn ${side === 1 ? 'gd-seg-active' : 'gd-seg-inactive'}">${esc(game.t2)}</button>
          </div>
        </div>

        <div class="gd-box overflow-x-auto">
          <table class="gd-table">
            <thead>
              <tr>
                ${headCols.map((c, i) => `<th class="${i === 0 ? 'text-left' : 'text-right'}">${c}</th>`).join('')}
              </tr>
            </thead>
            <tbody>
              ${starters.length ? `<tr class="gd-subhead-row"><td colspan="${headCols.length}">Starters</td></tr>${starters.map(renderPlayerRow).join('')}` : ''}
              ${bench.length ? `<tr class="gd-subhead-row"><td colspan="${headCols.length}">Bench</td></tr>${bench.map(renderPlayerRow).join('')}` : ''}
              ${totalsRow}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  // -------------------------------------------------------------------------
  // 6. FULL MODAL RENDERER
  // -------------------------------------------------------------------------
  function gradeStampCls(acc) {
    const a = String(acc || '').toUpperCase();
    if (a === 'SUPER ALL') return 'gd-stamp-purple';
    if (a === 'ALL') return 'gd-stamp-green';
    if (a === 'TEAM AND DIFF') return 'gd-stamp-blue';
    if (a === 'TEAM') return 'gd-stamp-green';
    if (a === 'TOTAL') return 'gd-stamp-amber';
    if (a === 'WRONG') return 'gd-stamp-red';
    return 'gd-stamp-muted';
  }

  function renderModalContent() {
    const ctx = STATE.activeContext;
    if (!ctx) return;
    const { game, parsed, t1Obj, t2Obj, loadingEspn } = ctx;
    const leadModel = window.CbbModels ? window.CbbModels.getBestRecentModel(STATE.raw?.games || []).name : 'Live Morey Z';
    const lock = window.CbbModels ? window.CbbModels.getConsensusLock(game) : null;
    const s1 = parsed?.s1 ?? game.s1;
    const s2 = parsed?.s2 ?? game.s2;
    // In renderModalContent():
    const hasScores = typeof s1 === 'number' && !isNaN(s1) && typeof s2 === 'number' && !isNaN(s2) && !(s1 === 0 && s2 === 0);
    const isFinal = Boolean(parsed?.isFinal || game.completed);
    const isLive = Boolean(parsed?.isLive);
    const t1Won = hasScores && s1 > s2;
    const t2Won = hasScores && s2 > s1;

    const metaEl = document.getElementById('gd-meta-right');
    if (metaEl) {
      const statusTxt = isFinal ? 'FINAL' : (isLive ? `● LIVE ${parsed?.statusDetail || ''}` : (game.timeLabel || parsed?.statusDetail || 'SCHEDULED'));
      const tvChannel = parsed?.channel || game.channel || game.tv || '';
      const tvBadge = (tvChannel && window.CbbTv)
        ? window.CbbTv.renderBadges(tvChannel, {
            eventId: game.espnEventId || '',
            watchUrl: game.watch_url || parsed?.watchUrl || game.watchUrl || ''
          })
        : esc(tvChannel);
      metaEl.innerHTML = `<span class="inline-flex items-center gap-1.5">${esc(formatPrettyDate(game.d))} • ${esc(statusTxt)}${tvBadge ? ` • ${tvBadge}` : ''}</span>`;
    }

    const logoUrl = (obj) => (window.CbbMarks ? window.CbbMarks.getLogo(obj) : obj?.logo) || '';
    const logoTag = (obj) => logoUrl(obj)
      ? `<span class="w-10 h-10 p-1 border border-[#1f1b17]/25 bg-[#faf6ec] inline-flex items-center justify-center shrink-0"><img src="${esc(logoUrl(obj))}" alt="" class="w-full h-full object-contain" /></span>`
      : '';

    const openTeam = (name) => `window.CbbGameDossier.close(); if (window.openTeamModalByName) window.openTeamModalByName('${escJs(name)}');`;

    // Header scoreboard + period line score
    const ls1 = parsed?.linescores?.[0] || [];
    const ls2 = parsed?.linescores?.[1] || [];
    const periodCount = Math.max(ls1.length, ls2.length);
    const periodLabels = Array.from({ length: periodCount }, (_, i) => (i === 0 ? '1H' : (i === 1 ? '2H' : `OT${i - 1}`)));

    document.getElementById('gd-header-body').innerHTML = `
      <div class="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
        <div class="md:col-span-5 flex items-center justify-between gap-2.5">
          <div onclick="${openTeam(game.t1)}" class="flex items-center gap-2.5 min-w-0 cursor-pointer hover:underline">
            ${logoTag(t1Obj)}
            <div class="min-w-0">
              <div class="text-[10px] gd-mono gd-muted">${t1Obj ? `AV #${t1Obj.av_rk} • ${esc(t1Obj.conf_short)} (${t1Obj.w}-${t1Obj.l})` : 'Away'}</div>
              ${window.CbbMarks ? window.CbbMarks.renderScriptHtml(t1Obj, { height: 22, align: 'left', extraClass: 'my-0.5' }) : ''}
              <div class="gd-headline font-black text-lg sm:text-xl leading-tight truncate ${t1Won ? 'gd-ink' : (t2Won ? 'gd-sub' : 'gd-ink')}">${esc(game.t1)}</div>
            </div>
          </div>
          <div class="gd-mono text-2xl sm:text-3xl font-extrabold ${t1Won ? 'gd-green' : 'gd-sub'} shrink-0">
            ${hasScores ? s1 : '—'}
          </div>
        </div>

        <div class="md:col-span-2 text-center gd-mono">
          <span class="gd-stamp ${isFinal ? 'gd-stamp-green' : (isLive ? 'gd-stamp-red' : 'gd-stamp-sienna')}">
            ${isFinal ? 'FINAL' : (isLive ? '● LIVE' : 'UPCOMING')}
          </span>
          ${hasScores ? `<div class="text-[10px] gd-muted mt-1">Margin ${Math.abs(s1 - s2)} • Tot ${s1 + s2}</div>` : ''}
        </div>

        <div class="md:col-span-5 flex items-center justify-between gap-2.5 md:flex-row-reverse">
          <div onclick="${openTeam(game.t2)}" class="flex items-center gap-2.5 min-w-0 cursor-pointer hover:underline md:flex-row-reverse md:text-right">
            ${logoTag(t2Obj)}
            <div class="min-w-0">
              <div class="text-[10px] gd-mono gd-muted">${t2Obj ? `AV #${t2Obj.av_rk} • ${esc(t2Obj.conf_short)} (${t2Obj.w}-${t2Obj.l})` : 'Home'}</div>
              ${window.CbbMarks ? window.CbbMarks.renderScriptHtml(t2Obj, { height: 22, align: 'right', extraClass: 'my-0.5' }) : ''}
              <div class="gd-headline font-black text-lg sm:text-xl leading-tight truncate ${t2Won ? 'gd-ink' : (t1Won ? 'gd-sub' : 'gd-ink')}">${esc(game.t2)}</div>
            </div>
          </div>
          <div class="gd-mono text-2xl sm:text-3xl font-extrabold ${t2Won ? 'gd-green' : 'gd-sub'} shrink-0">
            ${hasScores ? s2 : '—'}
          </div>
        </div>
      </div>

      ${(periodCount > 0 || parsed?.venue) ? `
        <div class="mt-3 pt-2.5 border-t border-[#1f1b17]/20 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 text-[10.5px] gd-mono">
          <div class="gd-muted leading-snug">
            ${esc(parsed?.venue || '')}${parsed?.attendance ? ` • Att: ${Number(parsed.attendance).toLocaleString()}` : ''}
          </div>
          ${periodCount > 0 ? `
            <div class="overflow-x-auto shrink-0">
              <table class="gd-linescore">
                <thead>
                  <tr>
                    <th class="text-left" style="min-width:130px;">Team</th>
                    ${periodLabels.map((lbl) => `<th class="text-right">${lbl}</th>`).join('')}
                    <th class="text-right gd-ls-tot">T</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td class="${t1Won ? 'font-extrabold gd-ink' : 'gd-sub'} whitespace-nowrap">
                      <span class="inline-flex items-center gap-1.5">
                        ${logoUrl(t1Obj) ? `<img src="${esc(t1Obj.logo)}" alt="" class="w-3.5 h-3.5 object-contain shrink-0" />` : ''}
                        <span>${esc(game.t1)}</span>
                      </span>
                    </td>
                    ${periodLabels.map((_, idx) => `<td class="text-right">${esc(ls1[idx] ?? '—')}</td>`).join('')}
                    <td class="text-right gd-ls-tot ${t1Won ? 'gd-green' : 'gd-ink'}">${hasScores ? s1 : '—'}</td>
                  </tr>
                  <tr>
                    <td class="${t2Won ? 'font-extrabold gd-ink' : 'gd-sub'} whitespace-nowrap">
                      <span class="inline-flex items-center gap-1.5">
                        ${logoUrl(t2Obj) ? `<img src="${esc(t2Obj.logo)}" alt="" class="w-3.5 h-3.5 object-contain shrink-0" />` : ''}
                        <span>${esc(game.t2)}</span>
                      </span>
                    </td>
                    ${periodLabels.map((_, idx) => `<td class="text-right">${esc(ls2[idx] ?? '—')}</td>`).join('')}
                    <td class="text-right gd-ls-tot ${t2Won ? 'gd-green' : 'gd-ink'}">${hasScores ? s2 : '—'}</td>
                  </tr>
                </tbody>
              </table>
            </div>` : ''}
        </div>
      ` : ''}
    `;

    // 6-Model Predictions Strip (if present in data.json)
    const modelsStrip = game.m && Object.keys(game.m).length > 0 ? `
      <section class="space-y-2 gd-rule-b pb-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-[10px] gd-mono font-extrabold uppercase tracking-[0.14em] gd-sienna">The Consensus • 6-Model Projection Ledger</span>
          <div class="flex items-center gap-2">
            <span class="text-[10px] gd-mono gd-muted">Pre-Tip Win Probabilities &amp; Grades</span>
            ${lock?.isLock ? `<span class="gd-stamp" style="background:#181512;color:#f3ede0;border:1px solid #181512;">6/6 Lock: ${esc(lock.pickTeam)}</span>` : ''}
          </div>
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          ${MODEL_NAMES.map((mName) => {
            const md = game.m[mName];
            if (!md) return '';
            const [wp1, wp2, ps1, ps2, accOrPick, cert] = md;
            const pickTeam = wp1 >= wp2 ? game.t1 : game.t2;
            const pickWp = Math.max(wp1, wp2);
            const col = MODEL_COLORS[mName];
            return `
              <div class="gd-box p-2 space-y-1">
                <div class="flex items-center justify-between gap-1">
                  <span class="inline-flex items-center gap-1 text-[9.5px] gd-mono font-bold gd-ink truncate">
                    <span class="w-2 h-2 rounded-full shrink-0" style="background:${col};"></span>${esc(mName)}
                  </span>
                  ${mName === leadModel ? `<span class="gd-stamp gd-stamp-sienna" style="padding:0 4px;font-size:8.5px;" title="7-day accuracy leader">★ 7d</span>` : ''}
                </div>
                <div class="text-xs font-extrabold gd-ink truncate" title="${esc(pickTeam)}">${esc(pickTeam)}</div>
                <div class="text-[10px] gd-mono gd-sub">${ps1}-${ps2} • <strong>${pickWp.toFixed(1)}%</strong></div>
                <div>
                  <span class="gd-stamp ${isFinal ? gradeStampCls(accOrPick) : 'gd-stamp-muted'}">
                    ${isFinal ? esc(accOrPick) : esc(cert || 'PROJ')}
                  </span>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </section>
    ` : '';

    // Paper Poppers Section
    let poppersHtml = '';
    if (loadingEspn) {
      poppersHtml = `
        <section class="gd-rule-b pb-4">
          <div class="gd-box p-6 text-center gd-mono text-xs gd-muted">
            Fetching live ESPN box score &amp; computing national Paper Poppers percentiles...
          </div>
        </section>
      `;
    } else if (parsed && parsed.teamStats && hasScores) {
      const winIdx = s1 >= s2 ? 0 : 1;
      const { mainShared, leftSide, rightSide } = buildPairedPaperPoppers(
        parsed.teamStats[0], parsed.teamStats[1], t1Obj, t2Obj, winIdx
      );
      const playerPoppers = buildPlayerPaperPoppers(
        parsed.players, parsed.teamStats, [game.t1, game.t2], [t1Obj, t2Obj], winIdx
      );

      const leftIsWin = winIdx === 0;
      const rightIsWin = winIdx === 1;
      const leftHdr = leftIsWin
        ? `<span>▲ Keys to Victory • ${esc(game.t1)}</span><span class="gd-muted font-normal">Won ${s1}-${s2}</span>`
        : `<span>▼ What Cost Them • ${esc(game.t1)}</span><span class="gd-muted font-normal">Lost ${s1}-${s2}</span>`;
      const rightHdr = rightIsWin
        ? `<span>▲ Keys to Victory • ${esc(game.t2)}</span><span class="gd-muted font-normal">Won ${s2}-${s1}</span>`
        : `<span>▼ What Cost Them • ${esc(game.t2)}</span><span class="gd-muted font-normal">Lost ${s2}-${s1}</span>`;

      poppersHtml = `
        <section class="space-y-3 gd-rule-b pb-4">
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <span class="text-[10px] gd-mono font-extrabold uppercase tracking-[0.14em] gd-sienna">Decisive Game Drivers vs. Season Average &amp; D1 Field</span>
              <h3 class="gd-headline font-black text-xl sm:text-2xl leading-tight">Paper Poppers</h3>
            </div>
            <span class="text-[10px] gd-mono gd-muted">Season Ranks &amp; Single-Game Percentiles vs. ${STATE.raw?.teams?.length || 365} D1 Teams</span>
          </div>

          ${playerPoppers.length ? `
            <div class="grid grid-cols-1 ${playerPoppers.length > 1 ? 'md:grid-cols-2' : ''} gap-3">
              ${playerPoppers.map(renderPlayerPopperCard).join('')}
            </div>
          ` : ''}

          ${mainShared.length ? `
            <div class="space-y-2.5">
              ${mainShared.map((sh) => renderSharedPopperCard(sh, game.t1, game.t2, winIdx)).join('')}
            </div>
          ` : ''}

          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div class="space-y-2">
              <div class="text-[10.5px] gd-mono font-extrabold uppercase tracking-[0.12em] ${leftIsWin ? 'gd-green' : 'gd-red'} pb-1 gd-rule-b flex items-center justify-between">
                ${leftHdr}
              </div>
              <div class="space-y-2">
                ${leftSide.map((p) => renderPopperCard(p, leftIsWin)).join('')}
              </div>
            </div>

            <div class="space-y-2">
              <div class="text-[10.5px] gd-mono font-extrabold uppercase tracking-[0.12em] ${rightIsWin ? 'gd-green' : 'gd-red'} pb-1 gd-rule-b flex items-center justify-between">
                ${rightHdr}
              </div>
              <div class="space-y-2">
                ${rightSide.map((p) => renderPopperCard(p, rightIsWin)).join('')}
              </div>
            </div>
          </div>
        </section>
      `;
    } else {
      // Pre-game or box score unavailable
      const pre1 = buildPreGamePoppers(t1Obj, t2Obj);
      const pre2 = buildPreGamePoppers(t2Obj, t1Obj);
      const preCard = (p) => `
        <div class="gd-popper-card gd-popper-watch p-2.5 space-y-1">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[10.5px] gd-mono font-extrabold uppercase gd-ink">${esc(p.spec.label)}</span>
            <span class="gd-stamp gd-stamp-sienna">#${p.rk} in D1</span>
          </div>
          <div class="flex items-baseline justify-between gd-mono">
            <span class="text-lg font-extrabold gd-ink">${fmtStat(p.val, p.spec)}</span>
            <span class="text-[10px] gd-green font-bold">${ordinal(p.pctile)} Percentile</span>
          </div>
          <div class="gd-pct-track"><div class="gd-pct-fill" style="width:${p.pctile}%; background:#9a3412;"></div></div>
        </div>
      `;
      poppersHtml = `
        <section class="space-y-3 gd-rule-b pb-4">
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <span class="text-[10px] gd-mono font-extrabold uppercase tracking-[0.14em] gd-sienna">Pre-Tip Scouting Keys</span>
              <h3 class="gd-headline font-black text-xl sm:text-2xl leading-tight">Paper Poppers • Matchup Watch</h3>
            </div>
            <span class="text-[10px] gd-mono gd-muted">${isFinal ? 'ESPN box score unavailable for this game' : 'Single-game poppers unlock once live/final'}</span>
          </div>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div class="space-y-2">
              <div class="text-[10px] gd-mono font-extrabold uppercase gd-ink pb-1 gd-rule-b">${esc(game.t1)} Top National Strengths</div>
              ${pre1.map(preCard).join('') || '<div class="text-xs gd-muted gd-editorial italic">No season profile found.</div>'}
            </div>
            <div class="space-y-2">
              <div class="text-[10px] gd-mono font-extrabold uppercase gd-ink pb-1 gd-rule-b">${esc(game.t2)} Top National Strengths</div>
              ${pre2.map(preCard).join('') || '<div class="text-xs gd-muted gd-editorial italic">No season profile found.</div>'}
            </div>
          </div>
        </section>
      `;
    }

    // Box Score & Team Stat Sheet with Basic / Advanced Toggle (default: Basic)
    const hasLiveBox = Boolean(parsed && parsed.teamStats);
    const statsSectionHtml = loadingEspn ? '' : `
      <section class="space-y-3.5 gd-rule-b pb-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span class="text-[10px] gd-mono font-extrabold uppercase tracking-[0.14em] gd-sienna">
              ${hasLiveBox ? 'Official Stat Sheet &amp; Box Score' : 'Pre-Tip Simulation Stat Projections'}
            </span>
            <h3 class="gd-headline font-black text-xl leading-tight">
              ${hasLiveBox
                ? (STATE.statMode === 'basic' ? 'Basic Team &amp; Player Stats' : 'Advanced Efficiency &amp; Four-Factor Stats')
                : (STATE.statMode === 'basic' ? 'Projected Team Box Score' : 'Projected Efficiency &amp; Four-Factor Stats')}
            </h3>
          </div>
          <div class="gd-seg" role="group" aria-label="Toggle Basic or Advanced Stats">
            <button type="button" onclick="window.CbbGameDossier.setStatMode('basic')" class="gd-seg-btn ${STATE.statMode === 'basic' ? 'gd-seg-active' : 'gd-seg-inactive'}">Basic Stats</button>
            <button type="button" onclick="window.CbbGameDossier.setStatMode('advanced')" class="gd-seg-btn ${STATE.statMode === 'advanced' ? 'gd-seg-active' : 'gd-seg-inactive'}">Advanced Stats</button>
          </div>
        </div>

        ${renderTeamStatSheetHtml(ctx)}
        ${renderPlayerBoxScoreHtml(ctx)}
      </section>
    `;

    // Footer Actions
    const footerHtml = `
      <div class="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <span class="text-[10.5px] gd-mono gd-muted">Click either team name above to open its Team Scouting Dossier</span>
        <div class="flex flex-wrap items-center gap-2">
          <a href="schedule.html?date=${encodeURIComponent(String(game.d || '').slice(0, 10))}" class="gd-btn-secondary px-3 py-1.5 text-xs gd-mono font-bold">
            Full Day's Slate →
          </a>
          <a href="climate.html?a=${encodeURIComponent(game.t1)}&b=${encodeURIComponent(game.t2)}#matchup-simulator-card" class="gd-btn-primary px-3.5 py-1.5 text-xs gd-mono font-bold">
            Sim Matchup →
          </a>
        </div>
      </div>
    `;

    document.getElementById('gd-content').innerHTML = `${modelsStrip}${poppersHtml}${statsSectionHtml}${footerHtml}`;
  }

function extractEspnChannels(comp) {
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
      if (mediaName && !seen.has(mediaName)) {
        seen.add(mediaName);
        tv.push(mediaName);
      }
      (b?.names || []).forEach((raw) => {
        const name = String(raw || '').trim();
        if (name && !seen.has(name)) {
          seen.add(name);
          tv.push(name);
        }
      });
    });
  }

  if (!tv.length && !stream.length && comp?.broadcast) {
    return String(comp.broadcast).trim();
  }

  return [...tv, ...stream].slice(0, 2).join(' / ');
}

  // -------------------------------------------------------------------------
  // 7. PUBLIC OPEN / CLOSE / TOGGLE API
  // -------------------------------------------------------------------------
  async function openGameDossier(gameInput) {
    if (!gameInput || !gameInput.t1 || !gameInput.t2) return;

    ensureFonts();
    ensureStyles();
    const modal = ensureModalDOM();

    // Close Team Dossier if open so modals never stack
    if (window.closeTeamModal) window.closeTeamModal();

    await ensureDataLoaded();
    if (window.CbbPlayerDossier?.ensureLoaded) window.CbbPlayerDossier.ensureLoaded();

    // Enrich with full game record (predictions & scores) from data.json if caller passed minimal {d, t1, t2}
    const matched = findGameInRaw(gameInput);
    const game = matched ? { ...matched, ...gameInput, m: gameInput.m || matched.m } : { ...gameInput };
    const t1Obj = findTeamObj(game.t1);
    const t2Obj = findTeamObj(game.t2);

    // Reset to Basic Stats by default every time a new game opens
    STATE.statMode = 'basic';
    STATE.activeBoxSide = (typeof game.s1 === 'number' && typeof game.s2 === 'number' && game.s2 > game.s1) ? 1 : 0;

    STATE.activeContext = { game, parsed: null, t1Obj, t2Obj, loadingEspn: true };
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    renderModalContent();

    const espnInfo = await resolveEspnEvent(game);
    if (espnInfo?.eventId && !game.espnEventId) game.espnEventId = espnInfo.eventId;
    if (espnInfo?.channel && !game.channel) game.channel = espnInfo.channel;
    if (espnInfo?.watchUrl && !game.watchUrl) game.watchUrl = espnInfo.watchUrl;
    if (espnInfo?.timeLabel && !game.timeLabel) game.timeLabel = espnInfo.timeLabel;
    const summary = espnInfo?.eventId ? await fetchEspnSummary(espnInfo.eventId) : null;
    const parsed = parseSummaryPayload(summary, game);

    // Guard against user closing or opening a different game while fetching
    if (STATE.activeContext && STATE.activeContext.game === game) {
      STATE.activeContext.parsed = parsed;
      STATE.activeContext.loadingEspn = false;
      if (parsed && typeof parsed.s1 === 'number' && typeof parsed.s2 === 'number') {
        STATE.activeBoxSide = parsed.s2 > parsed.s1 ? 1 : 0;
      }
      renderModalContent();
    }
  }

  function closeGameDossier() {
    const modal = document.getElementById('cbb-game-modal');
    if (modal) {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
    }
    if (window.CbbPlayerDossier?.hideHoverTip) window.CbbPlayerDossier.hideHoverTip();
  }

  function setStatMode(mode) {
    STATE.statMode = mode === 'advanced' ? 'advanced' : 'basic';
    renderModalContent();
  }

  function setBoxSide(sideIdx) {
    STATE.activeBoxSide = sideIdx === 1 ? 1 : 0;
    renderModalContent();
  }

  window.addEventListener('cbb:markschange', () => {
  const modal = document.getElementById('cbb-game-modal');
  if (modal && !modal.classList.contains('hidden')) renderModalContent();
  });

  window.CbbGameDossier = {
    init: indexData,
    open: openGameDossier,
    close: closeGameDossier,
    setStatMode,
    setBoxSide
  };
  window.openGameDossier = openGameDossier;
  window.closeGameDossier = closeGameDossier;
})();