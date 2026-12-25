// docs/dossier.js — Shared Newsprint "Why #Rank?" Team Dossier for The Consensus CBB
(() => {
  'use strict';

  const STATE = {
    raw: null,
    teamMap: new Map(),
    idMap: new Map(),
    statRanks: new Map(),
    loadingPromise: null,
    activeTeam: null,
    viewMode: 'lineup',       // 'lineup' (default) | 'drivers'
    qualifiedOnly: true       // default to Qualified Only
  };

  const esc = (s) => String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const escJs = (s) => String(s ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'");

  const num = (v, fallback = 0) => (typeof v === 'number' && !isNaN(v) ? v : fallback);

  // -------------------------------------------------------------------------
  // 1. INJECT FONTS, SCOPED NEWSPRINT CSS & MODAL SHELL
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
    if (document.getElementById('cbb-dossier-styles')) return;
    const style = document.createElement('style');
    style.id = 'cbb-dossier-styles';
    style.textContent = `
      #cbb-dossier-modal {
        --d-paper-bg: #f3ede0;
        --d-layer-1: #eae1ce;
        --d-layer-2: #e0d5be;
        --d-ink: #181512;
        --d-sub: #4a443b;
        --d-muted: #6f675b;
        --d-rule: #1f1b17;
        --d-fiber: url("data:image/svg+xml,%3Csvg viewBox='0 0 240 240' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='f'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.88' numOctaves='4' stitchTiles='stitch'/%3E%3CfeColorMatrix type='matrix' values='0.35 0 0 0 0.22  0.30 0 0 0 0.17  0.22 0 0 0 0.11  0 0 0 0.16 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23f)'/%3E%3C/svg%3E");
        --d-pulp: url("data:image/svg+xml,%3Csvg viewBox='0 0 320 320' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='p'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.032' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix type='matrix' values='0.45 0 0 0 0.30  0.38 0 0 0 0.24  0.26 0 0 0 0.15  0 0 0 0.085 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23p)'/%3E%3C/svg%3E");
        position: fixed;
        inset: 0;
        z-index: 60;
        background-color: rgba(24, 21, 18, 0.76) !important;
        backdrop-filter: blur(4px);
        -webkit-backdrop-filter: blur(4px);
        padding: 16px;
        align-items: center;
        justify-content: center;
      }
      #cbb-dossier-modal.hidden { display: none !important; }
      #cbb-dossier-modal.flex { display: flex !important; }
        
      #cbb-dossier-card > *:not(#d-mascot-bg) {
        position: relative;
        z-index: 1;
      }
      #cbb-dossier-card #d-mascot-bg {
        position: absolute;
        inset: 0;
        overflow: hidden;
        pointer-events: none;
        user-select: none;
        z-index: 0;
      }
      #cbb-dossier-card #d-mascot-bg img {
        position: absolute;
        right: -18px;
        top: 26px;
        width: 290px;
        height: 290px;
        object-fit: contain;
        opacity: 0.09;
        mix-blend-mode: multiply;
        filter: grayscale(15%);
      }
      #cbb-dossier-card .cbb-script-mark {
        mix-blend-mode: multiply;
      }

       #cbb-dossier-card {
        position: relative;
        overflow-x: hidden;
        width: 100%;
        max-width: 56rem;
        max-height: 90vh;
        overflow-y: auto;
        padding: 20px 26px;
        background-color: var(--d-paper-bg) !important;
        background-image:
          var(--d-fiber),
          var(--d-pulp),
          repeating-linear-gradient(to bottom, rgba(78, 64, 46, 0.022) 0px, rgba(78, 64, 46, 0.022) 1px, transparent 1px, transparent 4px),
          linear-gradient(to right, rgba(128, 108, 80, 0.11) 0%, rgba(255, 252, 244, 0.18) 8%, rgba(255, 253, 248, 0.06) 50%, rgba(255, 252, 244, 0.16) 92%, rgba(128, 108, 80, 0.11) 100%) !important;
        background-size: 240px 240px, 320px 320px, 100% 4px, 100% 100%;
        color: var(--d-ink) !important;
        border: 1px solid #c9bca2 !important;
        border-radius: 2px;
        box-shadow:
          -6px -5px 0 0 var(--d-layer-1),
          -12px -10px 0 0 var(--d-layer-2),
          0 28px 65px -10px rgba(10, 9, 8, 0.72) !important;
      }

      #cbb-dossier-card .d-headline { font-family: 'Playfair Display', Georgia, serif; color: var(--d-ink) !important; }
      #cbb-dossier-card .d-editorial { font-family: 'Newsreader', Georgia, serif; }
      #cbb-dossier-card .d-mono { font-family: 'JetBrains Mono', ui-monospace, monospace; font-variant-numeric: tabular-nums; }
      #cbb-dossier-card .d-ink { color: var(--d-ink) !important; }
      #cbb-dossier-card .d-sub { color: var(--d-sub) !important; }
      #cbb-dossier-card .d-muted { color: var(--d-muted) !important; }
      #cbb-dossier-card .d-sienna { color: #9a3412 !important; }
      #cbb-dossier-card .d-green { color: #065f46 !important; }
      #cbb-dossier-card .d-blue { color: #075985 !important; }
      #cbb-dossier-card .d-red { color: #9f1239 !important; }

      #cbb-dossier-card .d-rule-b { border-bottom: 1px solid var(--d-rule) !important; }
      #cbb-dossier-card .d-rule-t { border-top: 1px solid var(--d-rule) !important; }
      #cbb-dossier-card .d-rule-soft-t { border-top: 1px solid rgba(31, 27, 23, 0.22) !important; }
      #cbb-dossier-card .d-divide > :not([hidden]) ~ :not([hidden]) { border-top: 1px solid rgba(31, 27, 23, 0.20) !important; }

      @media (min-width: 768px) {
        #cbb-dossier-card .d-md-rule-r { border-right: 1px solid var(--d-rule) !important; }
      }

      #cbb-dossier-card .d-logo-box {
        background-color: #faf6ec !important;
        border: 1px solid rgba(31, 27, 23, 0.30) !important;
      }

      #cbb-dossier-card .d-stat-box {
        background-color: rgba(24, 21, 18, 0.035) !important;
        border: 1px solid rgba(31, 27, 23, 0.22) !important;
        border-radius: 2px;
      }

      #cbb-dossier-card .d-row:hover {
        background-color: rgba(24, 21, 18, 0.055) !important;
      }

      #cbb-dossier-card .d-stamp {
        display: inline-block;
        padding: 2px 7px;
        border-radius: 2px;
        font-family: 'JetBrains Mono', ui-monospace, monospace;
        font-size: 10.5px;
        font-weight: 700;
        text-transform: uppercase;
        line-height: 1.3;
      }
      #cbb-dossier-card .d-stamp-sm {
        padding: 1px 4px;
        font-size: 9px;
      }
      #cbb-dossier-card .d-stamp-all { background: #d1fae5 !important; color: #065f46 !important; border: 1px solid #059669 !important; }
      #cbb-dossier-card .d-stamp-sienna { background: #ffedd5 !important; color: #9a3412 !important; border: 1px solid #c2410c !important; }
      #cbb-dossier-card .d-stamp-blue { background: #e0f2fe !important; color: #075985 !important; border: 1px solid #0284c7 !important; }
      #cbb-dossier-card .d-stamp-total { background: #fef3c7 !important; color: #92400e !important; border: 1px solid #d97706 !important; }
      #cbb-dossier-card .d-stamp-wrong { background: #ffe4e6 !important; color: #9f1239 !important; border: 1px solid #e11d48 !important; }
      #cbb-dossier-card .d-stamp-muted { background: #e8e0ce !important; color: #4a443b !important; border: 1px solid #9c917d !important; }

      #cbb-dossier-card .d-btn-secondary {
        background-color: var(--d-layer-1) !important;
        color: var(--d-ink) !important;
        border: 1px solid rgba(31, 27, 23, 0.55) !important;
        border-radius: 2px;
        text-decoration: none;
      }
      #cbb-dossier-card .d-btn-secondary:hover { background-color: var(--d-layer-2) !important; }

      #cbb-dossier-card .d-btn-primary {
        background-color: #9a3412 !important;
        color: #f8f4eb !important;
        border: 1px solid #7c2d12 !important;
        border-radius: 2px;
        text-decoration: none;
      }
      #cbb-dossier-card .d-btn-primary:hover { background-color: #7c2d12 !important; }
    `;
    document.head.appendChild(style);
  }

  function ensureModalDOM() {
    let modal = document.getElementById('cbb-dossier-modal');
    if (modal) return modal;

    // Hide any legacy slate #team-modal so it never collides
    const legacy = document.getElementById('team-modal');
    if (legacy) legacy.classList.add('hidden');

    modal = document.createElement('div');
    modal.id = 'cbb-dossier-modal';
    modal.className = 'hidden';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.innerHTML = `
      <div id="cbb-dossier-card" class="space-y-4">
        <div id="d-mascot-bg" aria-hidden="true"></div>

        <div class="d-rule-b pb-1.5 flex items-center justify-between text-[10px] d-mono uppercase tracking-[0.14em] d-muted">
          <span class="font-bold d-sienna">● The Consensus • Team Scouting Dossier</span>
          <span>2026-27 Division I File</span>
        </div>

        <div class="flex items-start justify-between gap-4 d-rule-b pb-4">
          <div class="flex items-center gap-3.5 min-w-0">
            <div id="d-logo-wrap" class="hidden w-14 h-14 p-1.5 d-logo-box shrink-0 flex items-center justify-center">
              <img id="d-logo-img" src="" alt="" class="w-full h-full object-contain" />
            </div>
            <div class="min-w-0">
              <div id="d-badges" class="flex flex-wrap items-center gap-1.5"></div>
              <div id="d-script-wrap" class="hidden mt-1.5 mb-0.5"></div>
              <h2 id="d-name" class="d-headline font-black text-2xl sm:text-3xl mt-1 leading-tight">Team Name</h2>
              <p id="d-sub" class="text-xs d-sub d-mono mt-0.5">Conference • Record</p>
            </div>
          </div>
          <button type="button" id="d-close-btn" class="d-btn-secondary px-3 py-1.5 text-xs d-mono font-bold shrink-0 transition cursor-pointer">
            ✕ Close
          </button>
        </div>

        <div id="d-content" class="space-y-4"></div>
      </div>
    `;

    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeDossier();
    });
    document.body.appendChild(modal);

    const closeBtn = document.getElementById('d-close-btn');
    if (closeBtn) closeBtn.addEventListener('click', closeDossier);

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeDossier();
    });

    return modal;
  }

  // -------------------------------------------------------------------------
  // 2. DATA INDEXING & NATIONAL STAT RANKS
  // -------------------------------------------------------------------------
  function indexData(payload) {
    if (!payload || !Array.isArray(payload.teams) || payload.teams.length === 0) return;

    const teams = payload.teams;
    teams.forEach((t) => {
      if (typeof t.net_score !== 'number' || isNaN(t.net_score)) {
        t.net_score = Number(((num(t.con_net) + num(t.live_net)) / 2).toFixed(2));
      }
      t.av_ortg = Number(((num(t.con_ortg) + num(t.live_ortg)) / 2).toFixed(2));
      t.av_drtg = Number(((num(t.con_drtg) + num(t.live_drtg)) / 2).toFixed(2));
    });

    [...teams].sort((a, b) => b.net_score - a.net_score).forEach((t, i) => {
      if (typeof t.av_rk !== 'number' || isNaN(t.av_rk)) t.av_rk = i + 1;
    });

    STATE.raw = {
      teams,
      games: Array.isArray(payload.games) ? payload.games : [],
      external_rankings: payload.external_rankings || {}
    };

    STATE.teamMap = new Map();
    STATE.idMap = new Map();
    STATE.statRanks = new Map();

    teams.forEach((t) => {
      const k = String(t.team || '').toLowerCase();
      STATE.teamMap.set(k, t);
      if (t.espn_name) STATE.teamMap.set(String(t.espn_name).toLowerCase(), t);
      if (t.id !== undefined && t.id !== null) STATE.idMap.set(String(t.id), t);
      STATE.statRanks.set(k, {});
    });

    const specs = [
      { key: 'efg_pct',     dir: 'desc', positiveOnly: true },
      { key: 'opp_efg_pct', dir: 'asc',  positiveOnly: true },
      { key: 'three_pct',   dir: 'desc', positiveOnly: true },
      { key: 'two_pct',     dir: 'desc', positiveOnly: true },
      { key: 'ft_pct',      dir: 'desc', positiveOnly: true },
      { key: 'tov_pct',     dir: 'asc',  positiveOnly: true },
      { key: 'opp_tov_pct', dir: 'desc', positiveOnly: true },
      { key: 'orb_pct',     dir: 'desc', positiveOnly: true },
      { key: 'opp_orb_pct', dir: 'asc',  positiveOnly: true },
      { key: 'ftr',         dir: 'desc', positiveOnly: true },
      { key: 'opp_ftr',     dir: 'asc',  positiveOnly: true },
      { key: 'ast',         dir: 'desc', positiveOnly: true },
      { key: 'sos',         dir: 'desc', positiveOnly: false },
      { key: 'pd',          dir: 'desc', positiveOnly: false }
    ];

    specs.forEach(({ key, dir, positiveOnly }) => {
      const valid = teams.filter((t) => {
        const v = t[key];
        if (typeof v !== 'number' || isNaN(v)) return false;
        if (positiveOnly && v <= 0) return false;
        return true;
      });
      valid.sort((a, b) => (dir === 'desc' ? b[key] - a[key] : a[key] - b[key]));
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
    if (!STATE.loadingPromise) {
      STATE.loadingPromise = fetch(`data.json?v=${Date.now()}`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((payload) => {
          if (payload && Array.isArray(payload.teams)) indexData(payload);
          return Boolean(STATE.raw);
        })
        .catch(() => false);
    }
    return STATE.loadingPromise;
  }

  // -------------------------------------------------------------------------
  // 3. "WHY #<AV_RK>?" & SEASON RESUME BUILDERS
  // -------------------------------------------------------------------------
  function logoHtml(name, size = 'w-4 h-4') {
    const t = STATE.teamMap.get(String(name || '').toLowerCase());
    const src = (window.CbbMarks ? window.CbbMarks.getLogo(t) : t?.logo) || '';
    if (!src) return '';
    return `<span class="${size} inline-flex items-center justify-center shrink-0">
      <img src="${esc(src)}" alt="" loading="lazy" onerror="this.parentElement.style.display='none'" class="w-full h-full object-contain" />
    </span>`;
  }

  function getTeamResumeGames(teamName) {
    const key = String(teamName || '').toLowerCase();
    const seen = new Set();
    const wins = [];
    const losses = [];

    (STATE.raw?.games || []).forEach((g) => {
      if (typeof g.s1 !== 'number' || typeof g.s2 !== 'number' || (g.s1 === 0 && g.s2 === 0)) return;
      const t1Low = String(g.t1 || '').toLowerCase();
      const t2Low = String(g.t2 || '').toLowerCase();
      if (t1Low !== key && t2Low !== key) return;

      const pairKey = `${g.d}|${[t1Low, t2Low].sort().join('|')}`;
      if (seen.has(pairKey)) return;
      seen.add(pairKey);

      const isT1 = t1Low === key;
      const myScore = isT1 ? g.s1 : g.s2;
      const oppScore = isT1 ? g.s2 : g.s1;
      const oppName = isT1 ? g.t2 : g.t1;
      const oppObj = STATE.teamMap.get(oppName.toLowerCase());
      const oppRk = oppObj ? oppObj.av_rk : 366;
      const entry = {
        date: g.d || '',
        oppName,
        oppRk,
        oppConf: oppObj ? oppObj.conf_short : '',
        myScore,
        oppScore,
        margin: myScore - oppScore
      };
      if (myScore > oppScore) wins.push(entry);
      else losses.push(entry);
    });

    wins.sort((a, b) => a.oppRk - b.oppRk || b.margin - a.margin);
    losses.sort((a, b) => b.oppRk - a.oppRk || a.margin - b.margin);

    return {
      topWins: wins.slice(0, 3),
      worstLosses: losses.slice(0, 3),
      loggedWins: wins.length,
      loggedLosses: losses.length
    };
  }

  function buildWhyRankAnalysis(t) {
    const ranks = STATE.statRanks.get(String(t.team || '').toLowerCase()) || {};
    const totalN = STATE.raw?.teams?.length || 365;

    const makeItem = (label, val, fmt, rk) => {
      if (!rk || typeof val !== 'number' || isNaN(val)) return null;
      let tone = 'neutral';
      if (rk <= Math.round(totalN * 0.25)) tone = 'strength';
      else if (rk >= Math.round(totalN * 0.65)) tone = 'drag';
      return { label, valStr: fmt(val), rk, tone };
    };

    const statPool = [
      makeItem('Shooting (eFG%)',   t.efg_pct,     (v) => `${v.toFixed(1)}%`, ranks.efg_pct),
      makeItem('Shot Defense',      t.opp_efg_pct, (v) => `${v.toFixed(1)}%`, ranks.opp_efg_pct),
      makeItem('3-Point %',         t.three_pct,   (v) => `${v.toFixed(1)}%`, ranks.three_pct),
      makeItem('2-Point %',         t.two_pct,     (v) => `${v.toFixed(1)}%`, ranks.two_pct),
      makeItem('Free Throw %',      t.ft_pct,      (v) => `${v.toFixed(1)}%`, ranks.ft_pct),
      makeItem('Ball Security',     t.tov_pct,     (v) => `${v.toFixed(1)}%`, ranks.tov_pct),
      makeItem('Forced TOV%',       t.opp_tov_pct, (v) => `${v.toFixed(1)}%`, ranks.opp_tov_pct),
      makeItem('Off. Rebounding',   t.orb_pct,     (v) => `${v.toFixed(1)}%`, ranks.orb_pct),
      makeItem('Def. Rebounding',   t.opp_orb_pct, (v) => `${v.toFixed(1)}%`, ranks.opp_orb_pct),
      makeItem('Free Throw Rate',   t.ftr,         (v) => `${v.toFixed(1)}%`, ranks.ftr),
      makeItem('Foul Discipline',   t.opp_ftr,     (v) => `${v.toFixed(1)}%`, ranks.opp_ftr),
      makeItem('Assists / G',       t.ast,         (v) => v.toFixed(1),       ranks.ast),
      makeItem('Strength of Sched', t.sos,         (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}`, ranks.sos),
      makeItem('Scoring Margin',    t.pd,          (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}`, ranks.pd)
    ].filter(Boolean);

    const byBest = [...statPool].sort((a, b) => a.rk - b.rk);
    const byWorst = [...statPool].sort((a, b) => b.rk - a.rk);

    const picked = [];
    const addUnique = (item) => {
      if (item && !picked.some((x) => x.label === item.label)) picked.push(item);
    };

    const isUpperHalf = t.av_rk <= Math.round(totalN / 2);
    if (isUpperHalf) {
      byBest.slice(0, 4).forEach(addUnique);
      byWorst.slice(0, 2).forEach(addUnique);
    } else {
      byWorst.slice(0, 4).forEach(addUnique);
      byBest.slice(0, 2).forEach(addUnique);
    }
    for (const item of (isUpperHalf ? byBest : byWorst)) {
      if (picked.length >= 6) break;
      addUnique(item);
    }

    const keyStats = picked.slice(0, 6);

    let summary = `${t.team} holds a ${num(t.net_score) >= 0 ? '+' : ''}${num(t.net_score).toFixed(2)} AV Poll Net Score.`;
    if (byBest.length >= 2 && byWorst.length >= 2) {
      if (t.av_rk <= 50) {
        const s1 = byBest[0], s2 = byBest[1], w1 = byWorst[0];
        summary = `${t.team} sits at #${t.av_rk} behind elite ${s1.label} (#${s1.rk}) and ${s2.label} (#${s2.rk})${w1 && w1.rk > 120 ? `, with ${w1.label} (#${w1.rk}) the primary area to watch` : ''}.`;
      } else if (t.av_rk <= 180) {
        const s1 = byBest[0], s2 = byBest[1], w1 = byWorst[0];
        summary = `${t.team}'s #${t.av_rk} profile is anchored by ${s1.label} (#${s1.rk}) and ${s2.label} (#${s2.rk}), while ${w1.label} (#${w1.rk}) keeps them from climbing higher.`;
      } else {
        const w1 = byWorst[0], w2 = byWorst[1], s1 = byBest[0];
        summary = `${t.team}'s #${t.av_rk} standing is weighed down primarily by ${w1.label} (#${w1.rk}) and ${w2.label} (#${w2.rk})${s1 && s1.rk <= 160 ? `, partially offset by ${s1.label} (#${s1.rk})` : ''}.`;
      }
    }

    if (num(t.inj_delta_pct) <= -1.0) {
      summary += ` Roster injuries (${num(t.inj_delta_pct).toFixed(1)}% Live Δ) also factor into their current standing.`;
    }

    return { keyStats, summary };
  }

  // -------------------------------------------------------------------------
  // 4. OPEN & CLOSE MODAL
  // -------------------------------------------------------------------------
  function resolveTeam(input) {
    if (!input) return null;
    if (typeof input === 'object' && input.team) {
      return STATE.teamMap.get(String(input.team).toLowerCase()) || input;
    }
    const key = String(input).trim();
    return STATE.teamMap.get(key.toLowerCase()) || STATE.idMap.get(key) || null;
  }

  function setDossierView(mode) {
    STATE.viewMode = mode === 'drivers' ? 'drivers' : 'lineup';
    if (STATE.activeTeam) renderDossierBody(STATE.activeTeam);
  }

  function setDossierQualOnly(checked) {
    STATE.qualifiedOnly = Boolean(checked);
    if (STATE.activeTeam) renderDossierBody(STATE.activeTeam);
  }function setDossierView(mode) {
    STATE.viewMode = mode === 'drivers' ? 'drivers' : 'lineup';
    if (STATE.activeTeam) renderDossierBody(STATE.activeTeam);
  }

  function setDossierQualOnly(checked) {
    STATE.qualifiedOnly = Boolean(checked);
    if (STATE.activeTeam) renderDossierBody(STATE.activeTeam);
  }

  function renderDossierBody(t) {
    const { keyStats, summary } = buildWhyRankAnalysis(t);
    const resume = getTeamResumeGames(t.team);

    const renderResumeRow = (g, isWin) => {
      const shortDate = g.date ? g.date.slice(5) : '';
      const rkBadge = g.oppRk <= 365 ? `#${g.oppRk}` : 'NR';
      return `
        <div onclick="window.openTeamModalByName('${escJs(g.oppName)}')" class="py-1.5 px-1 d-row cursor-pointer transition flex items-center justify-between gap-2 text-xs">
          <div class="flex items-center gap-1.5 min-w-0">
            ${logoHtml(g.oppName, 'w-4 h-4')}
            <span class="d-mono text-[10px] font-bold d-muted shrink-0">${rkBadge}</span>
            <span class="font-bold d-ink truncate">${esc(g.oppName)}</span>
            ${g.oppConf ? `<span class="text-[10px] d-mono d-muted shrink-0">(${esc(g.oppConf)})</span>` : ''}
          </div>
          <div class="flex items-center gap-2 shrink-0 d-mono">
            <span onclick="event.stopPropagation(); if (window.openGameDossier) window.openGameDossier({ d: '${escJs(g.date)}', t1: '${escJs(t.team)}', t2: '${escJs(g.oppName)}', completed: true });"
                  title="Open Game Dossier &amp; Box Score"
                  class="font-extrabold underline decoration-dotted underline-offset-2 ${isWin ? 'd-green' : 'd-red'}">${isWin ? 'W' : 'L'} ${g.myScore}-${g.oppScore}</span>
            ${shortDate ? `<span class="text-[10px] d-muted">${esc(shortDate)}</span>` : ''}
          </div>
        </div>
      `;
    };

    const totalLogged = resume.loggedWins + resume.loggedLosses;
    const loggedNote = totalLogged > 0
      ? `Based on ${totalLogged} logged D1 game${totalLogged === 1 ? '' : 's'} (${resume.loggedWins}-${resume.loggedLosses})`
      : 'No graded D1 games logged in data.json yet';

    const curPage = (window.location.pathname.split('/').pop() || 'index.html').toLowerCase();
    const secondaryLink = curPage === 'ratings.html'
      ? `<a href="bracket.html" class="d-btn-secondary px-3 py-1.5 text-xs d-mono font-bold transition">2027 Bracket →</a>`
      : `<a href="ratings.html" class="d-btn-secondary px-3 py-1.5 text-xs d-mono font-bold transition">Open Full Ratings →</a>`;

    const roster = window.CbbPlayerDossier ? window.CbbPlayerDossier.getTeamRoster(t.team) : [];
    const lineupReady = Boolean(window.CbbPlayerDossier && roster.length > 0);

    const viewSwitcherHtml = `
      <div class="flex flex-wrap items-center justify-between gap-2 d-rule-b pb-2.5">
        <div class="inline-flex p-0.5 border border-[#1f1b17]/40 bg-[#181512]/5 rounded-sm gap-0.5">
          <button type="button" onclick="window.CbbDossier.setView('lineup')"
                  class="px-3 py-1 text-[11px] d-mono font-bold uppercase cursor-pointer ${STATE.viewMode === 'lineup' ? 'bg-[#181512] text-[#f3ede0]' : 'text-[#4a443b] hover:text-[#181512]'}">
            🏀 Starting Lineup &amp; Bench
          </button>
          <button type="button" onclick="window.CbbDossier.setView('drivers')"
                  class="px-3 py-1 text-[11px] d-mono font-bold uppercase cursor-pointer ${STATE.viewMode === 'drivers' ? 'bg-[#181512] text-[#f3ede0]' : 'text-[#4a443b] hover:text-[#181512]'}">
            Why #${t.av_rk}? &amp; Resume
          </button>
        </div>
        ${STATE.viewMode === 'lineup' ? `
          <label class="inline-flex items-center gap-1.5 text-[11px] d-mono font-bold d-sub cursor-pointer">
            <input type="checkbox" ${STATE.qualifiedOnly ? 'checked' : ''}
                   onchange="window.CbbDossier.setQualOnly(this.checked)" style="accent-color:#9a3412;" />
            <span>Qualified Only</span>
          </label>
        ` : `<span class="text-[10.5px] d-mono d-muted">AV Poll Net Score: <strong class="d-ink">${num(t.net_score) >= 0 ? '+' : ''}${num(t.net_score).toFixed(2)}</strong></span>`}
      </div>
    `;

    const driversSectionHtml = `
      <section class="space-y-3.5 d-rule-b pb-4">
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <span class="text-[10px] d-mono font-bold uppercase tracking-[0.14em] d-sienna">Rating Drivers &amp; Resume Breakdown</span>
            <h3 class="d-headline font-black text-xl sm:text-2xl leading-tight">Why #${t.av_rk}?</h3>
          </div>
          <span class="text-[10.5px] d-mono d-muted">AV Poll Net Score: <strong class="d-ink">${num(t.net_score) >= 0 ? '+' : ''}${num(t.net_score).toFixed(2)}</strong></span>
        </div>

        <p class="d-editorial italic text-sm sm:text-[15px] d-sub leading-snug">${esc(summary)}</p>

        <div>
          <div class="text-[10px] d-mono font-bold uppercase tracking-[0.14em] d-muted mb-1.5">
            Key Contributing Stats (National Rank out of ${STATE.raw.teams.length})
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
            ${keyStats.map((st) => {
              const tagCls = st.tone === 'strength' ? 'd-stamp-all' : (st.tone === 'drag' ? 'd-stamp-wrong' : 'd-stamp-muted');
              const tagLbl = st.tone === 'strength' ? 'STRENGTH' : (st.tone === 'drag' ? 'DRAG' : 'NEUTRAL');
              const valCls = st.tone === 'strength' ? 'd-green' : (st.tone === 'drag' ? 'd-red' : 'd-ink');
              return `
                <div class="d-stat-box p-2.5 flex flex-col justify-between space-y-1">
                  <div class="flex items-center justify-between gap-1">
                    <span class="text-[10px] d-mono font-bold uppercase d-sub truncate">${esc(st.label)}</span>
                    <span class="d-stamp d-stamp-sm ${tagCls}">${tagLbl}</span>
                  </div>
                  <div class="flex items-baseline justify-between gap-2 d-mono">
                    <span class="text-base font-extrabold ${valCls}">${esc(st.valStr)}</span>
                    <span class="text-xs font-bold d-ink">#${st.rk}</span>
                  </div>
                </div>`;
            }).join('')}
          </div>
        </div>

        <div class="pt-1">
          <div class="flex flex-wrap items-center justify-between gap-1 mb-2">
            <span class="text-[10px] d-mono font-bold uppercase tracking-[0.14em] d-muted">Season Resume • Click any opponent to inspect</span>
            <span class="text-[10px] d-mono d-muted">${esc(loggedNote)}</span>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 d-rule-t">
            <div class="md:pr-4 d-md-rule-r pt-2 pb-3 md:pb-0">
              <div class="text-[10px] d-mono font-extrabold uppercase tracking-[0.14em] d-green pb-1 d-rule-b">▲ Top Wins</div>
              <div class="d-divide">
                ${resume.topWins.length
                  ? resume.topWins.map((g) => renderResumeRow(g, true)).join('')
                  : `<div class="py-2.5 text-xs d-editorial italic d-muted">No logged D1 wins yet.</div>`}
              </div>
            </div>

            <div class="md:pl-4 pt-2 d-rule-soft-t md:border-t-0">
              <div class="text-[10px] d-mono font-extrabold uppercase tracking-[0.14em] d-red pb-1 d-rule-b">▼ Worst Losses</div>
              <div class="d-divide">
                ${resume.worstLosses.length
                  ? resume.worstLosses.map((g) => renderResumeRow(g, false)).join('')
                  : `<div class="py-2.5 text-xs d-editorial italic d-muted">${num(t.l) === 0 ? 'Undefeated so far.' : 'No logged D1 losses yet.'}</div>`}
              </div>
            </div>
          </div>
        </div>
      </section>
    `;

    const activePanelHtml = STATE.viewMode === 'lineup'
      ? (lineupReady
          ? `<section class="d-rule-b pb-4">${window.CbbPlayerDossier.renderLineupCourtHtml(t, roster, { qualifiedOnly: STATE.qualifiedOnly })}</section>`
          : `<div class="d-stat-box p-6 text-center text-xs d-mono d-muted">Loading team roster &amp; court colors...</div>`)
      : driversSectionHtml;

    document.getElementById('d-content').innerHTML = `
      <!-- RATING PROFILES -->
      <div class="grid grid-cols-1 md:grid-cols-2 d-rule-b pb-4">
        <div class="md:pr-5 d-md-rule-r pb-3.5 md:pb-0 space-y-2">
          <div class="text-[10px] d-mono font-extrabold uppercase tracking-[0.14em] d-sienna">Consensus Profile (4-System Blend)</div>
          <div class="grid grid-cols-3 gap-2 d-mono">
            <div>
              <div class="text-[10px] d-muted uppercase">Net Rtg</div>
              <div class="text-lg font-extrabold d-ink">${num(t.con_net) >= 0 ? '+' : ''}${num(t.con_net).toFixed(2)}</div>
              <div class="text-[10px] d-muted">Rank #${t.con_rk}</div>
            </div>
            <div>
              <div class="text-[10px] d-muted uppercase">Con ORtg</div>
              <div class="text-lg font-extrabold d-green">${num(t.con_ortg).toFixed(1)}</div>
              <div class="text-[10px] d-muted">#${t.con_ortg_rk || '-'}</div>
            </div>
            <div>
              <div class="text-[10px] d-muted uppercase">Con DRtg</div>
              <div class="text-lg font-extrabold d-blue">${num(t.con_drtg).toFixed(1)}</div>
              <div class="text-[10px] d-muted">#${t.con_drtg_rk || '-'}</div>
            </div>
          </div>
          <div class="text-[11px] d-sub d-mono pt-2 d-rule-soft-t">
            KP <strong class="d-ink">#${t.kp_rk || '-'}</strong> • EM <strong class="d-ink">#${t.em_rk || '-'}</strong> • BPI <strong class="d-ink">#${t.bpi_rk || '-'}</strong> • ELO <strong class="d-ink">#${t.elo_rk || '-'}</strong>
          </div>
        </div>

        <div class="md:pl-5 pt-3.5 md:pt-0 d-rule-soft-t md:border-t-0 space-y-2">
          <div class="text-[10px] d-mono font-extrabold uppercase tracking-[0.14em] d-blue">Live Profile (Injury-Adjusted)</div>
          <div class="grid grid-cols-3 gap-2 d-mono">
            <div>
              <div class="text-[10px] d-muted uppercase">Live Net</div>
              <div class="text-lg font-extrabold d-ink">${num(t.live_net) >= 0 ? '+' : ''}${num(t.live_net).toFixed(2)}</div>
              <div class="text-[10px] d-muted">Rank #${t.live_rk}</div>
            </div>
            <div>
              <div class="text-[10px] d-muted uppercase">Live ORtg</div>
              <div class="text-lg font-extrabold d-green">${num(t.live_ortg).toFixed(1)}</div>
              <div class="text-[10px] d-muted">#${t.live_ortg_rk || '-'}</div>
            </div>
            <div>
              <div class="text-[10px] d-muted uppercase">Live DRtg</div>
              <div class="text-lg font-extrabold d-blue">${num(t.live_drtg).toFixed(1)}</div>
              <div class="text-[10px] d-muted">#${t.live_drtg_rk || '-'}</div>
            </div>
          </div>
          <div class="text-[11px] d-sub d-mono pt-2 d-rule-soft-t">
            Con Tempo: <strong class="d-ink">${num(t.con_tempo).toFixed(1)}</strong> • Live Tempo: <strong class="d-ink">${num(t.live_tempo).toFixed(1)}</strong> • Injury Δ: <strong class="${num(t.inj_delta_pct) < 0 ? 'd-red' : 'd-ink'}">${num(t.inj_delta_pct).toFixed(2)}%</strong>
          </div>
        </div>
      </div>

      ${viewSwitcherHtml}
      ${activePanelHtml}

      <!-- ACTION FOOTER -->
      <div class="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <span class="text-[10.5px] d-mono d-muted">Press Esc or click outside to close</span>
        <div class="flex flex-wrap items-center gap-2">
          <a href="teams.html?team=${encodeURIComponent(t.team)}" class="d-btn-secondary px-3 py-1.5 text-xs d-mono font-bold transition">
            Team Roster →
          </a>
          <a href="schedule.html?team=${encodeURIComponent(t.team)}" class="d-btn-secondary px-3 py-1.5 text-xs d-mono font-bold transition">
            Full Schedule →
          </a>
          ${secondaryLink}
          <a href="teams.html?a=${encodeURIComponent(t.team)}&tab=compare" class="d-btn-primary px-3.5 py-1.5 text-xs d-mono font-bold transition">
            Sim Matchup →
          </a>
        </div>
      </div>
    `;
  }

  async function openDossier(teamInput) {
    ensureFonts();
    ensureStyles();
    const modal = ensureModalDOM();

    const ok = await ensureDataLoaded();
    if (!ok) return;

    const t = resolveTeam(teamInput);
    if (!t) return;

    STATE.activeTeam = t;
    STATE.viewMode = 'lineup';
    STATE.qualifiedOnly = true;

    const logoWrap = document.getElementById('d-logo-wrap');
    const logoImg = document.getElementById('d-logo-img');
    const activeLogo = (window.CbbMarks ? window.CbbMarks.getLogo(t) : t.logo) || '';
    if (activeLogo && logoWrap && logoImg) {
      logoImg.src = activeLogo;
      logoImg.alt = `${t.team} logo`;
      logoWrap.classList.remove('hidden');
    } else if (logoWrap) {
      logoWrap.classList.add('hidden');
    }

    const mascotBg = document.getElementById('d-mascot-bg');
    if (mascotBg) {
      const wmUrl = window.CbbMarks ? window.CbbMarks.getMascotWatermark(t) : '';
      mascotBg.innerHTML = wmUrl
        ? `<img src="${esc(wmUrl)}" alt="" loading="lazy" onerror="this.remove()" />`
        : '';
    }

    const scriptWrap = document.getElementById('d-script-wrap');
    if (scriptWrap) {
      const scriptMarkup = window.CbbMarks
        ? window.CbbMarks.renderScriptHtml(t, { height: 26, align: 'left' })
        : '';
      scriptWrap.innerHTML = scriptMarkup;
      scriptWrap.classList.toggle('hidden', !scriptMarkup);
    }

    const ext = STATE.raw.external_rankings || {};
    const netRk = ext.net?.[t.team];
    const apRk = ext.ap?.[t.team];

    document.getElementById('d-name').textContent = t.espn_name || t.team;
    document.getElementById('d-sub').textContent =
      `${t.conf || 'D1'} • Record: ${num(t.w)}-${num(t.l)} (${(num(t.wl_pct) * 100).toFixed(1)}%) • Proj Conf: ${t.proj_conf_wl || 'N/A'}`;

    document.getElementById('d-badges').innerHTML = `
      <span class="d-stamp d-stamp-all">AV Poll #${t.av_rk}</span>
      <span class="d-stamp d-stamp-sienna">Consensus #${t.con_rk}</span>
      <span class="d-stamp d-stamp-blue">Live #${t.live_rk}</span>
      ${netRk ? `<span class="d-stamp d-stamp-muted">${esc(ext.net_label || 'NET')} #${netRk}</span>` : ''}
      ${apRk ? `<span class="d-stamp d-stamp-total">${apRk <= 25 ? 'AP #' + apRk : 'AP RV'}</span>` : ''}
      ${num(t.inj_delta_pct) < 0 ? `<span class="d-stamp d-stamp-wrong">Injury Δ ${num(t.inj_delta_pct).toFixed(2)}%</span>` : ''}
    `;

    renderDossierBody(t);
    modal.classList.remove('hidden');
    modal.classList.add('flex');

    // Hydrate players.json + ESPN colors if not loaded yet on this page
    if (window.CbbPlayerDossier) {
      const hasRoster = window.CbbPlayerDossier.getTeamRoster(t.team).length > 0;
      if (!hasRoster || !t.color) {
        Promise.all([
          window.CbbPlayerDossier.ensureLoaded(),
          window.CbbPlayerDossier.ensureTeamColors()
        ]).then(() => {
          if (STATE.activeTeam === t) renderDossierBody(t);
        });
      }
    }
  }

  function closeDossier() {
    const modal = document.getElementById('cbb-dossier-modal');
    if (modal) {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
    }
    const legacy = document.getElementById('team-modal');
    if (legacy) {
      legacy.classList.add('hidden');
      legacy.classList.remove('flex');
    }
    if (window.CbbPlayerDossier?.hideHoverTip) window.CbbPlayerDossier.hideHoverTip();
  }

  window.addEventListener('cbb:markschange', () => {
    const modal = document.getElementById('cbb-dossier-modal');
    if (modal && !modal.classList.contains('hidden') && STATE.activeTeam) {
      openDossier(STATE.activeTeam);
    }
  });

  window.CbbDossier = {
    init: indexData,
    open: openDossier,
    close: closeDossier,
    setView: setDossierView,
    setQualOnly: setDossierQualOnly
  };
  window.openTeamModalByName = openDossier;
  window.openTeamModal = openDossier;
  window.openTeamModalById = openDossier;
  window.closeTeamModal = closeDossier;
})();