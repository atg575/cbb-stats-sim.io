// docs/js/matchup_worker.js — Exact 29-Outcome Monte Carlo Port of cbb_sim_live_moreyz.py
'use strict';

const PTS_LUT = new Int32Array([
  0, 3, 4, 3, 3,
  3, 2, 2, 2, 1, 1, 1, 0, 0,
  0, 0,
  2, 3, 2, 2,
  2, 1, 1, 1, 0, 0,
  0, 0,
  0
]);

const FL_LUT = new Int16Array([
  0, 0, 1, 1, 1,
  1, 1, 1, 1, 1, 1, 1, 1, 1,
  0, 0,
  0, 1, 1, 1,
  1, 1, 1, 1, 1, 1,
  0, 0,
  1
]);

const IS_ORB_CONT = new Uint8Array(29);
[3, 7, 10, 12, 14, 18, 22, 24, 26].forEach((idx) => { IS_ORB_CONT[idx] = 1; });

// [2pm, 2pa, 3pm, 3pa, ftm, fta, orb, opp_drb, tov, opp_pf]
const STAT_LUT = [
  [0, 0, 0, 0, 0, 0, 0, 0, 1, 0], // 0  TOV
  [0, 0, 1, 1, 0, 0, 0, 0, 0, 0], // 1  3M
  [0, 0, 1, 1, 1, 1, 0, 0, 0, 1], // 2  3M+1 make FT
  [0, 0, 1, 1, 0, 1, 1, 0, 0, 1], // 3  3M+1 miss FT -> ORB
  [0, 0, 1, 1, 0, 1, 0, 1, 0, 1], // 4  3M+1 miss FT -> DRB
  [0, 0, 0, 0, 3, 3, 0, 0, 0, 1], // 5  3FT 3/3
  [0, 0, 0, 0, 2, 3, 0, 0, 0, 1], // 6  3FT 2/3 make last
  [0, 0, 0, 0, 2, 3, 1, 0, 0, 1], // 7  3FT 2/3 miss last -> ORB
  [0, 0, 0, 0, 2, 3, 0, 1, 0, 1], // 8  3FT 2/3 miss last -> DRB
  [0, 0, 0, 0, 1, 3, 0, 0, 0, 1], // 9  3FT 1/3 make last
  [0, 0, 0, 0, 1, 3, 1, 0, 0, 1], // 10 3FT 1/3 miss last -> ORB
  [0, 0, 0, 0, 1, 3, 0, 1, 0, 1], // 11 3FT 1/3 miss last -> DRB
  [0, 0, 0, 0, 0, 3, 1, 0, 0, 1], // 12 3FT 0/3 -> ORB
  [0, 0, 0, 0, 0, 3, 0, 1, 0, 1], // 13 3FT 0/3 -> DRB
  [0, 0, 0, 1, 0, 0, 1, 0, 0, 0], // 14 Missed 3 -> ORB
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0], // 15 Missed 3 -> DRB
  [1, 1, 0, 0, 0, 0, 0, 0, 0, 0], // 16 2M
  [1, 1, 0, 0, 1, 1, 0, 0, 0, 1], // 17 2M+1 make FT
  [1, 1, 0, 0, 0, 1, 1, 0, 0, 1], // 18 2M+1 miss FT -> ORB
  [1, 1, 0, 0, 0, 1, 0, 1, 0, 1], // 19 2M+1 miss FT -> DRB
  [0, 0, 0, 0, 2, 2, 0, 0, 0, 1], // 20 2FT 2/2
  [0, 0, 0, 0, 1, 2, 0, 0, 0, 1], // 21 2FT 1/2 make last
  [0, 0, 0, 0, 1, 2, 1, 0, 0, 1], // 22 2FT 1/2 miss last -> ORB
  [0, 0, 0, 0, 1, 2, 0, 1, 0, 1], // 23 2FT 1/2 miss last -> DRB
  [0, 0, 0, 0, 0, 2, 1, 0, 0, 1], // 24 2FT 0/2 -> ORB
  [0, 0, 0, 0, 0, 2, 0, 1, 0, 1], // 25 2FT 0/2 -> DRB
  [0, 1, 0, 0, 0, 0, 1, 0, 0, 0], // 26 Missed 2 -> ORB
  [0, 1, 0, 0, 0, 0, 0, 1, 0, 0], // 27 Missed 2 -> DRB
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 1], // 28 Non-shooting Personal Foul
];

const MODEL_CONFIGS = {
  'Live Morey Z':      { ratingMode: 'live',      probMode: 'moreyz', useSizeOrb: false, tempoKey: 'live_tempo' },
  'Consensus Morey Z': { ratingMode: 'consensus', probMode: 'moreyz', useSizeOrb: true,  tempoKey: 'con_tempo'  },
  'Live Log5':         { ratingMode: 'live',      probMode: 'log5',   useSizeOrb: false, tempoKey: 'live_tempo' },
  'Consensus Log5':    { ratingMode: 'consensus', probMode: 'log5',   useSizeOrb: true,  tempoKey: 'con_tempo'  },
  'Adj. Eff.':         { ratingMode: 'adj_eff',   probMode: 'avg',    useSizeOrb: false, tempoKey: 'kp_tempo'   },
  'Base':              { ratingMode: 'base',      probMode: 'avg',    useSizeOrb: false, tempoKey: 'pace'       }
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(x, lo, hi, fb) {
  const v = Number(x);
  if (!Number.isFinite(v)) return fb !== undefined ? fb : lo;
  return Math.max(lo, Math.min(hi, v));
}

function safePos(v, def, lo = 1e-6) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return def;
  return Math.max(lo, n);
}

function toDec(v, def) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return def;
  return n > 1.0 ? n / 100.0 : n;
}

function moreyz(a, b, l) {
  if (!(l > 0 && l < 1)) return a;
  const sd = Math.sqrt(l * (1.0 - l));
  const z = ((a - l) / sd + (b - l) / sd) / Math.SQRT2;
  return (z * sd) + l;
}

function log5Rate(a, b, l) {
  if (!(l > 0 && l < 1)) return a;
  const num = (a * b) / l;
  const den = num + (((1.0 - a) * (1.0 - b)) / (1.0 - l));
  return den !== 0 ? num / den : a;
}

function normalizeTeamProfile(t, la) {
  const pace = safePos(t.pace || t.con_tempo || t.live_tempo, la.pace, 45);
  const poss = safePos(t.poss || pace, pace, 45);
  const oppPoss = safePos(t.opp_poss || pace, pace, 45);

  const twoPct = toDec(t.two_pct, la.twoPct);
  const threePct = toDec(t.three_pct, la.threePct);
  const fgPct = toDec(t.fg_pct, 0.45);
  const efgPct = toDec(t.efg_pct, 0.52);
  const ftPct = toDec(t.ft_pct, la.ftPct);
  const tovPct = toDec(t.tov_pct, la.tovPct);
  const orbPct = toDec(t.orb_pct, la.orbPct);
  const ftr = toDec(t.ftr, la.ftr);

  // Derive 2PA/3PA and Opp 2P%/3P% cleanly if build_pages_site.py hasn't exported raw columns yet
  const oppEfg = toDec(t.opp_efg_pct, 0.51);
  const oppScale = oppEfg / 0.51;
  const oppTwoPct = toDec(t.opp_two_pct, clamp(la.twoPct * oppScale, 0.36, 0.64, la.twoPct));
  const oppThreePct = toDec(t.opp_three_pct, clamp(la.threePct * oppScale, 0.24, 0.44, la.threePct));
  const oppTovPct = toDec(t.opp_tov_pct, la.tovPct);
  const oppOrbPct = toDec(t.opp_orb_pct, la.orbPct);
  const oppFtr = toDec(t.opp_ftr, la.ftr);

  const estThreePar = clamp((2 * Math.max(0.015, efgPct - fgPct)) / Math.max(0.22, threePct), 0.20, 0.54, 0.39);
  const estFga = clamp((poss * (1 - tovPct)) / Math.max(0.55, 1 - orbPct * (1 - fgPct) + 0.44 * ftr), 45, 75, 58.5);
  const threePa = safePos(t.three_pa, estFga * estThreePar, 8);
  const twoPa = safePos(t.two_pa, Math.max(15, estFga - threePa), 15);
  const oppThreePa = safePos(t.opp_three_pa, la.threePa, 8);
  const oppTwoPa = safePos(t.opp_two_pa, la.twoPa, 15);

  const rawO = safePos(t.ortg_raw || (t.ppg > 0 ? (t.ppg / pace) * 100 : 0), t.con_ortg || 105, 60);
  const rawD = safePos(t.opp_ortg_raw || (t.opp_ppg > 0 ? (t.opp_ppg / pace) * 100 : 0), t.con_drtg || 105, 60);

  return {
    team: t.team,
    poss, oppPoss, pace,
    rawO, rawD,
    twoPa, threePa, oppTwoPa, oppThreePa,
    twoPct, threePct, oppTwoPct, oppThreePct,
    ftPct, tovPct, oppTovPct, orbPct, oppOrbPct, ftr, oppFtr,
    pf: safePos(t.opp_pf, la.pf, 8),        // matches cbb_sim_live_moreyz.py: team PF drawn = Opp PF
    oppPf: safePos(t.pf, la.pf, 8),
    liveO: safePos(t.live_ortg, rawO, 60),
    liveD: safePos(t.live_drtg, rawD, 60),
    liveT: safePos(t.live_tempo, pace, 45),
    conO: safePos(t.con_ortg, rawO, 60),
    conD: safePos(t.con_drtg, rawD, 60),
    conT: safePos(t.con_tempo, pace, 45),
    kpO: safePos(t.kp_ortg, rawO, 60),
    kpD: safePos(t.kp_drtg, rawD, 60),
    kpT: safePos(t.kp_tempo || t.con_tempo, pace, 45),
    srs: clamp(t.srs, -40, 40, 0),
    effHt: clamp(t.eff_ht, -10, 10, 0),
    hca: clamp(t.hca, 0, 8, la.hca)
  };
}

function calculateModelStrengths(off, def, la, ratingMode, hcaPts, isHome) {
  let sosMult = 1.0;
  let sizeAdv = 1.0;

  if (ratingMode === 'base') {
    sosMult = clamp(1.0 + 0.004 * (off.srs - def.srs), 0.75, 1.35, 1.0);
  } else {
    let modO, modD, laModO, laModD;
    if (ratingMode === 'live') {
      modO = off.liveO; modD = def.liveD; laModO = la.liveO; laModD = la.liveD;
    } else if (ratingMode === 'consensus') {
      modO = off.conO; modD = def.conD; laModO = la.conO; laModD = la.conD;
    } else {
      modO = off.kpO; modD = def.kpD; laModO = la.kpO; laModD = la.kpD;
    }
    const offSos = (modO / laModO) / (off.rawO / la.rawO);
    const defSos = (modD / laModD) / (def.rawD / la.rawD);
    sosMult = clamp(offSos * defSos, 0.70, 1.40, 1.0);
    sizeAdv = Math.max(0.5, 1.0 + 0.05 * (off.effHt - def.effHt));
  }

  if (hcaPts > 0) {
    const hcaMult = isHome ? (1.0 + hcaPts / 96.0) : (1.0 - hcaPts / 96.0);
    sosMult = clamp(sosMult * hcaMult, 0.65, 1.45, 1.0);
  }

  return { sosMult, sizeAdv };
}

function precomputeFlatProbs(off, def, la, rs, probMode, useSizeOrb) {
  const l2pa = la.twoPa / la.poss;
  const l3pa = la.threePa / la.poss;
  const lPf = la.pf / la.poss;

  const sosMult = clamp(rs.sosMult, 0.65, 1.45, 1.0);
  const shootAdj = Math.pow(sosMult, 0.75);
  const tovAdj = Math.pow(sosMult, -0.35);
  const orbAdj = Math.pow(sosMult, 0.20);

  let twoP, threeP, fgS, thS, tovP, orbP, ftP, flP;
  if (probMode === 'moreyz' || probMode === 'log5') {
    const fn = probMode === 'moreyz' ? moreyz : log5Rate;
    twoP = fn(off.twoPa / off.poss, def.oppTwoPa / def.oppPoss, l2pa);
    threeP = fn(off.threePa / off.poss, def.oppThreePa / def.oppPoss, l3pa);
    fgS = fn(off.twoPct, def.oppTwoPct, la.twoPct) * shootAdj;
    thS = fn(off.threePct, def.oppThreePct, la.threePct) * shootAdj;
    tovP = fn(off.tovPct, def.oppTovPct, la.tovPct) * tovAdj;
    orbP = fn(off.orbPct, def.oppOrbPct, la.orbPct) * orbAdj;
    ftP = fn(off.ftr, def.oppFtr, la.ftr);
    flP = fn(off.pf / off.poss, def.oppPf / def.oppPoss, lPf) * 0.50;
  } else {
    twoP = ((off.twoPa / off.poss) + (def.oppTwoPa / def.oppPoss)) / 2.0;
    threeP = ((off.threePa / off.poss) + (def.oppThreePa / def.oppPoss)) / 2.0;
    fgS = ((off.twoPct + def.oppTwoPct) / 2.0) * shootAdj;
    thS = ((off.threePct + def.oppThreePct) / 2.0) * shootAdj;
    tovP = ((off.tovPct + def.oppTovPct) / 2.0) * tovAdj;
    orbP = ((off.orbPct + def.oppOrbPct) / 2.0) * orbAdj;
    ftP = (off.ftr + def.oppFtr) / 2.0;
    flP = ((off.pf + def.oppPf) / (4.0 * off.poss)) * 0.50;
  }

  if (useSizeOrb) orbP *= clamp(rs.sizeAdv, 0.5, 2.0, 1.0);

  tovP = clamp(tovP, 0, 10, 0.15);
  threeP = clamp(threeP, 0, 10, 0.30);
  twoP = clamp(twoP, 0, 10, 0.45);
  flP = clamp(flP, 0, 10, 0.10);
  const tot = tovP + threeP + twoP + flP;
  if (tot > 0) {
    tovP /= tot; threeP /= tot; twoP /= tot; flP /= tot;
  } else {
    tovP = 0.15; threeP = 0.30; twoP = 0.45; flP = 0.10;
  }

  fgS = clamp(fgS, 0, 1, 0.50);
  thS = clamp(thS, 0, 1, 0.33);
  orbP = clamp(orbP, 0, 1, 0.30);
  ftP = clamp(ftP, 0, 1, 0.33);

  const p = clamp(off.ftPct, 0, 1, 0.72);
  const q = 1.0 - p;
  const ftOrb = clamp((off.orbPct + def.oppOrbPct) / 5.0, 0, 1, 0.12);
  const ftDrb = 1.0 - ftOrb;

  const foulOn2 = clamp(ftP * 0.40, 0, 0.45, 0.13);
  const foulOn3 = clamp(ftP / 25.0, 0, 0.12, 0.013);

  const p3ft = threeP * foulOn3;
  const p3fga = threeP * (1.0 - foulOn3);
  const p3m1 = p3fga * thS * clamp(ftP / 20.0, 0, 1, 0.015);
  const p3m = p3fga * thS * (1.0 - clamp(ftP / 20.0, 0, 1, 0.015));
  const p3ob = p3fga * (1.0 - thS) * orbP;
  const p3db = p3fga * (1.0 - thS) * (1.0 - orbP);

  const p2ft = twoP * foulOn2;
  const p2fga = twoP * (1.0 - foulOn2);
  const p2m1 = p2fga * fgS * clamp(ftP / 5.0, 0, 1, 0.065);
  const p2m = p2fga * fgS * (1.0 - clamp(ftP / 5.0, 0, 1, 0.065));
  const p2ob = p2fga * (1.0 - fgS) * orbP;
  const p2db = p2fga * (1.0 - fgS) * (1.0 - orbP);

  const flat = new Float64Array([
    tovP,
    p3m, p3m1 * p, p3m1 * q * ftOrb, p3m1 * q * ftDrb,
    p3ft * (p * p * p),
    p3ft * (2.0 * p * p * q),
    p3ft * (p * p * q * ftOrb),
    p3ft * (p * p * q * ftDrb),
    p3ft * (p * q * q),
    p3ft * (2.0 * p * q * q * ftOrb),
    p3ft * (2.0 * p * q * q * ftDrb),
    p3ft * (q * q * q * ftOrb),
    p3ft * (q * q * q * ftDrb),
    p3ob, p3db,
    p2m, p2m1 * p, p2m1 * q * ftOrb, p2m1 * q * ftDrb,
    p2ft * (p * p),
    p2ft * (q * p),
    p2ft * (p * q * ftOrb),
    p2ft * (p * q * ftDrb),
    p2ft * (q * q * ftOrb),
    p2ft * (q * q * ftDrb),
    p2ob, p2db,
    flP
  ]);

  let s = 0;
  for (let i = 0; i < 29; i++) {
    if (!Number.isFinite(flat[i]) || flat[i] < 0) flat[i] = 0;
    s += flat[i];
  }
  const cdf = new Float64Array(29);
  let acc = 0;
  if (s <= 0) {
    cdf.fill(1.0);
  } else {
    for (let i = 0; i < 29; i++) {
      acc += flat[i] / s;
      cdf[i] = acc;
    }
    cdf[28] = 1.0;
  }

  return { cdf, ftPct: p, ftOrb };
}

function sampleCdf(cdf, u) {
  let lo = 0, hi = 28;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (u < cdf[mid]) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

function simTeamPeriod(side, nPoss, rng, initFouls, isOt, counts, extra) {
  const { cdf, ftPct, ftOrb } = side;
  const halfMark = isOt ? -1 : (nPoss >>> 1);
  let pts = 0;
  let oppFouls = initFouls;

  for (let p = 0; p < nPoss; p++) {
    if (p === halfMark) oppFouls = 0;

    let active = true;
    while (active) {
      active = false;
      const o = sampleCdf(cdf, rng());
      pts += PTS_LUT[o];
      oppFouls += FL_LUT[o];
      if (counts) counts[o]++;

      if (IS_ORB_CONT[o]) {
        active = true;
      } else if (o === 28) {
        if (oppFouls < 7) {
          active = true;
        } else if (oppFouls < 10) {
          // 1-and-1 bonus
          if (extra) extra[1]++;
          if (rng() < ftPct) {
            pts++;
            if (extra) extra[0]++;
            if (extra) extra[1]++;
            if (rng() < ftPct) {
              pts++;
              if (extra) extra[0]++;
            } else if (rng() < ftOrb) {
              if (extra) extra[2]++;
              active = true;
            } else if (extra) {
              extra[3]++;
            }
          } else if (rng() < ftOrb) {
            if (extra) extra[2]++;
            active = true;
          } else if (extra) {
            extra[3]++;
          }
        } else {
          // Double bonus (2 shots)
          if (extra) extra[1] += 2;
          if (rng() < ftPct) { pts++; if (extra) extra[0]++; }
          if (rng() < ftPct) {
            pts++;
            if (extra) extra[0]++;
          } else if (rng() < ftOrb) {
            if (extra) extra[2]++;
            active = true;
          } else if (extra) {
            extra[3]++;
          }
        }
      }
    }
  }
  return { pts, oppFouls };
}

function runSingleModel(modelName, teamA, teamB, la, venue, iterations, trackBox, onProgress) {
  const cfg = MODEL_CONFIGS[modelName] || MODEL_CONFIGS['Live Morey Z'];
  const rawHca = venue === 'homeB' ? teamB.hca : (venue === 'homeA' ? teamA.hca : 0.0);
  const hcaPts = venue === 'neutral' ? 0.0 : rawHca;

  const rsA = calculateModelStrengths(teamA, teamB, la, cfg.ratingMode, hcaPts, venue === 'homeA');
  const rsB = calculateModelStrengths(teamB, teamA, la, cfg.ratingMode, hcaPts, venue === 'homeB');

  const sideA = precomputeFlatProbs(teamA, teamB, la, rsA, cfg.probMode, cfg.useSizeOrb);
  const sideB = precomputeFlatProbs(teamB, teamA, la, rsB, cfg.probMode, cfg.useSizeOrb);

  const tA = cfg.tempoKey === 'live_tempo' ? teamA.liveT : (cfg.tempoKey === 'con_tempo' ? teamA.conT : (cfg.tempoKey === 'kp_tempo' ? teamA.kpT : teamA.pace));
  const tB = cfg.tempoKey === 'live_tempo' ? teamB.liveT : (cfg.tempoKey === 'con_tempo' ? teamB.conT : (cfg.tempoKey === 'kp_tempo' ? teamB.kpT : teamB.pace));
  const nPoss = Math.max(45, Math.round((tA + tB) / 2.0));
  const otPoss = Math.max(1, Math.round(nPoss / 8.0));

  const rng = mulberry32((Date.now() ^ (Math.random() * 0xffffffff)) >>> 0);

  let winsA = 0, winsB = 0, otGames = 0, doubleOtGames = 0;
  let ptsSumA = 0, ptsSumB = 0, possSum = 0;
  const marginBuckets = new Int32Array(121); // index 60 = margin 0 (-60 .. +60)

  const countsA = trackBox ? new Float64Array(29) : null;
  const countsB = trackBox ? new Float64Array(29) : null;
  const extraA = trackBox ? [0, 0, 0, 0] : null; // [ftm, fta, orb, opp_drb]
  const extraB = trackBox ? [0, 0, 0, 0] : null;

  const progressStep = Math.max(5000, Math.floor(iterations / 10));

  for (let i = 0; i < iterations; i++) {
    const rA = simTeamPeriod(sideA, nPoss, rng, 0, false, countsA, extraA);
    const rB = simTeamPeriod(sideB, nPoss, rng, 0, false, countsB, extraB);
    let sA = rA.pts, sB = rB.pts;
    let fA = rA.oppFouls, fB = rB.oppFouls;
    possSum += nPoss;

    let otRound = 0;
    while (sA === sB && otRound < 10) {
      otRound++;
      if (otRound === 1) otGames++;
      else if (otRound === 2) doubleOtGames++;
      const oA = simTeamPeriod(sideA, otPoss, rng, fA, true, countsA, extraA);
      const oB = simTeamPeriod(sideB, otPoss, rng, fB, true, countsB, extraB);
      sA += oA.pts; sB += oB.pts;
      fA = oA.oppFouls; fB = oB.oppFouls;
      possSum += otPoss;
    }

    if (sA === sB) {
      if (rng() < 0.5) sA++; else sB++;
    }

    if (sA > sB) winsA++; else winsB++;
    ptsSumA += sA;
    ptsSumB += sB;

    const clamped = Math.max(-60, Math.min(60, sA - sB));
    marginBuckets[clamped + 60]++;

    if (onProgress && ((i + 1) % progressStep === 0 || i + 1 === iterations)) {
      onProgress(i + 1, iterations);
    }
  }

  let boxStats = null;
  if (trackBox) {
    const agg = (counts, extra) => {
      const tot = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
      for (let o = 0; o < 29; o++) {
        const c = counts[o];
        if (!c) continue;
        const row = STAT_LUT[o];
        for (let k = 0; k < 10; k++) tot[k] += c * row[k];
      }
      tot[4] += extra[0];
      tot[5] += extra[1];
      tot[6] += extra[2];
      tot[7] += extra[3];
      return tot;
    };
    const rawA = agg(countsA, extraA);
    const rawB = agg(countsB, extraB);
    const avgPoss = possSum / iterations;

    const fmtBox = (offTot, defTot, avgPts, oppAvgPts) => {
      const twoPm = offTot[0] / iterations, twoPa = offTot[1] / iterations;
      const tpm = offTot[2] / iterations, tpa = offTot[3] / iterations;
      const ftm = offTot[4] / iterations, fta = offTot[5] / iterations;
      const orb = offTot[6] / iterations, drb = defTot[7] / iterations;
      const tov = offTot[8] / iterations, pf = defTot[9] / iterations;
      const fgm = twoPm + tpm, fga = twoPa + tpa;
      return {
        pts: Number(avgPts.toFixed(1)),
        fgm: Number(fgm.toFixed(1)), fga: Number(fga.toFixed(1)),
        fgPct: fga > 0 ? Number(((fgm / fga) * 100).toFixed(1)) : 0,
        twoPm: Number(twoPm.toFixed(1)), twoPa: Number(twoPa.toFixed(1)),
        twoPct: twoPa > 0 ? Number(((twoPm / twoPa) * 100).toFixed(1)) : 0,
        tpm: Number(tpm.toFixed(1)), tpa: Number(tpa.toFixed(1)),
        threePct: tpa > 0 ? Number(((tpm / tpa) * 100).toFixed(1)) : 0,
        ftm: Number(ftm.toFixed(1)), fta: Number(fta.toFixed(1)),
        ftPct: fta > 0 ? Number(((ftm / fta) * 100).toFixed(1)) : 0,
        orb: Number(orb.toFixed(1)), drb: Number(drb.toFixed(1)),
        trb: Number((orb + drb).toFixed(1)),
        tov: Number(tov.toFixed(1)), pf: Number(pf.toFixed(1)),
        efgPct: fga > 0 ? Number((((fgm + 0.5 * tpm) / fga) * 100).toFixed(1)) : 0,
        tovPct: (fga + 0.44 * fta + tov) > 0 ? Number(((tov / (fga + 0.44 * fta + tov)) * 100).toFixed(1)) : 0,
        orbPct: (orb + (offTot[7] / iterations)) > 0 ? Number(((orb / (orb + (offTot[7] / iterations))) * 100).toFixed(1)) : 0,
        ftr: fga > 0 ? Number(((fta / fga) * 100).toFixed(1)) : 0,
        ortg: avgPoss > 0 ? Number(((avgPts / avgPoss) * 100).toFixed(1)) : 0,
        drtg: avgPoss > 0 ? Number(((oppAvgPts / avgPoss) * 100).toFixed(1)) : 0,
        pace: Number(avgPoss.toFixed(1))
      };
    };

    boxStats = [
      fmtBox(rawA, rawB, ptsSumA / iterations, ptsSumB / iterations),
      fmtBox(rawB, rawA, ptsSumB / iterations, ptsSumA / iterations)
    ];
  }

  const wpA = (winsA / iterations) * 100;
  const wpB = 100 - wpA;
  const maxWp = Math.max(wpA, wpB);
  const cert = maxWp >= 90 ? '90%+' : (maxWp >= 75 ? '75%+' : (maxWp >= 60 ? '60%+' : '50%+'));

  // Median margin from histogram
  let cum = 0, half = iterations / 2, medianMargin = 0;
  for (let b = 0; b < 121; b++) {
    cum += marginBuckets[b];
    if (cum >= half) { medianMargin = b - 60; break; }
  }

  return {
    model: modelName,
    iterations,
    nPoss,
    hcaApplied: Number(hcaPts.toFixed(2)),
    wpA: Number(wpA.toFixed(2)),
    wpB: Number(wpB.toFixed(2)),
    psA: Number((ptsSumA / iterations).toFixed(1)),
    psB: Number((ptsSumB / iterations).toFixed(1)),
    avgMargin: Number(((ptsSumA - ptsSumB) / iterations).toFixed(1)),
    medianMargin,
    otPct: Number(((otGames / iterations) * 100).toFixed(2)),
    doubleOtPct: Number(((doubleOtGames / iterations) * 100).toFixed(2)),
    cert,
    marginBuckets: Array.from(marginBuckets),
    boxStats
  };
}

self.onmessage = ({ data }) => {
  const { runId, teamARaw, teamBRaw, leagueAvg, venue = 'neutral', model = 'Live Morey Z', iterations = 100000 } = data;
  const t0 = performance.now();

  const teamA = normalizeTeamProfile(teamARaw, leagueAvg);
  const teamB = normalizeTeamProfile(teamBRaw, leagueAvg);

  if (model === 'ALL') {
    const modelNames = Object.keys(MODEL_CONFIGS);
    const results = {};
    const totalWork = iterations * modelNames.length;
    let completedBase = 0;

    modelNames.forEach((mName, idx) => {
      const trackBox = mName === 'Live Morey Z';
      results[mName] = runSingleModel(mName, teamA, teamB, leagueAvg, venue, iterations, trackBox, (done) => {
        self.postMessage({
          type: 'progress',
          runId,
          done: completedBase + done,
          total: totalWork,
          label: `Simulating ${mName} (${idx + 1}/${modelNames.length})...`
        });
      });
      completedBase += iterations;
    });

    self.postMessage({
      type: 'done',
      runId,
      mode: 'ALL',
      primary: results['Live Morey Z'],
      allModels: results,
      elapsedMs: Math.round(performance.now() - t0)
    });
  } else {
    const res = runSingleModel(model, teamA, teamB, leagueAvg, venue, iterations, true, (done, total) => {
      self.postMessage({
        type: 'progress',
        runId,
        done,
        total,
        label: `Simulating ${model} (${done.toLocaleString()} / ${total.toLocaleString()})...`
      });
    });

    self.postMessage({
      type: 'done',
      runId,
      mode: 'SINGLE',
      primary: res,
      allModels: { [model]: res },
      elapsedMs: Math.round(performance.now() - t0)
    });
  }
};