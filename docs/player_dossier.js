// docs/player_dossier.js — Shared Newsprint Player Scouting Dossier, Hover Card, Half-Court Lineup & Archetype Legend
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
    activeMetric: 'bpm',
    chartInstance: null
  };

  const METRIC_META = {
    pts:         { label: 'PPG',          full: 'Points Per Game',                          fmt: (v) => v.toFixed(1) },
    treb:        { label: 'RPG',          full: 'Rebounds Per Game',                        fmt: (v) => v.toFixed(1) },
    ast:         { label: 'APG',          full: 'Assists Per Game',                         fmt: (v) => v.toFixed(1) },
    o_rtg:       { label: 'ORtg',         full: 'Offensive Rating',                         fmt: (v) => v.toFixed(1) },
    e_fg:        { label: 'eFG%',         full: 'Effective FG%',                            fmt: (v) => `${v.toFixed(1)}%` },
    three_p_pct: { label: '3P%',          full: '3-Point Shooting %',                       fmt: (v) => `${v.toFixed(1)}%` },
    ast_pct:     { label: 'AST%',         full: 'Assist Rate',                              fmt: (v) => `${v.toFixed(1)}%` },
    to_pct:      { label: 'TOV%',         full: 'Turnover Rate (Lower = Better)',           fmt: (v) => `${v.toFixed(1)}%` },
    drb_pct:     { label: 'DRB%',         full: 'Defensive Rebound %',                      fmt: (v) => `${v.toFixed(1)}%` },
    blk_pct:     { label: 'BLK%',         full: 'Block Rate',                               fmt: (v) => `${v.toFixed(1)}%` },
    porpag:      { label: 'PORPAGATU!',   full: 'PORPAGATU! (Off. Pts Over Replacement)',   fmt: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}` },
    dporpag:     { label: 'D-PORPAGATU!', full: 'D-PORPAGATU! (Def. Pts Over Replacement)', fmt: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}` },
    bpm:         { label: 'BPM',          full: 'Box Plus-Minus',                           fmt: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}` },
    ts_pct:      { label: 'TS%',          full: 'True Shooting %',                          fmt: (v) => `${v.toFixed(1)}%` },
    two_p_pct:   { label: '2P%',          full: '2-Point %',                                fmt: (v) => `${v.toFixed(1)}%` },
    ft_pct:      { label: 'FT%',          full: 'Free Throw %',                             fmt: (v) => `${v.toFixed(1)}%` },
    rim_pct:     { label: 'Rim%',         full: 'At-Rim Finishing %',                       fmt: (v) => `${v.toFixed(1)}%` },
    orb_pct:     { label: 'ORB%',         full: 'Offensive Rebound %',                      fmt: (v) => `${v.toFixed(1)}%` },
    stl_pct:     { label: 'STL%',         full: 'Steal Rate',                               fmt: (v) => `${v.toFixed(1)}%` },
    ftr:         { label: 'FTr',          full: 'Free Throw Rate',                          fmt: (v) => `${v.toFixed(1)}%` },
    dbpm:        { label: 'DBPM',         full: 'Defensive BPM',                            fmt: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}` },
    obpm:        { label: 'OBPM',         full: 'Offensive BPM',                            fmt: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}` },
    gmsc:        { label: 'GmSc',         full: 'Avg Hollinger Game Score',                 fmt: (v) => v.toFixed(1) },
    em_bpr:      { label: 'BPR',          full: 'EvanMiya BPR',                             fmt: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}` },
    em_obpr:     { label: 'OBPR',         full: 'EvanMiya Offensive BPR',                   fmt: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}` },
    em_dbpr:     { label: 'DBPR',         full: 'EvanMiya Defensive BPR',                   fmt: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}` }
  };

  const POSITION_GRID_METRICS = {
    Guard: ['ast_pct', 'to_pct', 'three_p_pct', 'ts_pct', 'ft_pct', 'stl_pct'],
    Wing:  ['e_fg', 'three_p_pct', 'two_p_pct', 'ftr', 'drb_pct', 'bpm'],
    Big:   ['two_p_pct', 'rim_pct', 'orb_pct', 'drb_pct', 'blk_pct', 'dbpm']
  };

  const HISTORY_TABS = [
    'bpm', 'em_bpr', 'gmsc', 'porpag', 'dporpag', 'pts', 'treb', 'ast',
    'o_rtg', 'e_fg', 'three_p_pct', 'ast_pct', 'to_pct', 'drb_pct', 'blk_pct'
  ];

  const LEVEL_TIERS = [
    { tier: 5, label: 'All-American',   band: 'Top 1.5% (~Top 50 D-I)',       desc: 'National Player of the Year contenders and consensus All-America caliber stars.',           cls: 'cbb-lvl-5', icon: '★' },
    { tier: 4, label: 'Draft Pick',     band: 'Top 1.5%–5% (~#51–#175)',      desc: 'Pro-caliber impact players and premier high-major difference-makers.',                      cls: 'cbb-lvl-4', icon: '◆' },
    { tier: 3, label: 'All-Conference', band: 'Top 5%–15% (~#176–#530)',      desc: 'All-League stalwarts, high-major core starters, and dominant mid-major stars.',             cls: 'cbb-lvl-3', icon: '▲' },
    { tier: 2, label: 'Starter',        band: 'Top 15%–40% (~#531–#1,425)',   desc: 'Dependable, above-average Division I starters who win their minutes.',                      cls: 'cbb-lvl-2', icon: '●' },
    { tier: 1, label: 'Average',        band: 'Top 40%–75% (~#1,426–#2,675)', desc: 'Solid rotation regulars and situational specialists around D-I median impact.',             cls: 'cbb-lvl-1', icon: '▪' },
    { tier: 0, label: 'Benchwarmer',    band: 'Bottom 25% or <15% Min',       desc: 'Deep-bench reserves, low-sample players, or struggling rotation pieces.',                   cls: 'cbb-lvl-0', icon: '·' }
  ];

  const ARCHETYPE_LEGEND = {
    modifiers: [
      { name: '2-Way',         desc: 'Grades in the top ~28% of their position on offense (ORtg + PORPAGATU!/OBPM) AND top ~22% on defense (D-PORPAGATU!/DBPM/DBPR).' },
      { name: 'Diming',        desc: 'Top ~22% positional Assist Rate (top ~18% for Bigs) paired with another primary scoring or defensive identity.' },
      { name: 'Floor-Spacing', desc: 'Shoots 37.5%+ (or ≥72nd pct) from three on ≥2.2 3PA/game alongside a slasher or creator base.' },
      { name: 'Lockdown',      desc: 'Elite defensive event creator (top ~14% in D-PORPAGATU!, DBPM, STL%, or BLK%).' }
    ],
    Guard: [
      { name: 'Floor General',        desc: 'High-assist orchestrator (≥78th pct AST%) who protects the ball (≥65th pct TOV%).' },
      { name: '3-Level Shot Creator', desc: 'High-usage guard who scores efficiently at the rim, off the dribble, and from three.' },
      { name: 'Sharpshooter',         desc: 'High-volume perimeter sniper (≥3.5 3PA/g at ≥39.5% or ≥82nd pct 3P%).' },
      { name: 'Slashing Playmaker',   desc: 'Downhill creator who pressures the paint and creates for teammates off penetration.' },
      { name: '3&D Guard',            desc: 'Reliable three-point threat paired with top-tier perimeter defense.' },
      { name: 'Shot Creator',         desc: 'Primary high-usage scoring guard with strong true-shooting efficiency.' },
      { name: 'Slashing Guard',       desc: 'Rim-attacking guard who finishes inside and draws fouls at a high rate.' },
      { name: 'Perimeter Lockdown',   desc: 'Defense-first stopper who disrupts ball-handlers and generates steals.' },
      { name: 'Playmaking Guard',     desc: 'Pass-first initiator whose main value comes from table-setting.' },
      { name: 'Combo Guard',          desc: 'Balanced guard contributing across scoring, ball-handling, and defense.' }
    ],
    Wing: [
      { name: '3-Level Scorer',       desc: 'High-usage wing capable of scoring efficiently inside, mid-range, and from deep.' },
      { name: '3&D Wing',             desc: 'Spaces the floor from three while guarding opposing perimeter scorers at an elite level.' },
      { name: 'Point Forward',        desc: 'High-usage wing hub who initiates offense with elite positional assist rates.' },
      { name: 'Sharpshooting Wing',   desc: 'High-volume floor spacer who stretches defenses from beyond the arc.' },
      { name: 'Slashing Rebounder',   desc: 'Athletic paint-attacking wing who crashes the offensive glass.' },
      { name: 'Slashing Wing',        desc: 'Attacks closeouts, finishes through contact, and earns trips to the free-throw line.' },
      { name: 'Lockdown Defender',    desc: 'Defensive wing specialist built on deflections, rim help, and high D-PORPAGATU!.' },
      { name: 'All-Around Wing',      desc: 'Versatile rebounder and positive box-score contributor across categories.' },
      { name: 'Glue Wing',            desc: 'Low-mistake connective piece who fills gaps without dominating usage.' }
    ],
    Big: [
      { name: 'Stretch Rim Protector',  desc: 'Rare unicorn big who blocks shots at the rim and shoots ≥34% from three on volume.' },
      { name: 'Glass-Cleaning Stretch', desc: 'Controls the boards while pulling opposing centers out to the three-point line.' },
      { name: 'Stretch Big',            desc: 'Frontcourt floor spacer shooting ≥34% on at least 1.5 three-point attempts per game.' },
      { name: 'Playmaking Paint Hub',   desc: 'Interior finisher who runs offense from the post or high elbow (≥82nd pct AST%).' },
      { name: 'Paint Beast',            desc: 'High-usage interior force combining elite rim finishing with shot-blocking dominance.' },
      { name: 'Glass-Cleaning Anchor',  desc: 'Classic defensive centerpiece who owns the glass and protects the rim.' },
      { name: 'Rim Protector',          desc: 'Shot-blocking interior deterrent (≥78th pct BLK%).' },
      { name: 'Interior Finisher',      desc: 'Efficient paint scorer who dominates on rolls, cuts, and putbacks.' },
      { name: 'Glass Cleaner',          desc: 'Relentless offensive and/or defensive rebounder.' },
      { name: 'Post Scorer',            desc: 'High-percentage two-point scorer around the basket.' },
      { name: 'Energy Big',             desc: 'Hustle frontcourt player providing screens, physicality, and spot minutes.' }
    ]
  };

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
  const tierMetaOf = (tier) => {
    const clamped = Math.max(0, Math.min(5, Number(tier || 0)));
    return LEVEL_TIERS.find((x) => x.tier === clamped) || LEVEL_TIERS[5];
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

    // Supports both new 4-item arch [level_label, arch_name, level_tier, impact_pct]
    // and legacy 3-item arch [arch_name, aura_tier, aura_score] seamlessly
    let levelTier = 0;
    let levelLabel = 'Benchwarmer';
    let archName = raw.role || raw.pos_group || 'Player';
    let impactPct = 0;

    if (raw.level_tier !== undefined || raw.level_label) {
      levelTier = Number(raw.level_tier ?? 0);
      levelLabel = raw.level_label || tierMetaOf(levelTier).label;
      archName = raw.arch_name || archName;
      impactPct = Number(raw.impact_pct ?? 0);
    } else if (Array.isArray(raw.arch)) {
      if (raw.arch.length >= 4) {
        levelLabel = raw.arch[0] || tierMetaOf(raw.arch[2]).label;
        archName = raw.arch[1] || archName;
        levelTier = Number(raw.arch[2] ?? 0);
        impactPct = Number(raw.arch[3] ?? 0);
      } else if (raw.arch.length === 3) {
        archName = raw.arch[0] || archName;
        levelTier = Number(raw.arch[1] ?? 0);
        levelLabel = tierMetaOf(levelTier).label;
        impactPct = Number(raw.arch[2] ?? 0);
      }
    } else if (raw.aura_tier !== undefined) {
      levelTier = Number(raw.aura_tier || 0);
      levelLabel = tierMetaOf(levelTier).label;
      archName = raw.arch_name || archName;
      impactPct = Number(raw.aura_score || 0);
    }

    return {
      ...raw,
      team: raw.team || teamName,
      qualified: raw.qualified !== undefined ? Boolean(raw.qualified) : Boolean(raw.q),
      nat_rk: natRk,
      pos_rk: posRk,
      pos_pct: posPct,
      level_tier: levelTier,
      level_label: levelLabel,
      arch_name: archName,
      impact_pct: impactPct,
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

    try {
      const r = await fetch(`player_history/${slug}.json?v=${Date.now()}`, { cache: 'no-store' });
      if (r.ok) {
        const j = await r.json();
        STATE.historyCache.set(slug, j);
        return j;
      }
    } catch {}

    if (!STATE.monolithicHistory) {
      try {
        const r = await fetch(`player_rank_history.json?v=${Date.now()}`, { cache: 'no-store' });
        if (r.ok) STATE.monolithicHistory = await r.json();
      } catch {}
    }
    return STATE.monolithicHistory;
  }

  // -------------------------------------------------------------------------
  // 2. LEVEL TIER BADGES, ARCHETYPE LEGEND & SCOPED NEWSPRINT STYLES
  // -------------------------------------------------------------------------
  function ensureFonts() {
    if (document.getElementById('cbb-dossier-fonts')) return;
    const link = document.createElement('link');
    link.id = 'cbb-dossier-fonts';
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,600;0,6..72,700;1,6..72,400&family=Playfair+Display:ital,wght@0,700;0,800;0,900;1,700&display=swap';
    document.head.appendChild(link);
  }

  function ensureArchetypeStyles() {
    if (document.getElementById('cbb-arch-styles')) return;
    const st = document.createElement('style');
    st.id = 'cbb-arch-styles';
    st.textContent = `
      @keyframes cbbAllAmPulse {
        0%, 100% { box-shadow: 0 0 9px rgba(180, 83, 9, 0.52), 0 0 20px rgba(154, 52, 18, 0.36); }
        50%      { box-shadow: 0 0 15px rgba(217, 119, 6, 0.80), 0 0 28px rgba(159, 18, 57, 0.48); }
      }
      @keyframes cbbDraftPulse {
        0%, 100% { box-shadow: 0 0 7px rgba(107, 45, 92, 0.36), 0 0 14px rgba(126, 34, 206, 0.22); }
        50%      { box-shadow: 0 0 12px rgba(147, 51, 234, 0.54), 0 0 20px rgba(168, 85, 247, 0.28); }
      }

      .cbb-arch-wrap { display: inline-flex; align-items: center; gap: 4px; max-width: 100%; vertical-align: middle; }
      .cbb-arch-pill {
        display: inline-flex; align-items: center; gap: 4px;
        padding: 3px 8px; border-radius: 2px;
        font-family: 'JetBrains Mono', ui-monospace, monospace;
        font-size: 10.5px; font-weight: 800; letter-spacing: 0.03em; text-transform: uppercase;
        line-height: 1.25; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%;
      }
      .cbb-arch-sm { padding: 1.5px 5px; font-size: 8.5px; gap: 3px; }
      .cbb-arch-lvl { font-weight: 900; }
      .cbb-arch-sep { opacity: 0.65; }

      .cbb-arch-pill.cbb-lvl-5 {
        background: linear-gradient(135deg, #7c2d12 0%, #9f1239 50%, #b45309 100%) !important;
        color: #fef3c7 !important; border: 1.5px solid #f59e0b !important;
        animation: cbbAllAmPulse 2.6s ease-in-out infinite;
      }
      .cbb-arch-pill.cbb-lvl-4 {
        background: linear-gradient(135deg, #4c1d95 0%, #6b2d5c 100%) !important;
        color: #f5f3ff !important; border: 1.5px solid #c084fc !important;
        animation: cbbDraftPulse 3.2s ease-in-out infinite;
      }
      .cbb-arch-pill.cbb-lvl-3 {
        background: linear-gradient(135deg, #fef3c7 0%, #fde68a 100%) !important;
        color: #78350f !important; border: 1.5px solid #b45309 !important;
        box-shadow: 0 0 8px rgba(217, 119, 6, 0.34);
      }
      .cbb-arch-pill.cbb-lvl-2 {
        background: #dce7ed !important; color: #163a4f !important;
        border: 1px solid #1e4e68 !important;
      }
      .cbb-arch-pill.cbb-lvl-1 {
        background: #f3e6d6 !important; color: #7c2d12 !important;
        border: 1px solid #b45309 !important;
      }
      .cbb-arch-pill.cbb-lvl-0 {
        background: #e8e0ce !important; color: #5c5449 !important;
        border: 1px solid #a89f8d !important;
      }

      /* Scaling Portrait & Court Card Borders */
      .cbb-lvl-ring-5 { border: 2px solid #f59e0b !important; animation: cbbAllAmPulse 2.6s ease-in-out infinite; }
      .cbb-lvl-ring-4 { border: 2px solid #9333ea !important; animation: cbbDraftPulse 3.2s ease-in-out infinite; }
      .cbb-lvl-ring-3 { border: 2px solid #d97706 !important; box-shadow: 0 0 9px rgba(217, 119, 6, 0.38); }
      .cbb-lvl-ring-2 { border: 1.5px solid #1e4e68 !important; }
      .cbb-lvl-ring-1 { border: 1.5px solid #9a3412 !important; }
      .cbb-lvl-ring-0 { border: 1px solid rgba(31, 27, 23, 0.30) !important; }

      .cbb-arch-info-btn {
        width: 17px; height: 17px; border-radius: 50%; flex-shrink: 0;
        display: inline-flex; align-items: center; justify-content: center;
        font-family: Georgia, serif; font-style: italic; font-weight: 900; font-size: 11px;
        background: #faf6ec !important; color: #181512 !important;
        border: 1.25px solid #1f1b17 !important; cursor: pointer;
        transition: background-color 0.14s ease, color 0.14s ease;
      }
      .cbb-arch-info-btn:hover { background: #181512 !important; color: #f3ede0 !important; }

      #cbb-arch-legend-modal {
        position: fixed; inset: 0; z-index: 88;
        background: rgba(24, 21, 18, 0.72); backdrop-filter: blur(3px);
        padding: 16px; display: none; align-items: center; justify-content: center;
      }
      #cbb-arch-legend-modal.open { display: flex; }
      #cbb-arch-legend-card {
        width: 100%; max-width: 52rem; max-height: 88vh; overflow-y: auto;
        padding: 20px 24px 22px; background: #f3ede0 !important; color: #181512 !important;
        border: 1.5px solid #1f1b17; border-radius: 2px;
        box-shadow: -6px -5px 0 #eae1ce, 0 24px 55px -10px rgba(10, 9, 8, 0.72);
      }
      .cbb-legend-hi {
        background: rgba(154, 52, 18, 0.11) !important;
        border-left: 3px solid #9a3412 !important;
      }
    `;
    document.head.appendChild(st);
  }

  function archetypeBadgeHtml(p, opts = {}) {
    ensureArchetypeStyles();
    const compact = typeof opts === 'boolean' ? opts : Boolean(opts.compact);
    const showInfo = typeof opts === 'boolean' ? !opts : (opts.showInfo !== false);
    const tier = Math.max(0, Math.min(5, Number(p?.level_tier || 0)));
    const meta = tierMetaOf(tier);
    const lvlLabel = p?.level_label || meta.label;
    const archName = p?.arch_name || p?.role || 'Player';
    const fullTitle = `${lvlLabel} ${archName}`;

    const infoBtn = showInfo
      ? `<button type="button" class="cbb-arch-info-btn" title="What do Level Tiers &amp; Archetypes mean?" aria-label="Archetype Legend"
                 onclick="event.stopPropagation(); window.CbbPlayerDossier.openArchetypeLegend('${escJs(lvlLabel)}', '${escJs(archName)}')">i</button>`
      : '';

    return `<span class="cbb-arch-wrap">
      <span class="cbb-arch-pill ${meta.cls} ${compact ? 'cbb-arch-sm' : ''}" title="${esc(fullTitle)}">
        <span class="cbb-arch-lvl">${meta.icon} ${esc(lvlLabel)}</span>
        <span class="cbb-arch-sep">•</span>
        <span>${esc(archName)}</span>
      </span>${infoBtn}
    </span>`;
  }

  function openArchetypeLegend(highlightLevel = '', highlightArch = '') {
    ensureFonts();
    ensureArchetypeStyles();
    hideHoverTip();

    let modal = document.getElementById('cbb-arch-legend-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'cbb-arch-legend-modal';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.addEventListener('click', (e) => { if (e.target === modal) closeArchetypeLegend(); });
      document.body.appendChild(modal);
    }

    const coreMatch = (name) => highlightArch && highlightArch.toLowerCase().includes(name.toLowerCase());

    const renderGroup = (title, items) => `
      <div class="space-y-1.5">
        <div style="font-family:'JetBrains Mono',monospace;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.12em;color:#9a3412;border-bottom:1px solid #1f1b17;padding-bottom:3px;">
          ${esc(title)}
        </div>
        <div class="divide-y divide-[#1f1b17]/15">
          ${items.map((it) => `
            <div class="py-1.5 px-1.5 ${coreMatch(it.name) ? 'cbb-legend-hi' : ''}">
              <div style="font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:800;color:#181512;">
                ${esc(it.name)}${coreMatch(it.name) ? ' <span style="color:#9a3412;font-size:9.5px;">● ACTIVE</span>' : ''}
              </div>
              <div style="font-family:'Newsreader',Georgia,serif;font-size:12.5px;color:#4a443b;line-height:1.3;">
                ${esc(it.desc)}
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;

    modal.innerHTML = `
      <div id="cbb-arch-legend-card" class="space-y-4">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;border-bottom:1.5px solid #1f1b17;padding-bottom:10px;">
          <div>
            <div style="font-family:'JetBrains Mono',monospace;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.14em;color:#9a3412;">
              ● The Consensus • Scouting Guide
            </div>
            <h3 style="font-family:'Playfair Display',Georgia,serif;font-weight:900;font-size:22px;line-height:1.15;color:#181512;margin-top:2px;">
              Level Tiers &amp; Player Archetype Legend
            </h3>
            <p style="font-family:'Newsreader',Georgia,serif;font-style:italic;font-size:13px;color:#4a443b;margin-top:2px;">
              Format: <strong>[Level Tier] • [Modifier] [Core Archetype]</strong> — Level reflects national impact across BPM, PORPAGATU!, EvanMiya BPR, Avg GmSc &amp; D-PORPAGATU!; Archetype reflects playstyle relative to position.
            </p>
          </div>
          <button type="button" onclick="window.CbbPlayerDossier.closeArchetypeLegend()"
                  style="padding:5px 10px;background:#eae1ce;color:#181512;border:1px solid #1f1b17;border-radius:2px;font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:800;cursor:pointer;flex-shrink:0;">
            ✕ Close
          </button>
        </div>

        <div class="space-y-2">
          <div style="font-family:'JetBrains Mono',monospace;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.12em;color:#4a443b;">
            1. Level Tiers (National Impact Prefix)
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            ${LEVEL_TIERS.map((lv) => {
              const isCur = highlightLevel && lv.label.toLowerCase() === highlightLevel.toLowerCase();
              return `
                <div class="p-2.5 ${isCur ? 'cbb-legend-hi' : ''}" style="background:rgba(24,21,18,0.035);border:1px solid rgba(31,27,23,0.25);border-radius:2px;">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;">
                    <span class="cbb-arch-pill ${lv.cls} cbb-arch-sm">${lv.icon} ${esc(lv.label)}</span>
                    <span style="font-family:'JetBrains Mono',monospace;font-size:9.5px;font-weight:700;color:#6f675b;">${esc(lv.band)}</span>
                  </div>
                  <div style="font-family:'Newsreader',Georgia,serif;font-size:12px;color:#4a443b;line-height:1.3;">
                    ${esc(lv.desc)}
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>

        <div class="space-y-1.5">
          <div style="font-family:'JetBrains Mono',monospace;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.12em;color:#4a443b;">
            2. Archetype Modifiers
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            ${ARCHETYPE_LEGEND.modifiers.map((m) => `
              <div class="p-2 ${coreMatch(m.name) ? 'cbb-legend-hi' : ''}" style="background:rgba(24,21,18,0.03);border:1px solid rgba(31,27,23,0.2);border-radius:2px;">
                <div style="font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:800;color:#9a3412;">${esc(m.name)}</div>
                <div style="font-family:'Newsreader',Georgia,serif;font-size:12px;color:#4a443b;line-height:1.3;">${esc(m.desc)}</div>
              </div>
            `).join('')}
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1">
          ${renderGroup('Guards (PG / SG)', ARCHETYPE_LEGEND.Guard)}
          ${renderGroup('Wings (G/F / SF)', ARCHETYPE_LEGEND.Wing)}
          ${renderGroup('Bigs (PF / C)', ARCHETYPE_LEGEND.Big)}
        </div>
      </div>
    `;

    modal.classList.add('open');
  }

  function closeArchetypeLegend() {
    const modal = document.getElementById('cbb-arch-legend-modal');
    if (modal) modal.classList.remove('open');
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

    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const leg = document.getElementById('cbb-arch-legend-modal');
      if (leg && leg.classList.contains('open')) closeArchetypeLegend();
      else closePlayerDossier();
    });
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
            reverse: true,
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
    hideHoverTip();
    ensureFonts();
    ensureArchetypeStyles();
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
    const tier = Math.max(0, Math.min(5, Number(p.level_tier || 0)));

    // ESPN Player Headshot (falls back cleanly to Team Logo)
    const logoWrap = document.getElementById('pd-logo-wrap');
    const logoImg = document.getElementById('pd-logo-img');
    const activeLogo = (window.CbbMarks ? window.CbbMarks.getLogo(tObj) : tObj?.logo) || '';
    const hsUrl = headshotUrl(p);

    if (logoWrap && logoImg) {
      if (hsUrl) {
        logoWrap.className = `w-16 h-16 pd-logo-box shrink-0 flex items-center justify-center overflow-hidden cbb-lvl-ring-${tier}`;
        logoImg.className = 'w-full h-full object-cover object-top';
        logoImg.onerror = () => {
          logoImg.onerror = null;
          if (activeLogo) {
            logoWrap.className = `w-14 h-14 p-1.5 pd-logo-box shrink-0 flex items-center justify-center cbb-lvl-ring-${tier}`;
            logoImg.className = 'w-full h-full object-contain';
            logoImg.src = activeLogo;
          } else {
            logoWrap.classList.add('hidden');
          }
        };
        logoImg.src = hsUrl;
        logoImg.alt = p.name;
        logoWrap.classList.remove('hidden');
      } else if (activeLogo) {
        logoWrap.className = `w-14 h-14 p-1.5 pd-logo-box shrink-0 flex items-center justify-center cbb-lvl-ring-${tier}`;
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
      ${archetypeBadgeHtml(p, { compact: false, showInfo: true })}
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
      <!-- BOX SCORE & ADVANCED PROFILES -->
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
          <div class="grid grid-cols-3 sm:grid-cols-5 gap-2 pd-mono">
            <div><div class="text-[10px] pd-muted uppercase">ORtg</div><div class="text-lg font-extrabold pd-green">${p.o_rtg != null ? p.o_rtg.toFixed(1) : '—'}</div>${rkTag('o_rtg')}</div>
            <div><div class="text-[10px] pd-muted uppercase">USG%</div><div class="text-lg font-extrabold pd-ink">${p.usage != null ? p.usage.toFixed(1) + '%' : '—'}</div>${rkTag('usage')}</div>
            <div><div class="text-[10px] pd-muted uppercase">BPM</div><div class="text-lg font-extrabold ${Number(p.bpm) >= 0 ? 'pd-green' : 'pd-red'}">${p.bpm != null ? (p.bpm >= 0 ? '+' : '') + p.bpm.toFixed(1) : '—'}</div>${rkTag('bpm')}</div>
            <div><div class="text-[9.5px] pd-muted uppercase">PORPAGATU!</div><div class="text-lg font-extrabold pd-blue">${p.porpag != null ? (p.porpag >= 0 ? '+' : '') + p.porpag.toFixed(1) : '—'}</div>${rkTag('porpag')}</div>
            <div><div class="text-[9.5px] pd-muted uppercase">D-PORPAGATU!</div><div class="text-lg font-extrabold pd-blue">${p.dporpag != null ? (p.dporpag >= 0 ? '+' : '') + p.dporpag.toFixed(1) : '—'}</div>${rkTag('dporpag')}</div>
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
        <span class="text-[10.5px] pd-mono pd-muted">Source: Bart Torvik &amp; EvanMiya • Press Esc to close</span>
        <div class="flex flex-wrap items-center gap-2">
          ${p.arch_name ? `<a href="teams.html?tab=archetypes&arch=${encodeURIComponent(p.arch_name)}" class="pd-btn-secondary px-3 py-1.5 text-xs pd-mono font-bold">Top ${esc(p.arch_name)}s →</a>` : ''}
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

  // -------------------------------------------------------------------------
  // 5. SHARED HOVER CARD, TEAM COLOR RESOLVER & HALF-COURT LINEUP BUILDER
  // -------------------------------------------------------------------------
  const COLOR_CACHE = new Map();
  let espnColorsPromise = null;

  function normPName(name) {
    return String(name || '')
      .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/['.-]/g, ' ')
      .replace(/\b(jr|sr|ii|iii|iv|v)\b/g, '')
      .replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function pNameKeys(name) {
    const n = normPName(name);
    if (!n) return [];
    const parts = n.split(' ');
    const keys = [n];
    if (parts.length >= 2) {
      keys.push(`${parts[0][0]} ${parts[parts.length - 1]}`);
      keys.push(`${parts[0]} ${parts[parts.length - 1]}`);
    }
    return keys;
  }

  function findByTeamAndName(teamName, playerName, athleteId) {
    if (!STATE.playersPayload) return null;
    if (athleteId) {
      const aid = String(athleteId);
      for (const p of STATE.playerBySlug.values()) {
        if (p.espn_id && String(p.espn_id) === aid) return p;
      }
    }
    const rosterRaw = STATE.playersPayload.rosters?.[teamName] || [];
    const roster = rosterRaw.map((r) => normalizePlayer(r, teamName, STATE.playersPayload.meta));
    const targetKeys = new Set(pNameKeys(playerName));
    for (const p of roster) {
      const pKeys = pNameKeys(p.name);
      if (pKeys.some((k) => targetKeys.has(k))) return p;
    }
    const parts = normPName(playerName).split(' ');
    const last = parts[parts.length - 1];
    if (last && last.length >= 3) {
      const hits = roster.filter((p) => normPName(p.name).split(' ').pop() === last);
      if (hits.length === 1) return hits[0];
    }
    return null;
  }

  function headshotUrl(p) {
    return p?.espn_id
      ? `https://a.espncdn.com/i/headshots/mens-college-basketball/players/full/${encodeURIComponent(p.espn_id)}.png`
      : '';
  }

  function avatarHtml(p, teamObj, sizeCls = 'w-9 h-9') {
    const fbLogo = (window.CbbMarks ? window.CbbMarks.getLogo(teamObj) : teamObj?.logo) || '';
    const src = headshotUrl(p);
    const initials = esc((p?.name || 'P').split(' ').map((x) => x[0]).join('').slice(0, 2).toUpperCase());
    if (src) {
      const onErr = fbLogo
        ? `this.onerror=null;this.className='w-3/4 h-3/4 object-contain';this.src='${escJs(fbLogo)}'`
        : `this.onerror=null;this.outerHTML='<span class=\\'text-[10px] font-mono font-bold text-[#6f675b]\\'>${initials}</span>'`;
      return `<span class="${sizeCls} rounded-sm border border-[#1f1b17]/35 bg-[#faf6ec] overflow-hidden inline-flex items-center justify-center shrink-0">
        <img src="${esc(src)}" alt="" loading="lazy" class="w-full h-full object-cover object-top" onerror="${onErr}" />
      </span>`;
    }
    return fbLogo
      ? `<span class="${sizeCls} rounded-sm border border-[#1f1b17]/25 bg-[#faf6ec] p-0.5 inline-flex items-center justify-center shrink-0"><img src="${esc(fbLogo)}" alt="" class="w-full h-full object-contain opacity-85" /></span>`
      : `<span class="${sizeCls} rounded-sm border border-[#1f1b17]/25 bg-[#eae1ce] inline-flex items-center justify-center shrink-0 text-[10px] font-mono font-bold text-[#4a443b]">${initials}</span>`;
  }

  function ensureHoverTipEl() {
    let tip = document.getElementById('cbb-player-hover-tip');
    if (tip) return tip;
    tip = document.createElement('div');
    tip.id = 'cbb-player-hover-tip';
    tip.style.cssText = [
      'position:fixed', 'z-index:90', 'pointer-events:none', 'display:none',
      'width:324px', 'padding:12px', 'background:#faf6ec', 'color:#181512',
      'border:1px solid #1f1b17', 'border-radius:2px',
      'box-shadow:-4px -4px 0 0 #eae1ce, 0 18px 38px -8px rgba(10,9,8,0.55)'
    ].join(';');
    document.body.appendChild(tip);
    return tip;
  }

  function moveHoverTip(e) {
    const tip = document.getElementById('cbb-player-hover-tip');
    if (!tip || tip.style.display === 'none') return;
    const pad = 16;
    const w = tip.offsetWidth || 324;
    const h = tip.offsetHeight || 250;
    let x = e.clientX + pad;
    let y = e.clientY + pad;
    if (x + w > window.innerWidth - 10) x = e.clientX - w - pad;
    if (y + h > window.innerHeight - 10) y = window.innerHeight - h - 10;
    tip.style.left = `${Math.max(8, x)}px`;
    tip.style.top = `${Math.max(8, y)}px`;
  }

  function hideHoverTip() {
    const tip = document.getElementById('cbb-player-hover-tip');
    if (tip) tip.style.display = 'none';
  }

  function showHoverTip(e, slugOrPlayer, teamName, fallbackName, athleteId) {
    ensureArchetypeStyles();
    let p = null;
    if (slugOrPlayer && typeof slugOrPlayer === 'object') {
      p = STATE.playerBySlug.get(slugOrPlayer.slug) || normalizePlayer(slugOrPlayer, slugOrPlayer.team || teamName, STATE.playersPayload?.meta);
    } else if (slugOrPlayer) {
      p = STATE.playerBySlug.get(String(slugOrPlayer)) || STATE.playerByPid.get(String(slugOrPlayer));
    }
    if (!p && teamName && fallbackName) {
      p = findByTeamAndName(teamName, fallbackName, athleteId);
    }
    if (!p) return;

    const tip = ensureHoverTipEl();
    const tObj = STATE.teamMap.get(String(p.team || '').toLowerCase());
    const tier = Math.max(0, Math.min(5, Number(p.level_tier || 0)));
    const sign = (v, d = 1) => v != null ? `${Number(v) >= 0 ? '+' : ''}${Number(v).toFixed(d)}` : '—';
    const topStr = p.strengths?.[0];
    const topWk = p.weaknesses?.[0];

    tip.innerHTML = `
      <div style="display:flex;align-items:center;gap:10px;padding-bottom:8px;border-bottom:1px solid rgba(31,27,23,0.22);">
        ${avatarHtml(p, tObj, `w-12 h-12 cbb-lvl-ring-${tier}`)}
        <div style="min-width:0;flex:1;">
          <div style="font-family:'Playfair Display',Georgia,serif;font-weight:900;font-size:14.5px;line-height:1.15;color:#181512;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
            ${esc(p.name)}${p.num ? ` <span style="font-family:'JetBrains Mono',monospace;font-size:10px;color:#6f675b;">#${esc(p.num)}</span>` : ''}
          </div>
          <div style="font-family:'JetBrains Mono',monospace;font-size:10px;color:#4a443b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;">
            ${esc(p.team)} • ${esc(p.role)} • ${esc(p.cls || '—')} ${esc(p.ht || '')}
          </div>
          <div style="margin-top:4px;">${archetypeBadgeHtml(p, { compact: true, showInfo: false })}</div>
          <div style="font-family:'JetBrains Mono',monospace;font-size:10px;color:#9a3412;font-weight:700;margin-top:3px;">
            ${Number(p.mpg || 0).toFixed(1)} MPG (${Number(p.min_pct || 0).toFixed(0)}% Min) • ${p.g}G
          </div>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;padding:8px 0;border-bottom:1px solid rgba(31,27,23,0.18);font-family:'JetBrains Mono',monospace;text-align:center;">
        <div style="background:#f3ede0;border:1px solid rgba(31,27,23,0.2);padding:4px 2px;">
          <div style="font-size:8.5px;text-transform:uppercase;color:#6f675b;font-weight:700;">Avg GmSc</div>
          <div style="font-size:13.5px;font-weight:800;color:#181512;">${p.gmsc != null ? Number(p.gmsc).toFixed(1) : '—'}</div>
          <div style="font-size:8.5px;color:#6f675b;">${p.nat_rk?.gmsc ? '#' + p.nat_rk.gmsc + ' D1' : '—'}</div>
        </div>
        <div style="background:#f3ede0;border:1px solid rgba(31,27,23,0.2);padding:4px 2px;">
          <div style="font-size:8.5px;text-transform:uppercase;color:#6f675b;font-weight:700;">BPM</div>
          <div style="font-size:13.5px;font-weight:800;color:${Number(p.bpm) >= 0 ? '#065f46' : '#9f1239'};">${sign(p.bpm, 1)}</div>
          <div style="font-size:8.5px;color:#6f675b;">${p.nat_rk?.bpm ? '#' + p.nat_rk.bpm + ' D1' : '—'}</div>
        </div>
        <div style="background:#f3ede0;border:1px solid rgba(31,27,23,0.2);padding:4px 2px;">
          <div style="font-size:8.5px;text-transform:uppercase;color:#6f675b;font-weight:700;">EM BPR</div>
          <div style="font-size:13.5px;font-weight:800;color:${Number(p.em_bpr) >= 0 ? '#075985' : '#9f1239'};">${sign(p.em_bpr, 2)}</div>
          <div style="font-size:8.5px;color:#6f675b;">${p.em_rk ? '#' + p.em_rk + ' EM' : '—'}</div>
        </div>
      </div>

      <div style="padding-top:7px;font-family:'JetBrains Mono',monospace;font-size:10px;line-height:1.55;">
        <div style="display:flex;justify-content:space-between;gap:8px;">
          <span style="color:#4a443b;">Season Avg</span>
          <strong style="color:#181512;">${Number(p.pts || 0).toFixed(1)} PTS • ${Number(p.treb || 0).toFixed(1)} REB • ${Number(p.ast || 0).toFixed(1)} AST</strong>
        </div>
        <div style="display:flex;justify-content:space-between;gap:8px;">
          <span style="color:#4a443b;">Efficiency</span>
          <strong style="color:#181512;">ORtg ${p.o_rtg != null ? Number(p.o_rtg).toFixed(1) : '—'} • eFG ${p.e_fg != null ? Number(p.e_fg).toFixed(1) + '%' : '—'} • USG ${p.usage != null ? Number(p.usage).toFixed(0) + '%' : '—'}</strong>
        </div>
        <div style="display:flex;justify-content:space-between;gap:8px;">
          <span style="color:#4a443b;">Torvik Impact</span>
          <strong style="color:#181512;">PORPAGATU! ${sign(p.porpag, 1)} • D-PORPAGATU! ${sign(p.dporpag, 1)}</strong>
        </div>
        ${p.em_obpr != null ? `
        <div style="display:flex;justify-content:space-between;gap:8px;">
          <span style="color:#4a443b;">EvanMiya</span>
          <strong style="color:#181512;">OBPR ${sign(p.em_obpr, 2)} • DBPR ${sign(p.em_dbpr, 2)}</strong>
        </div>` : ''}
        ${topStr ? `<div style="color:#065f46;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;">▲ ${esc(topStr.label)} (${Math.round(topStr.pos_pct)}th pct)</div>` : ''}
        ${topWk ? `<div style="color:#9f1239;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">▼ ${esc(topWk.label)} (${Math.round(topWk.pos_pct)}th pct)</div>` : ''}
      </div>
    `;

    tip.style.display = 'block';
    moveHoverTip(e);
  }

  // Live ESPN Team Color fallback cache
  async function ensureTeamColors() {
    if (COLOR_CACHE.size > 0) return;
    if (!espnColorsPromise) {
      espnColorsPromise = fetch('https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/teams?limit=500')
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          const list = d?.sports?.[0]?.leagues?.[0]?.teams || [];
          list.forEach((entry) => {
            const tm = entry?.team;
            if (!tm || !tm.color) return;
            const c = { primary: `#${String(tm.color).replace('#', '')}`, alt: tm.alternateColor ? `#${String(tm.alternateColor).replace('#', '')}` : '#faf6ec' };
            [tm.displayName, tm.location, tm.shortDisplayName, tm.abbreviation].filter(Boolean).forEach((k) => {
              COLOR_CACHE.set(String(k).toLowerCase(), c);
            });
          });
        })
        .catch(() => {});
    }
    return espnColorsPromise;
  }

  function getTeamColors(teamObj) {
    if (teamObj?.color) {
      return {
        primary: teamObj.color.startsWith('#') ? teamObj.color : `#${teamObj.color}`,
        alt: teamObj.alt_color ? (teamObj.alt_color.startsWith('#') ? teamObj.alt_color : `#${teamObj.alt_color}`) : '#faf6ec'
      };
    }
    const keys = [teamObj?.espn_name, teamObj?.team, teamObj?.abbr].filter(Boolean).map((x) => String(x).toLowerCase());
    for (const k of keys) {
      if (COLOR_CACHE.has(k)) return COLOR_CACHE.get(k);
    }
    return { primary: '#9a3412', alt: '#1e4e68' };
  }

  function hexLuminance(hex) {
    const h = String(hex || '#9a3412').replace('#', '');
    if (h.length !== 6) return 0.3;
    const r = parseInt(h.slice(0, 2), 16) / 255;
    const g = parseInt(h.slice(2, 4), 16) / 255;
    const b = parseInt(h.slice(4, 6), 16) / 255;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  function parseHeightInches(ht) {
    const m = String(ht || '').match(/^(\d)\s*[-']\s*(\d{1,2})/);
    return m ? (parseInt(m[1], 10) * 12 + parseInt(m[2], 10)) : 76;
  }

  function assignStartingFormation(players) {
    const byMin = [...players].sort((a, b) =>
      ((b.min_pct || 0) - (a.min_pct || 0)) || ((b.mpg || 0) - (a.mpg || 0)) || ((b.bpm ?? -99) - (a.bpm ?? -99))
    );
    const startersRaw = byMin.slice(0, 5);
    const starterPids = new Set(startersRaw.map((p) => p.pid));

    const bench = players
      .filter((p) => !starterPids.has(p.pid))
      .sort((a, b) => ((b.qualified ? 1 : 0) - (a.qualified ? 1 : 0)) || ((b.bpm ?? -999) - (a.bpm ?? -999)));

    const roleRank = {
      'Pure PG': 1.0, 'Scoring PG': 1.3, 'Combo G': 1.85,
      'Wing G': 2.55, 'Wing F': 3.25,
      'Stretch 4': 3.9, 'PF/C': 4.5, 'C': 5.0
    };
    const posScore = (p) => {
      const base = roleRank[p.role] || ({ Guard: 1.5, Wing: 2.9, Big: 4.5 }[p.pos_group] || 3.0);
      const htAdj = (parseHeightInches(p.ht) - 76) * 0.11;
      const astAdj = -(Number(p.ast_pct || 12) - 12) * 0.015;
      return base + htAdj + astAdj;
    };

    const sorted5 = [...startersRaw].sort((a, b) => posScore(a) - posScore(b));
    const slots = ['PG', 'SG', 'SF', 'PF', 'C'];
    const starters = sorted5.map((p, idx) => ({ slot: slots[idx] || p.pos, player: p }));
    return { starters, bench };
  }

  function ensureCourtStyles() {
    if (document.getElementById('cbb-court-styles')) return;
    const st = document.createElement('style');
    st.id = 'cbb-court-styles';
    st.textContent = `
      .cbb-court-shell {
        position: relative;
        width: 100%;
        border-radius: 3px;
        overflow: hidden;
        padding: 16px 14px 18px;
        border: 3px solid var(--court-pri, #9a3412);
        box-shadow: inset 0 0 0 2px var(--court-trim, #faf6ec), 0 8px 24px -8px rgba(10,9,8,0.45);
        background-color: #dfbe89;
        background-image:
          repeating-linear-gradient(90deg, rgba(135,88,35,0.08) 0px, rgba(135,88,35,0.08) 22px, rgba(255,244,218,0.08) 22px, rgba(255,244,218,0.08) 44px),
          repeating-linear-gradient(0deg, rgba(110,70,25,0.05) 0px, rgba(110,70,25,0.05) 1px, transparent 1px, transparent 90px);
      }
      .cbb-court-svg {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        pointer-events: none;
        z-index: 0;
      }
      .cbb-court-mascot {
        position: absolute;
        left: 50%;
        top: 52%;
        transform: translate(-50%, -50%);
        width: min(210px, 34%);
        height: min(210px, 52%);
        object-fit: contain;
        opacity: 0.28;
        mix-blend-mode: multiply;
        filter: drop-shadow(0 2px 4px rgba(0,0,0,0.12));
        pointer-events: none;
        user-select: none;
        z-index: 1;
      }
      .cbb-court-grid {
        position: relative;
        z-index: 2;
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        grid-template-rows: auto auto auto;
        gap: 12px 14px;
        align-items: center;
        min-height: 380px;
      }
      .cbb-slot-pf { grid-column: 1; grid-row: 1; justify-self: end; }
      .cbb-slot-c  { grid-column: 3; grid-row: 1; justify-self: start; }
      .cbb-slot-sf { grid-column: 1; grid-row: 2; justify-self: start; }
      .cbb-slot-sg { grid-column: 3; grid-row: 2; justify-self: end; }
      .cbb-slot-pg { grid-column: 2; grid-row: 3; justify-self: center; }

      .cbb-court-card {
        width: 100%;
        max-width: 228px;
        background: rgba(250, 246, 236, 0.94);
        border: 1.5px solid #1f1b17;
        border-top: 3.5px solid var(--court-pri, #9a3412);
        border-radius: 2px;
        padding: 7px 8px;
        color: #181512;
        cursor: pointer;
        box-shadow: -3px 3px 0 rgba(24, 21, 18, 0.25);
        transition: transform 0.14s ease, box-shadow 0.14s ease;
      }
      .cbb-court-card:hover {
        transform: translateY(-2px);
        box-shadow: -4px 6px 0 rgba(24, 21, 18, 0.34);
      }
      .cbb-bench-card {
        background: rgba(250, 246, 236, 0.88);
        border: 1px solid rgba(31, 27, 23, 0.35);
        border-left: 3px solid var(--court-pri, #9a3412);
        border-radius: 2px;
        padding: 7px 8px;
        color: #181512;
        cursor: pointer;
        transition: background-color 0.14s ease, transform 0.12s ease;
      }
      .cbb-bench-card:hover {
        background: #faf6ec;
        transform: translateY(-1px);
      }
      @media (max-width: 640px) {
        .cbb-court-grid {
          grid-template-columns: repeat(2, minmax(0, 1fr));
          min-height: auto;
        }
        .cbb-slot-pf, .cbb-slot-c, .cbb-slot-sf, .cbb-slot-sg { grid-column: auto; grid-row: auto; justify-self: stretch; }
        .cbb-slot-pg { grid-column: 1 / -1; grid-row: auto; justify-self: center; }
        .cbb-court-card { max-width: 100%; }
      }
    `;
    document.head.appendChild(st);
  }

  function renderLineupCourtHtml(teamObj, rawRoster, opts = {}) {
    ensureArchetypeStyles();
    ensureCourtStyles();
    const qualOnly = opts.qualifiedOnly !== false;
    const posFilter = opts.posFilter || 'ALL';
    const meta = STATE.playersPayload?.meta || {};
    const teamName = teamObj?.team || '';

    const allNorm = (rawRoster || []).map((r) => normalizePlayer(r, teamName, meta));
    const filtered = qualOnly ? allNorm.filter((p) => p.qualified) : allNorm;
    const courtPool = filtered.length >= 5 ? filtered : allNorm;
    const { starters, bench: rawBench } = assignStartingFormation(courtPool);

    const bench = posFilter === 'ALL'
      ? rawBench
      : rawBench.filter((p) => p.pos_group === posFilter);

    const colors = getTeamColors(teamObj);
    const priIsLight = hexLuminance(colors.primary) > 0.72;
    const pri = priIsLight ? (hexLuminance(colors.alt) < 0.72 ? colors.alt : '#9a3412') : colors.primary;
    const trim = hexLuminance(colors.alt) > 0.42 ? colors.alt : '#faf6ec';
    const mascotSrc = teamObj?.mascot_logo || teamObj?.alt_logo || teamObj?.logo || '';
    const sign = (v, d = 1) => v != null ? `${Number(v) >= 0 ? '+' : ''}${Number(v).toFixed(d)}` : '—';

    const cardHtml = (p, badgeLabel, isBench = false) => {
      const tier = Math.max(0, Math.min(5, Number(p.level_tier || 0)));
      const cardRing = tier >= 3 ? `cbb-lvl-ring-${tier}` : '';
      return `
        <div class="${isBench ? 'cbb-bench-card' : 'cbb-court-card'} ${cardRing}"
             style="--court-pri:${esc(pri)};"
             onclick="window.CbbPlayerDossier.hideHoverTip(); window.openPlayerDossier('${escJs(p.slug)}');"
             onmouseenter="window.CbbPlayerDossier.showHoverTip(event, '${escJs(p.slug)}')"
             onmousemove="window.CbbPlayerDossier.moveHoverTip(event)"
             onmouseleave="window.CbbPlayerDossier.hideHoverTip()">
          <div style="display:flex;align-items:center;gap:7px;">
            ${avatarHtml(p, teamObj, `${isBench ? 'w-9 h-9' : 'w-10 h-10'} cbb-lvl-ring-${tier}`)}
            <div style="min-width:0;flex:1;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:4px;">
                <span style="font-family:'JetBrains Mono',monospace;font-size:9px;font-weight:800;padding:1px 4px;background:${esc(pri)};color:#faf6ec;border-radius:1px;">${esc(badgeLabel)}</span>
                <span style="font-family:'JetBrains Mono',monospace;font-size:9.5px;color:#6f675b;">${Number(p.min_pct || 0).toFixed(0)}% Min</span>
              </div>
              <div style="font-family:'Playfair Display',Georgia,serif;font-weight:900;font-size:12.5px;line-height:1.15;color:#181512;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;">
                ${esc(p.name)}
              </div>
              <div style="font-family:'JetBrains Mono',monospace;font-size:9.5px;color:#4a443b;">
                ${esc(p.cls || '—')} • ${esc(p.ht || '—')}${p.num ? ` • #${esc(p.num)}` : ''}
              </div>
            </div>
          </div>
          <div style="margin-top:5px;">
            ${archetypeBadgeHtml(p, { compact: true, showInfo: true })}
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;margin-top:5px;padding-top:4px;border-top:1px solid rgba(31,27,23,0.16);font-family:'JetBrains Mono',monospace;font-size:10px;">
            <span style="font-weight:700;color:#181512;">${Number(p.pts || 0).toFixed(1)}p / ${Number(p.treb || 0).toFixed(1)}r / ${Number(p.ast || 0).toFixed(1)}a</span>
            <span style="font-weight:800;color:${Number(p.bpm) >= 0 ? '#065f46' : '#9f1239'};">BPM ${sign(p.bpm, 1)}</span>
          </div>
        </div>
      `;
    };

    const bySlot = {};
    starters.forEach((s) => { bySlot[s.slot] = s.player; });

    return `
      <div class="space-y-3.5" style="--court-pri:${esc(pri)};--court-trim:${esc(trim)};">
        <div class="cbb-court-shell">
          <svg class="cbb-court-svg" viewBox="0 0 800 500" preserveAspectRatio="none" aria-hidden="true">
            <rect x="0" y="0" width="800" height="500" fill="${esc(pri)}" fill-opacity="0.10" />
            <rect x="304" y="0" width="192" height="212" fill="${esc(pri)}" fill-opacity="0.80" stroke="${esc(trim)}" stroke-width="3" />
            <circle cx="400" cy="212" r="68" fill="none" stroke="${esc(trim)}" stroke-width="3" />
            <path d="M 332 212 A 68 68 0 0 1 468 212" fill="${esc(pri)}" fill-opacity="0.22" stroke="${esc(trim)}" stroke-width="2.5" stroke-dasharray="7 6" />
            <line x1="364" y1="24" x2="436" y2="24" stroke="#faf6ec" stroke-width="4" />
            <circle cx="400" cy="37" r="9" fill="none" stroke="#f97316" stroke-width="3" />
            <path d="M 358 37 A 42 42 0 0 0 442 37" fill="none" stroke="${esc(trim)}" stroke-width="2.5" />
            <line x1="68" y1="0" x2="68" y2="112" stroke="${esc(pri)}" stroke-width="3.5" stroke-opacity="0.85" />
            <line x1="732" y1="0" x2="732" y2="112" stroke="${esc(pri)}" stroke-width="3.5" stroke-opacity="0.85" />
            <path d="M 68 112 A 340 285 0 0 0 732 112" fill="none" stroke="${esc(pri)}" stroke-width="3.5" stroke-opacity="0.85" />
            <line x1="0" y1="498" x2="800" y2="498" stroke="${esc(pri)}" stroke-width="6" />
            <path d="M 320 500 A 80 65 0 0 1 480 500" fill="${esc(pri)}" fill-opacity="0.22" stroke="${esc(pri)}" stroke-width="3" />
          </svg>

          ${mascotSrc ? `<img src="${esc(mascotSrc)}" alt="" class="cbb-court-mascot" onerror="this.style.display='none'" />` : ''}

          <div class="cbb-court-grid">
            ${bySlot.PF ? `<div class="cbb-slot-pf">${cardHtml(bySlot.PF, 'PF')}</div>` : ''}
            ${bySlot.C  ? `<div class="cbb-slot-c">${cardHtml(bySlot.C, 'C')}</div>` : ''}
            ${bySlot.SF ? `<div class="cbb-slot-sf">${cardHtml(bySlot.SF, 'SF')}</div>` : ''}
            ${bySlot.SG ? `<div class="cbb-slot-sg">${cardHtml(bySlot.SG, 'SG')}</div>` : ''}
            ${bySlot.PG ? `<div class="cbb-slot-pg">${cardHtml(bySlot.PG, 'PG')}</div>` : ''}
          </div>
        </div>

        <div class="space-y-2">
          <div style="display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid rgba(31,27,23,0.28);padding-bottom:4px;font-family:'JetBrains Mono',monospace;">
            <span style="font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.12em;color:#4a443b;">
              Bench Rotation (${bench.length}) • Sorted by BPM
            </span>
            <span style="font-size:9.5px;color:#6f675b;">Hover card for GmSc / BPR • Click for Player Dossier</span>
          </div>
          ${bench.length ? `
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              ${bench.map((p) => cardHtml(p, p.pos, true)).join('')}
            </div>
          ` : `<div style="font-family:'Newsreader',Georgia,serif;font-style:italic;font-size:12px;color:#6f675b;padding:6px 0;">No additional ${qualOnly ? 'qualified ' : ''}bench players match this filter.</div>`}
        </div>
      </div>
    `;
  }

  window.CbbPlayerDossier = {
    init: indexPlayers,
    ensureLoaded: ensurePlayersLoaded,
    ensureTeamColors,
    getTeamColors,
    getTeamRoster: (teamName) => STATE.playersPayload?.rosters?.[teamName] || [],
    normalizePlayer,
    findByTeamAndName,
    avatarHtml,
    archetypeBadgeHtml,
    openArchetypeLegend,
    closeArchetypeLegend,
    showHoverTip,
    moveHoverTip,
    hideHoverTip,
    renderLineupCourtHtml,
    open: openPlayerDossier,
    close: closePlayerDossier,
    setMetric: (m) => { if (STATE.activePlayer) renderHistoryChart(STATE.activePlayer, m); }
  };
  window.openPlayerDossier = openPlayerDossier;
})();