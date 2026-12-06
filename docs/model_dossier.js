// docs/model_dossier.js — Shared Newsprint Model Dossier & SUPER ALL Hover Card for The Consensus CBB
(() => {
  'use strict';

  const MODEL_NAMES = ['Live Morey Z', 'Consensus Morey Z', 'Live Log5', 'Consensus Log5', 'Adj. Eff.', 'Base'];
  const ALL6_NAME = 'All 6 Agree';
  const MODEL_COLORS = {
    'Live Morey Z': '#9a3412',
    'Consensus Morey Z': '#1e4e68',
    'Live Log5': '#6b2d5c',
    'Consensus Log5': '#1b5e58',
    'Adj. Eff.': '#3f6212',
    'Base': '#a16207',
    'All 6 Agree': '#181512'
  };

  const MODEL_DESCRIPTIONS = {
    'Live Morey Z': 'Injury-adjusted tempo & ratings blended through Morey Z-score simulation.',
    'Consensus Morey Z': 'Full-strength 4-system Consensus ratings through Morey Z-score simulation.',
    'Live Log5': 'Injury-adjusted tempo & ratings using Bill James Log5 matchup scaling.',
    'Consensus Log5': 'Full-strength 4-system Consensus ratings using Log5 matchup scaling.',
    'Adj. Eff.': 'Classic KenPom adjusted offensive/defensive efficiency & tempo model.',
    'Base': 'Unadjusted pace & raw Four-Factor baseline simulation engine.',
    'All 6 Agree': 'Unanimous 6/6 ensemble evaluated on averaged projected scores & win probabilities.'
  };

  // 2026-27 Conference Tier Classification (includes rebuilt 9-team Pac-12 in P6)
  const P6_CONFS = new Set(['ACC', 'Big 12', 'Big East', 'Big Ten', 'Pac-12', 'SEC', 'B10', 'B12', 'BE', 'P12']);
  const MID_CONFS = new Set([
    'A10', 'Atlantic 10', 'American', 'AAC', 'Mountain West', 'MWC', 'WCC',
    'MVC', 'Missouri Valley', 'CUSA', 'Conference USA', 'Sun Belt', 'SB',
    'MAC', 'CAA', 'Big West', 'BW', 'Ivy', 'Ivy League', 'SoCon', 'SC'
  ]);

  const STATE = {
    activeModel: null,
    scope: 'window',   // 'window' | 'all'
    confSort: 'winPct',// 'winPct' | 'games' | 'marginMae' | 'totalMae'
    teamMap: new Map()
  };

  const esc = (s) => String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const escJs = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");

  function getConfTier(confName) {
    if (!confName) return 'Small';
    if (P6_CONFS.has(confName)) return 'P6';
    if (MID_CONFS.has(confName)) return 'Mid-Major';
    return 'Small';
  }

  function refreshTeamMap() {
    const teams = window.RAW_DATA?.teams || [];
    if (teams.length && STATE.teamMap.size !== teams.length) {
      STATE.teamMap = new Map(teams.map(t => [String(t.team || '').toLowerCase(), t]));
    }
    return STATE.teamMap;
  }

  function getTeamObj(name) {
    return refreshTeamMap().get(String(name || '').toLowerCase()) || null;
  }

  function logoHtml(name, size = 'w-4 h-4') {
    const t = getTeamObj(name);
    if (!t || !t.logo) return '';
    return `<span class="${size} inline-flex items-center justify-center shrink-0"><img src="${esc(t.logo)}" alt="" class="w-full h-full object-contain" /></span>`;
  }

  function getGamesForScope(scope) {
    const all = window.RAW_DATA?.games || [];
    if (scope === 'all' || typeof window.filterDatesByWindow !== 'function') return all;
    return all.filter(g => window.filterDatesByWindow(g.d));
  }

  // Extract normalized prediction record for either a single model or "All 6 Agree"
  function evalModelOnGame(modelName, g) {
    if (!g || !g.m || typeof g.s1 !== 'number' || typeof g.s2 !== 'number') return null;

    if (modelName === ALL6_NAME) {
      if (!MODEL_NAMES.every(mn => g.m[mn])) return null;
      const picks = MODEL_NAMES.map(mn => (g.m[mn][0] >= g.m[mn][1] ? 1 : 2));
      if (!picks.every(p => p === picks[0])) return null;

      const wp1 = MODEL_NAMES.reduce((s, mn) => s + g.m[mn][0], 0) / MODEL_NAMES.length;
      const wp2 = MODEL_NAMES.reduce((s, mn) => s + g.m[mn][1], 0) / MODEL_NAMES.length;
      const ps1 = Math.round(MODEL_NAMES.reduce((s, mn) => s + g.m[mn][2], 0) / MODEL_NAMES.length);
      const ps2 = Math.round(MODEL_NAMES.reduce((s, mn) => s + g.m[mn][3], 0) / MODEL_NAMES.length);
      const favWp = Math.max(wp1, wp2);
      const cert = favWp >= 90 ? '90%+' : (favWp >= 75 ? '75%+' : (favWp >= 60 ? '60%+' : '50%+'));

      const predMargin = ps1 - ps2;
      const actMargin = g.s1 - g.s2;
      const predTotal = ps1 + ps2;
      const actTotal = g.s1 + g.s2;
      const winnerAcc = (g.s1 !== g.s2) && ((picks[0] === 1) === (g.s1 > g.s2));
      const marginDiff = Math.abs(predMargin - actMargin);
      const maxMargin = Math.max(Math.abs(predMargin), Math.abs(actMargin));
      const marginPct = maxMargin !== 0 ? (marginDiff / maxMargin) : 0;
      const marginAcc = (marginDiff <= 5) || (marginPct <= 0.4);
      const totalAcc = Math.abs(predTotal - actTotal) <= 10;

      let acc = 'WRONG';
      if (marginDiff === 0 && predTotal === actTotal && winnerAcc) acc = 'SUPER ALL';
      else if (marginAcc && totalAcc && winnerAcc) acc = 'ALL';
      else if (marginAcc && winnerAcc) acc = 'TEAM AND DIFF';
      else if (winnerAcc) acc = 'TEAM';
      else if (totalAcc) acc = 'TOTAL';

      return { wp1, wp2, ps1, ps2, acc, cert, isRight: winnerAcc };
    }

    const md = g.m[modelName];
    if (!md) return null;
    const [wp1, wp2, ps1, ps2, acc, cert] = md;
    const isRight = ['TEAM', 'TEAM AND DIFF', 'ALL', 'SUPER ALL'].includes(String(acc || '').toUpperCase());
    return { wp1, wp2, ps1, ps2, acc, cert, isRight };
  }

  // -------------------------------------------------------------------------
  // 1. INJECT SCOPED STYLES & DOM SHELLS (HOVER CARD + MODEL DOSSIER MODAL)
  // -------------------------------------------------------------------------
  function ensureStyles() {
    if (document.getElementById('cbb-model-dossier-styles')) return;
    const style = document.createElement('style');
    style.id = 'cbb-model-dossier-styles';
    style.textContent = `
      /* Floating SUPER ALL Hover Card */
      #sa-hover-card {
        position: fixed;
        z-index: 75;
        width: 318px;
        pointer-events: none;
        background-color: #f3ede0;
        background-image: url("data:image/svg+xml,%3Csvg viewBox='0 0 240 240' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='f'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.88' numOctaves='4' stitchTiles='stitch'/%3E%3CfeColorMatrix type='matrix' values='0.35 0 0 0 0.22  0.30 0 0 0 0.17  0.22 0 0 0 0.11  0 0 0 0.16 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23f)'/%3E%3C/svg%3E");
        color: #181512;
        border: 1px solid #1f1b17;
        border-radius: 2px;
        box-shadow: -3px -3px 0 0 #eae1ce, 0 14px 32px -6px rgba(10, 9, 8, 0.48);
        opacity: 0;
        transform: translate(-50%, -106%) scale(0.94);
        transition: opacity 0.15s ease-out, transform 0.15s ease-out;
      }
      #sa-hover-card.visible { opacity: 1; transform: translate(-50%, -106%) scale(1); }
      #sa-hover-card.flip-below { transform: translate(-50%, 14px) scale(0.94); }
      #sa-hover-card.flip-below.visible { transform: translate(-50%, 14px) scale(1); }

      /* Broadsheet Model Dossier Modal */
      #cbb-model-modal {
        --md-paper: #f3ede0;
        --md-layer-1: #eae1ce;
        --md-layer-2: #e0d5be;
        --md-ink: #181512;
        --md-sub: #4a443b;
        --md-muted: #6f675b;
        --md-rule: #1f1b17;
        --md-fiber: url("data:image/svg+xml,%3Csvg viewBox='0 0 240 240' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='f'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.88' numOctaves='4' stitchTiles='stitch'/%3E%3CfeColorMatrix type='matrix' values='0.35 0 0 0 0.22  0.30 0 0 0 0.17  0.22 0 0 0 0.11  0 0 0 0.16 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23f)'/%3E%3C/svg%3E");
        --md-pulp: url("data:image/svg+xml,%3Csvg viewBox='0 0 320 320' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='p'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.032' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix type='matrix' values='0.45 0 0 0 0.30  0.38 0 0 0 0.24  0.26 0 0 0 0.15  0 0 0 0.085 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23p)'/%3E%3C/svg%3E");
        position: fixed; inset: 0; z-index: 64;
        background-color: rgba(24, 21, 18, 0.78) !important;
        backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px);
        padding: 14px; align-items: center; justify-content: center;
      }
      #cbb-model-modal.hidden { display: none !important; }
      #cbb-model-modal.flex { display: flex !important; }

      #cbb-model-card {
        width: 100%; max-width: 66rem; max-height: 92vh; overflow-y: auto;
        padding: 20px 26px 24px;
        background-color: var(--md-paper) !important;
        background-image:
          var(--md-fiber), var(--md-pulp),
          repeating-linear-gradient(to bottom, rgba(78, 64, 46, 0.022) 0px, rgba(78, 64, 46, 0.022) 1px, transparent 1px, transparent 4px),
          linear-gradient(to right, rgba(128, 108, 80, 0.11) 0%, rgba(255, 252, 244, 0.18) 8%, rgba(255, 253, 248, 0.06) 50%, rgba(255, 252, 244, 0.16) 92%, rgba(128, 108, 80, 0.11) 100%) !important;
        background-size: 240px 240px, 320px 320px, 100% 4px, 100% 100%;
        color: var(--md-ink) !important;
        border: 1px solid #c9bca2 !important; border-radius: 2px;
        box-shadow: -6px -5px 0 0 var(--md-layer-1), -12px -10px 0 0 var(--md-layer-2), 0 28px 65px -10px rgba(10, 9, 8, 0.74) !important;
      }

      #cbb-model-card .md-headline { font-family: 'Playfair Display', Georgia, serif; color: var(--md-ink) !important; }
      #cbb-model-card .md-editorial { font-family: 'Newsreader', Georgia, serif; }
      #cbb-model-card .md-mono { font-family: 'JetBrains Mono', ui-monospace, monospace; font-variant-numeric: tabular-nums; }
      #cbb-model-card .md-ink { color: var(--md-ink) !important; }
      #cbb-model-card .md-sub { color: var(--md-sub) !important; }
      #cbb-model-card .md-muted { color: var(--md-muted) !important; }
      #cbb-model-card .md-sienna { color: #9a3412 !important; }
      #cbb-model-card .md-green { color: #065f46 !important; }
      #cbb-model-card .md-red { color: #9f1239 !important; }
      #cbb-model-card .md-blue { color: #1e4e68 !important; }
      #cbb-model-card .md-purple { color: #6b21a8 !important; }
      #cbb-model-card .md-rule-b { border-bottom: 1px solid var(--md-rule) !important; }
      #cbb-model-card .md-box { background: rgba(24, 21, 18, 0.032) !important; border: 1px solid rgba(31, 27, 23, 0.24) !important; border-radius: 2px; }
      #cbb-model-card .md-row:hover { background: rgba(24, 21, 18, 0.055) !important; }

      #cbb-model-card .md-stamp {
        display: inline-flex; align-items: center; white-space: nowrap;
        padding: 1.5px 6px; border-radius: 2px;
        font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: 9.5px; font-weight: 700; text-transform: uppercase;
      }
      #cbb-model-card .md-stamp-p6 { background: #ffedd5 !important; color: #9a3412 !important; border: 1px solid #c2410c !important; }
      #cbb-model-card .md-stamp-mid { background: #e0f2fe !important; color: #075985 !important; border: 1px solid #0284c7 !important; }
      #cbb-model-card .md-stamp-sml { background: #e8e0ce !important; color: #4a443b !important; border: 1px solid #9c917d !important; }
      #cbb-model-card .md-stamp-purple { background: #f3e8ff !important; color: #6b21a8 !important; border: 1px solid #9333ea !important; }
      #cbb-model-card .md-stamp-green { background: #d1fae5 !important; color: #065f46 !important; border: 1px solid #059669 !important; }
      #cbb-model-card .md-stamp-red { background: #ffe4e6 !important; color: #9f1239 !important; border: 1px solid #e11d48 !important; }

      #cbb-model-card .md-seg {
        display: inline-flex; align-items: center; gap: 2px; padding: 2px;
        border: 1px solid rgba(31, 27, 23, 0.42); border-radius: 2px; background: rgba(24, 21, 18, 0.04);
      }
      #cbb-model-card .md-seg-btn {
        padding: 3.5px 9px; border: none; border-radius: 1px; cursor: pointer;
        font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: 10.5px; font-weight: 700; text-transform: uppercase;
      }
      #cbb-model-card .md-seg-active { background: #181512 !important; color: #f3ede0 !important; }
      #cbb-model-card .md-seg-inactive { background: transparent !important; color: #4a443b !important; }
      #cbb-model-card .md-seg-inactive:hover { background: rgba(24, 21, 18, 0.08) !important; }

      #cbb-model-card .md-btn-close {
        background: var(--md-layer-1) !important; color: var(--md-ink) !important;
        border: 1px solid rgba(31, 27, 23, 0.55) !important; border-radius: 2px; cursor: pointer;
      }
      #cbb-model-card .md-btn-close:hover { background: var(--md-layer-2) !important; }

      #cbb-model-card table.md-table { width: 100%; border-collapse: collapse; }
      #cbb-model-card table.md-table thead th {
        background: #e7decb !important; color: #4a443b !important; border-bottom: 1px solid #1f1b17 !important;
        font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: 10px; font-weight: 700;
        text-transform: uppercase; padding: 6px 8px; white-space: nowrap;
      }
      #cbb-model-card table.md-table tbody td {
        padding: 5.5px 8px; border-bottom: 1px solid rgba(31, 27, 23, 0.14); font-size: 11.5px; color: #181512 !important;
      }
      #cbb-model-card table.md-table tbody tr:hover { background: rgba(24, 21, 18, 0.05) !important; }
    `;
    document.head.appendChild(style);
  }

  function ensureHoverDOM() {
    let el = document.getElementById('sa-hover-card');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'sa-hover-card';
    el.setAttribute('role', 'tooltip');
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
    return el;
  }

  function ensureModalDOM() {
    let modal = document.getElementById('cbb-model-modal');
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = 'cbb-model-modal';
    modal.className = 'hidden';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.innerHTML = `
      <div id="cbb-model-card" class="space-y-4">
        <div class="md-rule-b pb-1.5 flex flex-wrap items-center justify-between gap-2 text-[10px] md-mono uppercase tracking-[0.14em] md-muted">
          <span class="font-bold md-sienna">● The Consensus • Simulation Engine Audit Dossier</span>
          <span id="md-meta-right">2026-27 Season</span>
        </div>

        <div class="flex flex-wrap items-start justify-between gap-3 md-rule-b pb-3.5">
          <div class="space-y-1 min-w-0">
            <div class="flex items-center gap-2">
              <span id="md-model-dot" class="w-3.5 h-3.5 rounded-full shrink-0"></span>
              <h2 id="md-model-title" class="md-headline font-black text-2xl sm:text-3xl leading-tight">Model Name</h2>
            </div>
            <p id="md-model-desc" class="md-editorial italic text-xs sm:text-sm md-sub"></p>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <div class="md-seg" role="group" aria-label="Dossier Date Scope">
              <button id="md-scope-window" type="button" onclick="window.CbbModelDossier.setScope('window')" class="md-seg-btn md-seg-active">Active Window</button>
              <button id="md-scope-all" type="button" onclick="window.CbbModelDossier.setScope('all')" class="md-seg-btn md-seg-inactive">All Time</button>
            </div>
            <button type="button" id="md-close-btn" class="md-btn-close px-3 py-1.5 text-xs md-mono font-bold">✕ Close</button>
          </div>
        </div>

        <div id="md-content" class="space-y-5"></div>
      </div>
    `;
    modal.addEventListener('click', (e) => { if (e.target === modal) closeModelDossier(); });
    document.body.appendChild(modal);
    document.getElementById('md-close-btn')?.addEventListener('click', closeModelDossier);
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModelDossier(); });
    return modal;
  }

  // -------------------------------------------------------------------------
  // 2. FLOATING SUPER ALL HOVER CARD
  // -------------------------------------------------------------------------
  function showSuperAllHover(evt, modelName) {
    ensureStyles();
    const card = ensureHoverDOM();
    const games = getGamesForScope('window');
    const hits = [];
    games.forEach(g => {
      const ev = evalModelOnGame(modelName, g);
      if (ev && ev.acc === 'SUPER ALL') hits.push({ g, ev });
    });

    const col = MODEL_COLORS[modelName] || '#9a3412';
    const winLbl = typeof window.getActiveWindowLabel === 'function' ? window.getActiveWindowLabel() : 'Active Window';

    card.innerHTML = `
      <div class="p-3 space-y-2">
        <div class="flex items-center justify-between gap-2 pb-1.5 border-b border-[#1f1b17]">
          <div class="flex items-center gap-1.5 min-w-0">
            <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${col};"></span>
            <span class="text-[11px] font-mono font-extrabold uppercase truncate">${esc(modelName)}</span>
          </div>
          <span class="px-1.5 py-0.5 rounded-[2px] text-[9.5px] font-mono font-bold uppercase" style="background:#f3e8ff;color:#6b21a8;border:1px solid #9333ea;">
            ${hits.length} SUPER ALL${hits.length === 1 ? '' : 'S'}
          </span>
        </div>

        ${hits.length === 0
          ? `<div class="text-[11px] font-mono text-[#6f675b] py-1">No exact-score SUPER ALL hits in ${esc(winLbl)}. Click card to open full Model Dossier.</div>`
          : `<div class="space-y-1.5 max-h-56 overflow-y-auto">
              ${hits.slice(0, 6).map(({ g, ev }) => {
                const pickWp = Math.max(ev.wp1, ev.wp2).toFixed(1);
                return `
                  <div class="p-1.5 rounded-[2px] bg-[#faf6ec] border border-[#1f1b17]/20 text-[11px]">
                    <div class="flex items-center justify-between gap-1 font-bold text-[#181512]">
                      <div class="flex items-center gap-1 min-w-0 truncate">
                        ${logoHtml(g.t1, 'w-3.5 h-3.5')}<span class="truncate">${esc(g.t1)} ${g.s1}</span>
                        <span class="text-[#6f675b] font-normal">–</span>
                        ${logoHtml(g.t2, 'w-3.5 h-3.5')}<span class="truncate">${esc(g.t2)} ${g.s2}</span>
                      </div>
                    </div>
                    <div class="flex items-center justify-between text-[9.5px] font-mono text-[#4a443b] mt-0.5">
                      <span>Exact Proj: <strong>${ev.ps1}-${ev.ps2}</strong> • ${pickWp}% (${esc(ev.cert)})</span>
                      <span class="text-[#6f675b]">${esc(g.d)}</span>
                    </div>
                  </div>`;
              }).join('')}
              ${hits.length > 6 ? `<div class="text-[10px] font-mono text-[#6f675b] text-center">+${hits.length - 6} more inside Model Dossier</div>` : ''}
            </div>`}

        <div class="pt-1 border-t border-[#1f1b17]/20 text-[9.5px] font-mono text-[#6f675b] flex justify-between">
          <span>${esc(winLbl)}</span>
          <span class="font-bold text-[#9a3412]">Click for Model Dossier →</span>
        </div>
      </div>
    `;

    const rect = evt.currentTarget.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const clampedX = Math.max(168, Math.min(window.innerWidth - 168, centerX));
    const flipBelow = rect.top < 220;

    card.style.left = `${clampedX}px`;
    card.style.top = `${flipBelow ? rect.bottom : rect.top}px`;
    card.classList.toggle('flip-below', flipBelow);
    card.classList.add('visible');
    card.setAttribute('aria-hidden', 'false');
  }

  function hideSuperAllHover() {
    const card = document.getElementById('sa-hover-card');
    if (!card) return;
    card.classList.remove('visible');
    card.setAttribute('aria-hidden', 'true');
  }

  // -------------------------------------------------------------------------
  // 3. DEEP MODEL AUDIT COMPUTATION ENGINE
  // -------------------------------------------------------------------------
  function computeModelAudit(modelName, scope) {
    const games = getGamesForScope(scope);
    const makeBucket = () => ({ g: 0, w: 0, mErr: 0, tErr: 0, tBias: 0, w5: 0, w10: 0 });

    const overall = {
      ...makeBucket(),
      brierSum: 0,
      grades: { 'SUPER ALL': 0, 'ALL': 0, 'TEAM AND DIFF': 0, 'TEAM': 0, 'TOTAL': 0, 'WRONG': 0 },
      certs: {
        '90%+': { r: 0, t: 0, target: 90 },
        '75%+': { r: 0, t: 0, target: 75 },
        '60%+': { r: 0, t: 0, target: 60 },
        '50%+': { r: 0, t: 0, target: 50 }
      },
      closeGames: makeBucket(),    // proj spread <= 5
      midGames: makeBucket(),      // 5 < proj spread < 15
      blowouts: makeBucket(),      // proj spread >= 15
      upsetPicks: { g: 0, w: 0 },  // picked lower-AV-ranked team
      superAllHits: []
    };

    const tiers = { 'P6': makeBucket(), 'Mid-Major': makeBucket(), 'Small': makeBucket() };
    const matchupTypes = { 'P6 vs P6': makeBucket(), 'Mid vs Mid': makeBucket(), 'Small vs Small': makeBucket(), 'Cross-Tier': makeBucket() };
    const confs = new Map();
    const teams = new Map();

    const addBucket = (b, isRight, mErr, tDiff) => {
      b.g++;
      if (isRight) b.w++;
      b.mErr += mErr;
      b.tErr += Math.abs(tDiff);
      b.tBias += tDiff;
      if (mErr <= 5) b.w5++;
      if (Math.abs(tDiff) <= 10) b.w10++;
    };

    games.forEach(g => {
      const ev = evalModelOnGame(modelName, g);
      if (!ev) return;

      const predMargin = ev.ps1 - ev.ps2;
      const actMargin = g.s1 - g.s2;
      const predTotal = ev.ps1 + ev.ps2;
      const actTotal = g.s1 + g.s2;
      const mErr = Math.abs(predMargin - actMargin);
      const tDiff = predTotal - actTotal; // >0 = projected OVER actual, <0 = projected UNDER actual
      const p1 = ev.wp1 > 1 ? ev.wp1 / 100 : ev.wp1;
      const y1 = g.s1 > g.s2 ? 1 : 0;

      addBucket(overall, ev.isRight, mErr, tDiff);
      overall.brierSum += Math.pow(p1 - y1, 2);
      if (overall.grades[ev.acc] !== undefined) overall.grades[ev.acc]++;
      if (overall.certs[ev.cert]) {
        overall.certs[ev.cert].t++;
        if (ev.isRight) overall.certs[ev.cert].r++;
      }
      if (ev.acc === 'SUPER ALL') overall.superAllHits.push({ g, ev });

      const absSpread = Math.abs(predMargin);
      if (absSpread <= 5) addBucket(overall.closeGames, ev.isRight, mErr, tDiff);
      else if (absSpread < 15) addBucket(overall.midGames, ev.isRight, mErr, tDiff);
      else addBucket(overall.blowouts, ev.isRight, mErr, tDiff);

      const t1Obj = getTeamObj(g.t1);
      const t2Obj = getTeamObj(g.t2);

      // Upset pick tracker (model backed the worse AV-ranked team)
      if (t1Obj && t2Obj && t1Obj.av_rk !== t2Obj.av_rk) {
        const pickedT1 = ev.wp1 >= ev.wp2;
        const t1IsDog = t1Obj.av_rk > t2Obj.av_rk;
        if ((pickedT1 && t1IsDog) || (!pickedT1 && !t1IsDog)) {
          overall.upsetPicks.g++;
          if (ev.isRight) overall.upsetPicks.w++;
        }
      }

      // Conference & Tier breakdown
      const tr1 = t1Obj ? getConfTier(t1Obj.conf) : null;
      const tr2 = t2Obj ? getConfTier(t2Obj.conf) : null;
      new Set([tr1, tr2].filter(Boolean)).forEach(tr => addBucket(tiers[tr], ev.isRight, mErr, tDiff));

      if (tr1 && tr2) {
        const mKey = tr1 === tr2
          ? (tr1 === 'P6' ? 'P6 vs P6' : (tr1 === 'Mid-Major' ? 'Mid vs Mid' : 'Small vs Small'))
          : 'Cross-Tier';
        addBucket(matchupTypes[mKey], ev.isRight, mErr, tDiff);
      }

      new Set([t1Obj?.conf, t2Obj?.conf].filter(Boolean)).forEach(cName => {
        if (!confs.has(cName)) confs.set(cName, { conf: cName, tier: getConfTier(cName), ...makeBucket() });
        addBucket(confs.get(cName), ev.isRight, mErr, tDiff);
      });

      [g.t1, g.t2].forEach(tName => {
        if (!tName) return;
        if (!teams.has(tName)) teams.set(tName, { team: tName, conf: getTeamObj(tName)?.conf_short || '', ...makeBucket() });
        addBucket(teams.get(tName), ev.isRight, mErr, tDiff);
      });
    });

    const finalize = (b) => ({
      ...b,
      winPct: b.g ? (b.w / b.g) * 100 : 0,
      marginMae: b.g ? b.mErr / b.g : 0,
      totalMae: b.g ? b.tErr / b.g : 0,
      totalBias: b.g ? b.tBias / b.g : 0,
      w5Pct: b.g ? (b.w5 / b.g) * 100 : 0,
      w10Pct: b.g ? (b.w10 / b.g) * 100 : 0
    });

    const confList = Array.from(confs.values()).map(finalize);
    const allTeams = Array.from(teams.values()).map(finalize);
    const minTeamGames = overall.g >= 250 ? 4 : (overall.g >= 80 ? 3 : 2);
    const eligTeams = allTeams.filter(x => x.g >= minTeamGames);
    const bestTeams = [...eligTeams].sort((a, b) => (b.winPct - a.winPct) || (a.marginMae - b.marginMae) || (b.g - a.g)).slice(0, 6);
    const worstTeams = [...eligTeams].sort((a, b) => (a.winPct - b.winPct) || (b.marginMae - a.marginMae) || (b.g - a.g)).slice(0, 6);

    return {
      overall: {
        ...finalize(overall),
        brier: overall.g ? overall.brierSum / overall.g : 0,
        grades: overall.grades,
        certs: overall.certs,
        closeGames: finalize(overall.closeGames),
        midGames: finalize(overall.midGames),
        blowouts: finalize(overall.blowouts),
        upsetPicks: overall.upsetPicks,
        superAllHits: overall.superAllHits
      },
      tiers: {
        'P6': finalize(tiers['P6']),
        'Mid-Major': finalize(tiers['Mid-Major']),
        'Small': finalize(tiers['Small'])
      },
      matchupTypes: Object.fromEntries(Object.entries(matchupTypes).map(([k, v]) => [k, finalize(v)])),
      confList,
      bestTeams,
      worstTeams,
      minTeamGames
    };
  }

  // -------------------------------------------------------------------------
  // 4. RENDER MODEL DOSSIER MODAL
  // -------------------------------------------------------------------------
  function renderModelDossier() {
    const mName = STATE.activeModel;
    if (!mName) return;

    const audit = computeModelAudit(mName, STATE.scope);
    const o = audit.overall;
    const col = MODEL_COLORS[mName] || '#9a3412';
    const winLbl = typeof window.getActiveWindowLabel === 'function' ? window.getActiveWindowLabel() : 'Active Window';
    const scopeLabel = STATE.scope === 'all' ? 'All Time' : winLbl;

    document.getElementById('md-model-dot').style.backgroundColor = col;
    document.getElementById('md-model-title').textContent = mName;
    document.getElementById('md-model-desc').textContent = MODEL_DESCRIPTIONS[mName] || '';
    document.getElementById('md-meta-right').textContent = `${scopeLabel} • ${o.g} Graded Games`;

    document.getElementById('md-scope-window').className = `md-seg-btn ${STATE.scope === 'window' ? 'md-seg-active' : 'md-seg-inactive'}`;
    document.getElementById('md-scope-all').className = `md-seg-btn ${STATE.scope === 'all' ? 'md-seg-active' : 'md-seg-inactive'}`;

    if (o.g === 0) {
      document.getElementById('md-content').innerHTML = `<div class="md-box p-6 text-center text-xs md-mono md-muted">No graded games found for ${esc(mName)} in ${esc(scopeLabel)}. Switch to All Time above.</div>`;
      return;
    }

    // Sort conference table
    const sortedConfs = [...audit.confList].sort((a, b) => {
      if (STATE.confSort === 'games') return b.g - a.g || b.winPct - a.winPct;
      if (STATE.confSort === 'marginMae') return a.marginMae - b.marginMae || b.g - a.g;
      if (STATE.confSort === 'totalMae') return a.totalMae - b.totalMae || b.g - a.g;
      return b.winPct - a.winPct || b.g - a.g;
    });

    const tierBadge = (tr) => tr === 'P6'
      ? '<span class="md-stamp md-stamp-p6">P6</span>'
      : (tr === 'Mid-Major' ? '<span class="md-stamp md-stamp-mid">MID</span>' : '<span class="md-stamp md-stamp-sml">SML</span>');

    const biasStr = (val) => `${val >= 0 ? '+' : ''}${val.toFixed(1)} ${val >= 0 ? 'Over' : 'Under'}`;

    const openTeam = (name) => `window.CbbModelDossier.close(); if (window.openTeamModalByName) window.openTeamModalByName('${escJs(name)}');`;
    const openGame = (g) => `window.CbbModelDossier.close(); if (window.openGameDossier) window.openGameDossier({ d: '${escJs(g.d)}', t1: '${escJs(g.t1)}', t2: '${escJs(g.t2)}', s1: ${g.s1}, s2: ${g.s2}, completed: true });`;

    const superAllHtml = o.superAllHits.length > 0 ? `
      <section class="space-y-2 md-rule-b pb-4">
        <div class="flex items-center justify-between">
          <span class="text-[10px] md-mono font-extrabold uppercase tracking-[0.14em] md-purple">★ SUPER ALL Trophy Case (Exact Score &amp; Total Hits)</span>
          <span class="text-[10px] md-mono md-muted">${o.superAllHits.length} hit${o.superAllHits.length === 1 ? '' : 's'} • Click any game for Box Score</span>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
          ${o.superAllHits.map(({ g, ev }) => `
            <div onclick="${openGame(g)}" class="md-box md-row p-2.5 cursor-pointer transition flex items-center justify-between gap-2">
              <div class="min-w-0">
                <div class="flex items-center gap-1.5 text-xs font-extrabold md-ink truncate">
                  ${logoHtml(g.t1, 'w-4 h-4')}<span>${esc(g.t1)} ${g.s1}</span>
                  <span class="md-muted font-normal">vs</span>
                  ${logoHtml(g.t2, 'w-4 h-4')}<span>${esc(g.t2)} ${g.s2}</span>
                </div>
                <div class="text-[10px] md-mono md-sub mt-0.5">Exact Proj ${ev.ps1}-${ev.ps2} • ${Math.max(ev.wp1, ev.wp2).toFixed(1)}% (${esc(ev.cert)})</div>
              </div>
              <span class="text-[10px] md-mono md-muted shrink-0">${esc(g.d)} →</span>
            </div>
          `).join('')}
        </div>
      </section>
    ` : '';

    document.getElementById('md-content').innerHTML = `
      <!-- 1. HEADLINE ACCURACY, MARGIN & TOTAL ERROR STRIP -->
      <section class="grid grid-cols-2 lg:grid-cols-5 gap-2.5 md-rule-b pb-4">
        <div class="md-box p-3">
          <div class="text-[10px] md-mono uppercase md-muted font-bold">Straight-Up Win %</div>
          <div class="text-2xl font-extrabold md-mono md-green mt-0.5">${o.winPct.toFixed(2)}%</div>
          <div class="text-[10.5px] md-mono md-sub">${o.w}-${o.g - o.w} (${o.g} G)</div>
        </div>

        <div class="md-box p-3">
          <div class="text-[10px] md-mono uppercase md-muted font-bold">Avg Margin Diff</div>
          <div class="text-2xl font-extrabold md-mono md-ink mt-0.5">${o.marginMae.toFixed(2)} <span class="text-xs font-normal md-muted">pts</span></div>
          <div class="text-[10.5px] md-mono md-sub">Within 5 pts: <strong>${o.w5Pct.toFixed(1)}%</strong></div>
        </div>

        <div class="md-box p-3">
          <div class="text-[10px] md-mono uppercase md-muted font-bold">Avg Total Diff</div>
          <div class="text-2xl font-extrabold md-mono md-ink mt-0.5">${o.totalMae.toFixed(2)} <span class="text-xs font-normal md-muted">pts</span></div>
          <div class="text-[10.5px] md-mono md-sub">Bias: <strong class="${Math.abs(o.totalBias) > 4 ? 'md-sienna' : 'md-ink'}">${biasStr(o.totalBias)}</strong> • ≤10: ${o.w10Pct.toFixed(1)}%</div>
        </div>

        <div class="md-box p-3">
          <div class="text-[10px] md-mono uppercase md-muted font-bold">Brier Score</div>
          <div class="text-2xl font-extrabold md-mono md-blue mt-0.5">${o.brier.toFixed(4)}</div>
          <div class="text-[10.5px] md-mono md-sub">${o.brier < 0.17 ? 'Sharp Calibration' : (o.brier < 0.21 ? 'Solid Calibration' : 'Noisy Probabilities')}</div>
        </div>

        <div class="md-box p-3 col-span-2 lg:col-span-1">
          <div class="text-[10px] md-mono uppercase md-muted font-bold">Situational Splits</div>
          <div class="text-[11px] md-mono md-ink mt-1 space-y-0.5">
            <div class="flex justify-between"><span>Close (≤5 pt):</span><strong>${o.closeGames.g ? o.closeGames.winPct.toFixed(1) + '%' : '—'}</strong></div>
            <div class="flex justify-between"><span>Blowout (15+):</span><strong>${o.blowouts.g ? o.blowouts.winPct.toFixed(1) + '%' : '—'}</strong></div>
            <div class="flex justify-between"><span>Upset Picks:</span><strong>${o.upsetPicks.g ? `${o.upsetPicks.w}/${o.upsetPicks.g} (${((o.upsetPicks.w / o.upsetPicks.g) * 100).toFixed(0)}%)` : '—'}</strong></div>
          </div>
        </div>
      </section>

      ${superAllHtml}

      <!-- 2. P6 VS MID-MAJOR VS SMALL CONFERENCES + MATCHUP TYPE -->
      <section class="space-y-3 md-rule-b pb-4">
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <span class="text-[10px] md-mono font-extrabold uppercase tracking-[0.14em] md-sienna">Conference Tier Performance</span>
            <h3 class="md-headline font-black text-xl leading-tight">Power 6 vs. Mid-Major vs. Small Conferences</h3>
          </div>
          <span class="text-[10px] md-mono md-muted">P6 = ACC, Big 12, Big East, Big Ten, Pac-12, SEC</span>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
          ${['P6', 'Mid-Major', 'Small'].map(tr => {
            const s = audit.tiers[tr];
            return `
              <div class="md-box p-3 space-y-1.5">
                <div class="flex items-center justify-between">
                  <span class="text-xs font-extrabold md-ink">${tr === 'P6' ? 'Power 6' : (tr === 'Mid-Major' ? 'Mid-Major' : 'Small Conferences')}</span>
                  ${tierBadge(tr)}
                </div>
                <div class="flex items-baseline justify-between md-mono">
                  <span class="text-2xl font-extrabold ${s.winPct >= 70 ? 'md-green' : 'md-ink'}">${s.g ? s.winPct.toFixed(1) + '%' : '—'}</span>
                  <span class="text-[11px] md-sub">${s.w}-${s.g - s.w} (${s.g} G)</span>
                </div>
                <div class="grid grid-cols-3 gap-1 pt-1.5 border-t border-[#1f1b17]/20 text-[10px] md-mono">
                  <div><div class="md-muted">Margin Diff</div><div class="font-bold md-ink">${s.g ? s.marginMae.toFixed(1) : '—'}</div></div>
                  <div><div class="md-muted">Total Diff</div><div class="font-bold md-ink">${s.g ? s.totalMae.toFixed(1) : '—'}</div></div>
                  <div><div class="md-muted">O/U Bias</div><div class="font-bold md-sub">${s.g ? (s.totalBias >= 0 ? '+' : '') + s.totalBias.toFixed(1) : '—'}</div></div>
                </div>
              </div>
            `;
          }).join('')}
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10.5px] md-mono">
          ${Object.entries(audit.matchupTypes).map(([lbl, s]) => `
            <div class="md-box px-2.5 py-1.5 flex items-center justify-between gap-1">
              <span class="md-sub font-bold">${lbl}</span>
              <span class="font-extrabold md-ink">${s.g ? `${s.winPct.toFixed(1)}% <span class="md-muted font-normal">(${s.g})</span>` : '—'}</span>
            </div>
          `).join('')}
        </div>
      </section>

      <!-- 3. CONFIDENCE CALIBRATION & OUTCOME GRADE PROFILE -->
      <section class="grid grid-cols-1 md:grid-cols-2 gap-4 md-rule-b pb-4">
        <div class="space-y-2">
          <div class="text-[10px] md-mono font-extrabold uppercase tracking-[0.14em] md-sienna">Confidence Bucket Calibration</div>
          <div class="md-box overflow-x-auto">
            <table class="md-table">
              <thead><tr><th class="text-left">Tier</th><th class="text-right">Record</th><th class="text-right">Actual %</th><th class="text-right">vs Target</th></tr></thead>
              <tbody>
                ${['90%+', '75%+', '60%+', '50%+'].map(k => {
                  const c = o.certs[k];
                  const pct = c.t ? (c.r / c.t) * 100 : null;
                  const diff = pct !== null ? pct - c.target : null;
                  return `
                    <tr>
                      <td class="md-mono font-bold">${k}</td>
                      <td class="text-right md-mono">${c.r}/${c.t}</td>
                      <td class="text-right md-mono font-extrabold">${pct !== null ? pct.toFixed(1) + '%' : '—'}</td>
                      <td class="text-right md-mono font-bold ${diff === null ? 'md-muted' : (diff >= 0 ? 'md-green' : 'md-red')}">${diff !== null ? (diff >= 0 ? '+' : '') + diff.toFixed(1) + '%' : '—'}</td>
                    </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="space-y-2">
          <div class="text-[10px] md-mono font-extrabold uppercase tracking-[0.14em] md-sienna">Outcome Grade Distribution</div>
          <div class="md-box overflow-x-auto">
            <table class="md-table">
              <thead><tr><th class="text-left">Outcome</th><th class="text-right">Count</th><th class="text-right">Share</th></tr></thead>
              <tbody>
                ${['SUPER ALL', 'ALL', 'TEAM AND DIFF', 'TEAM', 'TOTAL', 'WRONG'].map(k => {
                  const cnt = o.grades[k] || 0;
                  return `
                    <tr>
                      <td class="md-mono font-bold">${k}</td>
                      <td class="text-right md-mono">${cnt}</td>
                      <td class="text-right md-mono font-extrabold">${((cnt / o.g) * 100).toFixed(1)}%</td>
                    </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <!-- 4. STATS PER CONFERENCE (ALL 32 LEAGUES) -->
      <section class="space-y-2.5 md-rule-b pb-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span class="text-[10px] md-mono font-extrabold uppercase tracking-[0.14em] md-sienna">League-by-League Breakdown</span>
            <h3 class="md-headline font-black text-xl leading-tight">Performance by Conference</h3>
          </div>
          <div class="md-seg">
            ${[['winPct', 'Win %'], ['games', 'Games'], ['marginMae', 'Margin'], ['totalMae', 'Total']].map(([k, lbl]) => `
              <button type="button" onclick="window.CbbModelDossier.setConfSort('${k}')" class="md-seg-btn ${STATE.confSort === k ? 'md-seg-active' : 'md-seg-inactive'}">${lbl}</button>
            `).join('')}
          </div>
        </div>

        <div class="md-box overflow-x-auto max-h-64">
          <table class="md-table">
            <thead class="sticky top-0">
              <tr>
                <th class="text-left">Conference</th>
                <th class="text-left">Tier</th>
                <th class="text-right">Games</th>
                <th class="text-right">Win %</th>
                <th class="text-right">Margin Diff</th>
                <th class="text-right">Total Diff</th>
                <th class="text-right">O/U Bias</th>
              </tr>
            </thead>
            <tbody>
              ${sortedConfs.map(c => `
                <tr>
                  <td class="font-bold md-ink whitespace-nowrap">${esc(c.conf)}</td>
                  <td>${tierBadge(c.tier)}</td>
                  <td class="text-right md-mono">${c.w}-${c.g - c.w} <span class="md-muted">(${c.g})</span></td>
                  <td class="text-right md-mono font-extrabold ${c.winPct >= 75 ? 'md-green' : (c.winPct < 55 ? 'md-red' : '')}">${c.winPct.toFixed(1)}%</td>
                  <td class="text-right md-mono">${c.marginMae.toFixed(1)}</td>
                  <td class="text-right md-mono">${c.totalMae.toFixed(1)}</td>
                  <td class="text-right md-mono md-sub">${c.totalBias >= 0 ? '+' : ''}${c.totalBias.toFixed(1)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </section>

      <!-- 5. MOST ACCURATE & TOUGHEST TEAMS TO PREDICT -->
      <section class="space-y-2.5">
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <span class="text-[10px] md-mono font-extrabold uppercase tracking-[0.14em] md-sienna">Team-Level Accuracy (Min ${audit.minTeamGames} Games)</span>
            <h3 class="md-headline font-black text-xl leading-tight">Best &amp; Toughest Teams for ${esc(mName)}</h3>
          </div>
          <span class="text-[10px] md-mono md-muted">Click any team to open its Team Dossier</span>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div class="md-box p-3 space-y-1">
            <div class="text-[10px] md-mono font-extrabold uppercase tracking-wider md-green pb-1 md-rule-b">▲ Highest Accuracy Teams</div>
            <div class="divide-y divide-[#1f1b17]/15">
              ${audit.bestTeams.map(t => `
                <div onclick="${openTeam(t.team)}" class="py-1.5 px-1 md-row cursor-pointer flex items-center justify-between gap-2 text-xs">
                  <div class="flex items-center gap-1.5 min-w-0">
                    ${logoHtml(t.team, 'w-4 h-4')}
                    <span class="font-bold md-ink truncate">${esc(t.team)}</span>
                    ${t.conf ? `<span class="text-[10px] md-mono md-muted shrink-0">(${esc(t.conf)})</span>` : ''}
                  </div>
                  <div class="md-mono text-[11px] shrink-0">
                    <strong class="md-green">${t.winPct.toFixed(0)}%</strong> <span class="md-muted">(${t.w}-${t.g - t.w} • ±${t.marginMae.toFixed(1)})</span>
                  </div>
                </div>
              `).join('') || '<div class="py-2 text-xs md-muted">Not enough games in this window.</div>'}
            </div>
          </div>

          <div class="md-box p-3 space-y-1">
            <div class="text-[10px] md-mono font-extrabold uppercase tracking-wider md-red pb-1 md-rule-b">▼ Toughest / Blind-Spot Teams</div>
            <div class="divide-y divide-[#1f1b17]/15">
              ${audit.worstTeams.map(t => `
                <div onclick="${openTeam(t.team)}" class="py-1.5 px-1 md-row cursor-pointer flex items-center justify-between gap-2 text-xs">
                  <div class="flex items-center gap-1.5 min-w-0">
                    ${logoHtml(t.team, 'w-4 h-4')}
                    <span class="font-bold md-ink truncate">${esc(t.team)}</span>
                    ${t.conf ? `<span class="text-[10px] md-mono md-muted shrink-0">(${esc(t.conf)})</span>` : ''}
                  </div>
                  <div class="md-mono text-[11px] shrink-0">
                    <strong class="md-red">${t.winPct.toFixed(0)}%</strong> <span class="md-muted">(${t.w}-${t.g - t.w} • ±${t.marginMae.toFixed(1)})</span>
                  </div>
                </div>
              `).join('') || '<div class="py-2 text-xs md-muted">Not enough games in this window.</div>'}
            </div>
          </div>
        </div>
      </section>
    `;
  }

  function openModelDossier(modelName) {
    if (!modelName) return;
    hideSuperAllHover();
    ensureStyles();
    const modal = ensureModalDOM();
    STATE.activeModel = modelName;
    STATE.scope = 'window';
    renderModelDossier();
    modal.classList.remove('hidden');
    modal.classList.add('flex');
  }

  function closeModelDossier() {
    const modal = document.getElementById('cbb-model-modal');
    if (modal) {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
    }
  }

  function setScope(scope) {
    STATE.scope = scope === 'all' ? 'all' : 'window';
    renderModelDossier();
  }

  function setConfSort(col) {
    STATE.confSort = col;
    renderModelDossier();
  }

  window.CbbModelDossier = {
    open: openModelDossier,
    close: closeModelDossier,
    showSuperAllHover,
    hideSuperAllHover,
    setScope,
    setConfSort
  };
  window.openModelDossier = openModelDossier;
  window.closeModelDossier = closeModelDossier;
  window.showSuperAllHover = showSuperAllHover;
  window.hideSuperAllHover = hideSuperAllHover;
})();