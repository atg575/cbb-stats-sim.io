import json
import math
import os

import numpy as np
import pandas as pd


def moreyz(team_rate, opp_allow_rate, league_avg):
    """Calculates the Morey Z matchup probability of an event occurring."""
    if not (0.0 < league_avg < 1.0):
        return team_rate

    std_dev = math.sqrt(league_avg * (1.0 - league_avg))
    z_offense = (team_rate - league_avg) / std_dev
    z_defense = (opp_allow_rate - league_avg) / std_dev
    z_matchup = (z_offense + z_defense) / math.sqrt(2.0)
    return (z_matchup * std_dev) + league_avg


def _log5_rate(a, b, l):
    """Calculates the Log5 matchup probability of an event occurring."""
    if not (0.0 < l < 1.0):
        return a
    num = (a * b) / l
    den = num + (((1.0 - a) * (1.0 - b)) / (1.0 - l))
    return num / den if den != 0 else a


def _clamp(x, lo=0.0, hi=1.0, fallback=None):
    try:
        v = float(x)
        if not math.isfinite(v):
            return lo if fallback is None else fallback
        return max(lo, min(hi, v))
    except (TypeError, ValueError):
        return lo if fallback is None else fallback


def _safe_pos(d, key, default, lo=1e-6):
    """Return positive finite float from dict, falling back to default if 0/missing/NaN."""
    try:
        v = float(d.get(key))
        if not math.isfinite(v) or v <= 0.0:
            return default
        return max(lo, v)
    except (TypeError, ValueError):
        return default


def _safe_num(d, key, default):
    return _clamp(d.get(key), -1e6, 1e6, default)


# 29 mutually exclusive single-roll outcomes (0..28):
# 0:  TOV
# 1:  Made 3pt
# 2:  Made 3pt + 1 (make FT -> 4 pts)
# 3:  Made 3pt + 1 (miss FT -> ORB, continue)
# 4:  Made 3pt + 1 (miss FT -> DRB)
# 5:  3FT (3/3)
# 6:  3FT (2/3, made 3rd FT)
# 7:  3FT (2/3, missed 3rd FT -> ORB, continue)
# 8:  3FT (2/3, missed 3rd FT -> DRB)
# 9:  3FT (1/3, made 3rd FT)
# 10: 3FT (1/3, missed 3rd FT -> ORB, continue)
# 11: 3FT (1/3, missed 3rd FT -> DRB)
# 12: 3FT (0/3 -> ORB, continue)
# 13: 3FT (0/3 -> DRB)
# 14: Missed 3pt -> ORB (continue)
# 15: Missed 3pt -> DRB
# 16: Made 2pt
# 17: Made 2pt + 1 (make FT -> 3 pts)
# 18: Made 2pt + 1 (miss FT -> ORB, continue)
# 19: Made 2pt + 1 (miss FT -> DRB)
# 20: 2FT (2/2)
# 21: 2FT (1/2, made 2nd FT)
# 22: 2FT (1/2, missed 2nd FT -> ORB, continue)
# 23: 2FT (1/2, missed 2nd FT -> DRB)
# 24: 2FT (0/2 -> ORB, continue)
# 25: 2FT (0/2 -> DRB)
# 26: Missed 2pt -> ORB (continue)
# 27: Missed 2pt -> DRB
# 28: Non-shooting Personal Foul (checks half-resetting team bonus threshold)
_PTS_LUT = np.array([
    0, 3, 4, 3, 3,
    3, 2, 2, 2, 1, 1, 1, 0, 0,
    0, 0,
    2, 3, 2, 2,
    2, 1, 1, 1, 0, 0,
    0, 0,
    0,
], dtype=np.int32)

_FL_LUT = np.array([
    0, 0, 1, 1, 1,
    1, 1, 1, 1, 1, 1, 1, 1, 1,
    0, 0,
    0, 1, 1, 1,
    1, 1, 1, 1, 1, 1,
    0, 0,
    1,
], dtype=np.int16)

# [2pm, 2pa, 3pm, 3pa, ftm, fta, orb, opp_drb, tov, opp_pf]
_STAT_LUT = np.array([
    [0, 0, 0, 0, 0, 0, 0, 0, 1, 0],  # 0  TOV
    [0, 0, 1, 1, 0, 0, 0, 0, 0, 0],  # 1  3M
    [0, 0, 1, 1, 1, 1, 0, 0, 0, 1],  # 2  3M+1 make FT
    [0, 0, 1, 1, 0, 1, 1, 0, 0, 1],  # 3  3M+1 miss FT -> ORB
    [0, 0, 1, 1, 0, 1, 0, 1, 0, 1],  # 4  3M+1 miss FT -> DRB
    [0, 0, 0, 0, 3, 3, 0, 0, 0, 1],  # 5  3FT 3/3
    [0, 0, 0, 0, 2, 3, 0, 0, 0, 1],  # 6  3FT 2/3 make last
    [0, 0, 0, 0, 2, 3, 1, 0, 0, 1],  # 7  3FT 2/3 miss last -> ORB
    [0, 0, 0, 0, 2, 3, 0, 1, 0, 1],  # 8  3FT 2/3 miss last -> DRB
    [0, 0, 0, 0, 1, 3, 0, 0, 0, 1],  # 9  3FT 1/3 make last
    [0, 0, 0, 0, 1, 3, 1, 0, 0, 1],  # 10 3FT 1/3 miss last -> ORB
    [0, 0, 0, 0, 1, 3, 0, 1, 0, 1],  # 11 3FT 1/3 miss last -> DRB
    [0, 0, 0, 0, 0, 3, 1, 0, 0, 1],  # 12 3FT 0/3 -> ORB
    [0, 0, 0, 0, 0, 3, 0, 1, 0, 1],  # 13 3FT 0/3 -> DRB
    [0, 0, 0, 1, 0, 0, 1, 0, 0, 0],  # 14 Missed 3 -> ORB
    [0, 0, 0, 1, 0, 0, 0, 1, 0, 0],  # 15 Missed 3 -> DRB
    [1, 1, 0, 0, 0, 0, 0, 0, 0, 0],  # 16 2M
    [1, 1, 0, 0, 1, 1, 0, 0, 0, 1],  # 17 2M+1 make FT
    [1, 1, 0, 0, 0, 1, 1, 0, 0, 1],  # 18 2M+1 miss FT -> ORB
    [1, 1, 0, 0, 0, 1, 0, 1, 0, 1],  # 19 2M+1 miss FT -> DRB
    [0, 0, 0, 0, 2, 2, 0, 0, 0, 1],  # 20 2FT 2/2
    [0, 0, 0, 0, 1, 2, 0, 0, 0, 1],  # 21 2FT 1/2 make last
    [0, 0, 0, 0, 1, 2, 1, 0, 0, 1],  # 22 2FT 1/2 miss last -> ORB
    [0, 0, 0, 0, 1, 2, 0, 1, 0, 1],  # 23 2FT 1/2 miss last -> DRB
    [0, 0, 0, 0, 0, 2, 1, 0, 0, 1],  # 24 2FT 0/2 -> ORB
    [0, 0, 0, 0, 0, 2, 0, 1, 0, 1],  # 25 2FT 0/2 -> DRB
    [0, 1, 0, 0, 0, 0, 1, 0, 0, 0],  # 26 Missed 2 -> ORB
    [0, 1, 0, 0, 0, 0, 0, 1, 0, 0],  # 27 Missed 2 -> DRB
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 1],  # 28 Non-shooting Personal Foul
], dtype=np.int64)

_IS_ORB_CONT = np.zeros(29, dtype=bool)
_IS_ORB_CONT[[3, 7, 10, 12, 14, 18, 22, 24, 26]] = True


def calculate_league_averages(df):
    return {
        'Possessions': df['Possessions'].mean(),
        'Opp Possessions': df['Opp Possessions'].mean(),
        'ORtg': df['ORtg'].mean(),
        'DRtg': df['Opp ORtg'].mean(),
        'TS%': df['TS%'].mean(),
        'Opp TS%': df['Opp TS%'].mean(),
        'Pace': df['Pace'].mean(),
        'FT%': df['FT%'].mean(),
        'eFG%': df['eFG%'].mean(),
        'Opp eFG%': df['Opp eFG%'].mean(),
        'STL%': df['STL%'].mean(),
        'Opp STL%': df['Opp STL%'].mean(),
        'BLK%': df['BLK%'].mean(),
        'Adj. Net FF': df['Adj. Net FF'].mean(),
        'Adj. Tempo': df['Adj. Tempo'].mean() if 'Adj. Tempo' in df.columns else 0,
        'Adj. ORtg': df['Adj. ORtg'].mean() if 'Adj. ORtg' in df.columns else 0,
        'Adj. DRtg': df['Adj. DRtg'].mean() if 'Adj. DRtg' in df.columns else 0,
        'PF': df['PF'].mean(),
        '2PA': df['2PA'].mean(),
        '3PA': df['3PA'].mean(),
        '2P%': df['2P%'].mean(),
        '3P%': df['3P%'].mean(),
        'TOV%': df['TOV%'].mean(),
        'ORB%': df['ORB%'].mean(),
        'FTr': df['FTr'].mean(),
        'Live ORtg': df['Live ORtg'].mean() if 'Live ORtg' in df.columns else 0,
        'Live DRtg': df['Live DRtg'].mean() if 'Live DRtg' in df.columns else 0,
        'Live Tempo': df['Live Tempo'].mean() if 'Live Tempo' in df.columns else 0,
        'Consensus ORtg': df['Consensus ORtg'].mean() if 'Consensus ORtg' in df.columns else 0,
        'Consensus DRtg': df['Consensus DRtg'].mean() if 'Consensus DRtg' in df.columns else 0,
        'Consensus Tempo': df['Consensus Tempo'].mean() if 'Consensus Tempo' in df.columns else 0,
        'HCA': float(df['HCA'].mean()) if 'HCA' in df.columns else 3.2
    }


def calculate_model_strengths(
    team_stats, opponent_stats, league_averages, rating_mode="live", hca_pts=0.0, is_home=False
):
    """
    Unified relative-strength calculator for all 6 models using a pure SOS + injury ratio
    and regressed KenPom Home Court Advantage (hca_pts = 0.0 on neutral sites).
    """
    raw_o = _safe_pos(team_stats, 'ORtg', 105.0, 60.0)
    raw_d = _safe_pos(opponent_stats, 'Opp ORtg', 105.0, 60.0)
    la_raw_o = _safe_pos(league_averages, 'ORtg', 105.0, 60.0)
    la_raw_d = _safe_pos(league_averages, 'DRtg', 105.0, 60.0)
    pace = _safe_pos(team_stats, 'Pace', 68.0, 45.0)
    la_pace = _safe_pos(league_averages, 'Pace', 68.0, 45.0)

    if rating_mode == "base":
        srs_t = _safe_num(team_stats, 'SRS', 0.0)
        srs_o = _safe_num(opponent_stats, 'SRS', 0.0)
        sos_mult = _clamp(1.0 + 0.004 * (srs_t - srs_o), 0.75, 1.35, 1.0)
        if hca_pts > 0.0:
            hca_mult = (1.0 + hca_pts / 96.0) if is_home else (1.0 - hca_pts / 96.0)
            sos_mult = _clamp(sos_mult * hca_mult, 0.65, 1.45, 1.0)
        return {
            'SOS Mult': sos_mult,
            'Pace Adjustment': (pace / la_pace) * max(0.5, 1.0 + 0.001 * (srs_t - srs_o)),
            'Size Advantage': 1.0,
        }

    prefix_map = {
        "live": ("Live ORtg", "Live DRtg", "Live Tempo"),
        "consensus": ("Consensus ORtg", "Consensus DRtg", "Consensus Tempo"),
        "adj_eff": ("Adj. ORtg", "Adj. DRtg", "Adj. Tempo"),
    }
    o_key, d_key, t_key = prefix_map[rating_mode]

    mod_o = _safe_pos(team_stats, o_key, raw_o, 60.0)
    mod_d = _safe_pos(opponent_stats, d_key, raw_d, 60.0)
    la_mod_o = _safe_pos(league_averages, o_key, la_raw_o, 60.0)
    la_mod_d = _safe_pos(league_averages, d_key, la_raw_d, 60.0)
    t_tempo = _safe_pos(team_stats, t_key, 68.0, 45.0)
    o_tempo = _safe_pos(opponent_stats, t_key, 68.0, 45.0)
    ht_t = _safe_num(team_stats, 'Eff. Ht', 0.0)
    ht_o = _safe_num(opponent_stats, 'Eff. Ht', 0.0)

    off_sos = (mod_o / la_mod_o) / (raw_o / la_raw_o)
    def_sos = (mod_d / la_mod_d) / (raw_d / la_raw_d)
    sos_mult = _clamp(off_sos * def_sos, 0.70, 1.40, 1.0)

    if hca_pts > 0.0:
        hca_mult = (1.0 + hca_pts / 96.0) if is_home else (1.0 - hca_pts / 96.0)
        sos_mult = _clamp(sos_mult * hca_mult, 0.65, 1.45, 1.0)

    return {
        'SOS Mult': sos_mult,
        'Pace Adjustment': (pace / la_pace) * max(0.5, 1.0 - 0.001 * (t_tempo - o_tempo)),
        'Size Advantage': max(0.5, 1.0 + 0.05 * (ht_t - ht_o)),
    }


def calculate_relative_strengths(team_stats, opponent_stats, league_averages):
    """Backwards-compatible alias for Live relative strengths."""
    return calculate_model_strengths(team_stats, opponent_stats, league_averages, rating_mode="live")


def precompute_flat_probs(
    team_stats, opponent_stats, league_averages, rs, prob_mode="moreyz", use_size_orb=False
):
    """
    Precompute the 29-outcome possession probability distribution once per matchup.
    Keeps your original relative_strengths multipliers while fixing the 2PA/3PA baseline,
    non-shooting PF double-count, and shooting-foul ordering that caused score inflation.
    """
    poss = _safe_pos(team_stats, 'Possessions', 70.0, 1.0)
    opp_poss = _safe_pos(opponent_stats, 'Opp Possessions', 70.0, 1.0)
    la_poss = _safe_pos(league_averages, 'Possessions', 70.0, 1.0)
    l_2pa = _safe_pos(league_averages, '2PA', 35.5, 5.0) / la_poss
    l_3pa = _safe_pos(league_averages, '3PA', 23.0, 5.0) / la_poss
    l_pf = _safe_pos(league_averages, 'PF', 17.5, 5.0) / la_poss

    sos_mult = _clamp(rs.get('SOS Mult', 1.0), 0.65, 1.45, 1.0)
    shoot_adj = sos_mult ** 0.75
    tov_adj = sos_mult ** -0.35
    orb_adj = sos_mult ** 0.20

    if prob_mode in ("moreyz", "log5"):
        fn = moreyz if prob_mode == "moreyz" else _log5_rate
        two_p = fn(team_stats['2PA'] / poss, opponent_stats['Opp 2PA'] / opp_poss, l_2pa)
        three_p = fn(team_stats['3PA'] / poss, opponent_stats['Opp 3PA'] / opp_poss, l_3pa)
        fg_s = fn(team_stats['2P%'], opponent_stats['Opp 2P%'], league_averages['2P%']) * shoot_adj
        th_s = fn(team_stats['3P%'], opponent_stats['Opp 3P%'], league_averages['3P%']) * shoot_adj
        tov_p = fn(team_stats['TOV%'], opponent_stats['Opp TOV%'], league_averages['TOV%']) * tov_adj
        orb_p = fn(team_stats['ORB%'], opponent_stats['Opp ORB%'], league_averages['ORB%']) * orb_adj
        ft_p = fn(team_stats['FTr'], opponent_stats['Opp FTr'], league_averages['FTr'])
        fl_p = fn(team_stats['PF'] / poss, opponent_stats['Opp PF'] / opp_poss, l_pf) * 0.50
    else:
        two_p = ((team_stats['2PA'] / poss) + (opponent_stats['Opp 2PA'] / opp_poss)) / 2.0
        three_p = ((team_stats['3PA'] / poss) + (opponent_stats['Opp 3PA'] / opp_poss)) / 2.0
        fg_s = ((team_stats['2P%'] + opponent_stats['Opp 2P%']) / 2.0) * shoot_adj
        th_s = ((team_stats['3P%'] + opponent_stats['Opp 3P%']) / 2.0) * shoot_adj
        tov_p = ((team_stats['TOV%'] + opponent_stats['Opp TOV%']) / 2.0) * tov_adj
        orb_p = ((team_stats['ORB%'] + opponent_stats['Opp ORB%']) / 2.0) * orb_adj
        ft_p = (team_stats['FTr'] + opponent_stats['Opp FTr']) / 2.0
        fl_p = ((team_stats['PF'] + opponent_stats['Opp PF']) / (4.0 * poss)) * 0.50

    if use_size_orb:
        orb_p *= _clamp(rs.get('Size Advantage', 1.0), 0.5, 2.0, 1.0)

    tov_p = _clamp(tov_p, 0.0, 10.0, 0.15)
    three_p = _clamp(three_p, 0.0, 10.0, 0.30)
    two_p = _clamp(two_p, 0.0, 10.0, 0.45)
    fl_p = _clamp(fl_p, 0.0, 10.0, 0.10)
    tot = tov_p + three_p + two_p + fl_p
    if tot <= 0.0:
        tov_p, three_p, two_p, fl_p = 0.15, 0.30, 0.45, 0.10
    else:
        tov_p /= tot
        three_p /= tot
        two_p /= tot
        fl_p /= tot

    fg_s = _clamp(fg_s, 0.0, 1.0, 0.50)
    th_s = _clamp(th_s, 0.0, 1.0, 0.33)
    orb_p = _clamp(orb_p, 0.0, 1.0, 0.30)
    ft_p = _clamp(ft_p, 0.0, 1.0, 0.33)

    p = _clamp(team_stats.get('FT%'), 0.0, 1.0, 0.72)
    q = 1.0 - p
    ft_orb = _clamp((team_stats['ORB%'] + opponent_stats['Opp ORB%']) / 5.0, 0.0, 1.0, 0.12)
    ft_drb = 1.0 - ft_orb

    # Shooting fouls branch BEFORE make/miss so realized 2P% & 3P% stay true to team stats
    # and FTr produces realistic ~19-20 FTA/game instead of ~28-32
    foul_on_2 = _clamp(ft_p * 0.40, 0.0, 0.45)
    foul_on_3 = _clamp(ft_p / 25.0, 0.0, 0.12)

    p_3ft = three_p * foul_on_3
    p_3fga = three_p * (1.0 - foul_on_3)
    p_3m1 = p_3fga * th_s * _clamp(ft_p / 20.0)
    p_3m = p_3fga * th_s * (1.0 - _clamp(ft_p / 20.0))
    p_3ob = p_3fga * (1.0 - th_s) * orb_p
    p_3db = p_3fga * (1.0 - th_s) * (1.0 - orb_p)

    p_2ft = two_p * foul_on_2
    p_2fga = two_p * (1.0 - foul_on_2)
    p_2m1 = p_2fga * fg_s * _clamp(ft_p / 5.0)
    p_2m = p_2fga * fg_s * (1.0 - _clamp(ft_p / 5.0))
    p_2ob = p_2fga * (1.0 - fg_s) * orb_p
    p_2db = p_2fga * (1.0 - fg_s) * (1.0 - orb_p)

    flat = np.array([
        tov_p,
        p_3m, p_3m1 * p, p_3m1 * q * ft_orb, p_3m1 * q * ft_drb,
        p_3ft * (p ** 3),
        p_3ft * (2.0 * p * p * q),
        p_3ft * (p * p * q * ft_orb),
        p_3ft * (p * p * q * ft_drb),
        p_3ft * (p * q * q),
        p_3ft * (2.0 * p * q * q * ft_orb),
        p_3ft * (2.0 * p * q * q * ft_drb),
        p_3ft * ((q ** 3) * ft_orb),
        p_3ft * ((q ** 3) * ft_drb),
        p_3ob, p_3db,
        p_2m, p_2m1 * p, p_2m1 * q * ft_orb, p_2m1 * q * ft_drb,
        p_2ft * (p * p),
        p_2ft * (q * p),
        p_2ft * (p * q * ft_orb),
        p_2ft * (p * q * ft_drb),
        p_2ft * (q * q * ft_orb),
        p_2ft * (q * q * ft_drb),
        p_2ob, p_2db,
        fl_p,
    ], dtype=np.float64)

    flat = np.maximum(np.nan_to_num(flat, nan=0.0, posinf=0.0, neginf=0.0), 0.0)
    s = flat.sum()
    if s <= 0.0:
        flat[0] = 1.0
    else:
        flat /= s
    return flat, p, ft_orb


def _sim_side_batch_np(
    rng, flat_probs, ft_pct, ft_orb, n_games, n_poss,
    track_stats=False, is_overtime=False, initial_fouls=None
):
    if n_games <= 0 or n_poss <= 0:
        empty_f = np.zeros(n_games, dtype=np.int16) if initial_fouls is None else initial_fouls.copy()
        return np.zeros(n_games, dtype=np.int32), ([0] * 10 if track_stats else None), empty_f

    cdf32 = np.cumsum(flat_probs).astype(np.float32)
    cdf32[-1] = np.float32(1.0)
    ft32 = np.float32(ft_pct)
    ftorb32 = np.float32(ft_orb)

    u_init = rng.random((n_poss, n_games), dtype=np.float32)
    out_init = np.minimum(np.searchsorted(cdf32, u_init, side='right'), 28)
    pts = _PTS_LUT[out_init].sum(axis=0, dtype=np.int32)

    if track_stats:
        counts = np.bincount(out_init.ravel(), minlength=29).astype(np.int64)
        extra_ftm = extra_fta = extra_orb = extra_drb = 0

    half_mark = -1 if is_overtime else (n_poss // 2)
    opp_fouls = (
        np.zeros(n_games, dtype=np.int16)
        if initial_fouls is None
        else initial_fouls.astype(np.int16, copy=True)
    )

    def _resolve_pf(pfi, cont_parts):
        nonlocal extra_ftm, extra_fta, extra_orb, extra_drb
        f = opp_fouls[pfi]

        # <7 team fouls: non-bonus, offense retains possession
        low = pfi[f < 7]
        if low.size:
            cont_parts.append(low)

        # 7-9 team fouls: real 1-and-1 bonus (symmetric for both teams)
        b1 = pfi[(f >= 7) & (f < 10)]
        if b1.size:
            m1 = rng.random(b1.size, dtype=np.float32) < ft32
            n_m1 = int(m1.sum())
            if track_stats:
                extra_fta += b1.size
                extra_ftm += n_m1
            if n_m1:
                b1_m1 = b1[m1]
                pts[b1_m1] += 1
                m2 = rng.random(n_m1, dtype=np.float32) < ft32
                n_m2 = int(m2.sum())
                if track_stats:
                    extra_fta += n_m1
                    extra_ftm += n_m2
                if n_m2:
                    pts[b1_m1[m2]] += 1
                miss2 = b1_m1[~m2]
            else:
                miss2 = np.empty(0, dtype=np.int32)
            miss1 = b1[~m1]
            missed_last = (
                np.concatenate((miss1, miss2))
                if (miss1.size and miss2.size)
                else (miss1 if miss1.size else miss2)
            )
            if missed_last.size:
                got_orb = rng.random(missed_last.size, dtype=np.float32) < ftorb32
                n_ob = int(got_orb.sum())
                if track_stats:
                    extra_orb += n_ob
                    extra_drb += (missed_last.size - n_ob)
                if n_ob:
                    cont_parts.append(missed_last[got_orb])

        # 10+ team fouls: real 2-shot double bonus (symmetric for both teams)
        b2 = pfi[f >= 10]
        if b2.size:
            m1 = rng.random(b2.size, dtype=np.float32) < ft32
            m2 = rng.random(b2.size, dtype=np.float32) < ft32
            pts[b2] += m1.astype(np.int32) + m2.astype(np.int32)
            if track_stats:
                extra_fta += 2 * b2.size
                extra_ftm += int(m1.sum()) + int(m2.sum())
            miss2 = b2[~m2]
            if miss2.size:
                got_orb = rng.random(miss2.size, dtype=np.float32) < ftorb32
                n_ob = int(got_orb.sum())
                if track_stats:
                    extra_orb += n_ob
                    extra_drb += (miss2.size - n_ob)
                if n_ob:
                    cont_parts.append(miss2[got_orb])

    for p_idx in range(n_poss):
        if p_idx == half_mark:
            opp_fouls.fill(0)
        o = out_init[p_idx]
        opp_fouls += _FL_LUT[o]

        cont_parts = []
        orb_idx = np.flatnonzero(_IS_ORB_CONT[o])
        if orb_idx.size:
            cont_parts.append(orb_idx)
        pf_idx = np.flatnonzero(o == 28)
        if pf_idx.size:
            _resolve_pf(pf_idx, cont_parts)

        active = (
            np.concatenate(cont_parts)
            if len(cont_parts) > 1
            else (cont_parts[0] if cont_parts else None)
        )
        while active is not None and active.size > 0:
            u = rng.random(active.size, dtype=np.float32)
            o2 = np.minimum(np.searchsorted(cdf32, u, side='right'), 28)
            pts[active] += _PTS_LUT[o2]
            opp_fouls[active] += _FL_LUT[o2]
            if track_stats:
                counts += np.bincount(o2, minlength=29)

            cont_parts = []
            orb_m = _IS_ORB_CONT[o2]
            if orb_m.any():
                cont_parts.append(active[orb_m])
            pf_m = (o2 == 28)
            if pf_m.any():
                _resolve_pf(active[pf_m], cont_parts)
            active = (
                np.concatenate(cont_parts)
                if len(cont_parts) > 1
                else (cont_parts[0] if cont_parts else None)
            )

    if track_stats:
        totals = (counts @ _STAT_LUT).tolist()
        totals[4] += extra_ftm
        totals[5] += extra_fta
        totals[6] += extra_orb
        totals[7] += extra_drb
        return pts, totals, opp_fouls
    return pts, None, opp_fouls


def simulate_matchup_vectorized(
    team1_data, team2_data, league_averages, num_possessions, team_strengths,
    n_sims=250_000, track_stats=False, chunk_size=50_000, prob_mode="moreyz", use_size_orb=False
):
    """Run n_sims games (with NCAA OT foul carry-over & exact box stats) in vectorized NumPy."""
    f1, ft1, fto1 = precompute_flat_probs(
        team1_data['team'], team2_data['opponent'], league_averages, team_strengths[0],
        prob_mode=prob_mode, use_size_orb=use_size_orb
    )
    f2, ft2, fto2 = precompute_flat_probs(
        team2_data['team'], team1_data['opponent'], league_averages, team_strengths[1],
        prob_mode=prob_mode, use_size_orb=use_size_orb
    )

    rng = np.random.default_rng()
    ot_poss = max(1, int(round(num_possessions / 8.0)))

    away_wins = home_wins = ot_games = double_ot_games = 0
    pts1_sum = pts2_sum = 0
    poss_sum = 0
    t1_tot = [0] * 10
    t2_tot = [0] * 10

    def _accum_stats(off1, off2):
        for k in (0, 1, 2, 3, 4, 5, 6, 8):
            t1_tot[k] += off1[k]
            t2_tot[k] += off2[k]
        t1_tot[7] += off2[7]
        t1_tot[9] += off2[9]
        t2_tot[7] += off1[7]
        t2_tot[9] += off1[9]

    done = 0
    while done < n_sims:
        c = min(chunk_size, n_sims - done)
        p1, s1, f_opp1 = _sim_side_batch_np(rng, f1, ft1, fto1, c, num_possessions, track_stats=track_stats)
        p2, s2, f_opp2 = _sim_side_batch_np(rng, f2, ft2, fto2, c, num_possessions, track_stats=track_stats)
        poss_sum += c * num_possessions
        if track_stats:
            _accum_stats(s1, s2)

        # NCAA rules: 2nd-half team fouls carry into overtime with no mid-OT reset
        tied = (p1 == p2)
        ot_round = 0
        while tied.any() and ot_round < 10:
            ot_round += 1
            n_ot = int(tied.sum())
            if ot_round == 1:
                ot_games += n_ot
            elif ot_round == 2:
                double_ot_games += n_ot
            ot1, os1, f_ot1 = _sim_side_batch_np(
                rng, f1, ft1, fto1, n_ot, ot_poss,
                track_stats=track_stats, is_overtime=True, initial_fouls=f_opp1[tied],
            )
            ot2, os2, f_ot2 = _sim_side_batch_np(
                rng, f2, ft2, fto2, n_ot, ot_poss,
                track_stats=track_stats, is_overtime=True, initial_fouls=f_opp2[tied],
            )
            poss_sum += n_ot * ot_poss
            if track_stats:
                _accum_stats(os1, os2)
            p1[tied] += ot1
            p2[tied] += ot2
            f_opp1[tied] = f_ot1
            f_opp2[tied] = f_ot2
            tied = (p1 == p2)

        if tied.any():
            coin = rng.random(int(tied.sum())) < 0.5
            p1[tied] += coin.astype(np.int32)
            p2[tied] += (~coin).astype(np.int32)

        away_wins += int((p1 > p2).sum())
        home_wins += int((p2 > p1).sum())
        pts1_sum += int(p1.sum())
        pts2_sum += int(p2.sum())
        done += c

    wp1 = round(away_wins / n_sims, 4)
    wp2 = round(1.0 - wp1, 4)
    return {
        "wp1": wp1,
        "wp2": wp2,
        "ps1": round(pts1_sum / n_sims, 1),
        "ps2": round(pts2_sum / n_sims, 1),
        "pts1_sum": pts1_sum,
        "pts2_sum": pts2_sum,
        "avg_poss": poss_sum / n_sims,
        "t1_totals": t1_tot if track_stats else None,
        "t2_totals": t2_tot if track_stats else None,
        "ot_pct": round(ot_games / n_sims * 100, 2),
        "double_ot_pct": round(double_ot_games / n_sims * 100, 2),
    }


def simulate_game_with_rebounds_and_adjustments(
    team1_data, team2_data, league_averages, num_possessions, team_strengths
):
    """Single-game wrapper kept for backwards compatibility."""
    res = simulate_matchup_vectorized(
        team1_data, team2_data, league_averages, num_possessions, team_strengths,
        n_sims=1, track_stats=True, chunk_size=1, prob_mode="moreyz", use_size_orb=False
    )
    return {
        'Team 1': {
            'Name': team1_data['team']['Kenpom Name'],
            'Score': int(res['pts1_sum']),
            'Stats': tuple(res['t1_totals']),
        },
        'Team 2': {
            'Name': team2_data['team']['Kenpom Name'],
            'Score': int(res['pts2_sum']),
            'Stats': tuple(res['t2_totals']),
        },
    }


def assign_full_team_stats(df, team_name):
    raw = str(team_name).strip()
    low = raw.lower()
    if raw in df['School'].values:
        team_data = df[df['School'] == raw].iloc[0]
    elif low in df['Warren Name'].values:
        team_data = df[df['Warren Name'] == low].iloc[0]
    elif raw in df['Warren Name'].values:
        team_data = df[df['Warren Name'] == raw].iloc[0]
    else:
        raise ValueError(f"Team '{team_name}' not found in the dataset.")

    team_stats = {
        'Kenpom Name': team_data['Kenpom Name'],
        'CBBRef Name': team_data['CBBRef Name'],
        'Warren Name': team_data['Warren Name'],
        'School': team_data['School'],
        'Possessions': team_data['Possessions'],
        'Pace': team_data['Pace'],
        'FG': team_data['FG'],
        'FGA': team_data['FGA'],
        'FG%': team_data['FG%'],
        '2P': team_data['2P'],
        '2PA': team_data['2PA'],
        '2P%': team_data['2P%'],
        '3P': team_data['3P'],
        '3PA': team_data['3PA'],
        '3P%': team_data['3P%'],
        'FT%': team_data['FT%'],
        'ORB': team_data['ORB'],
        'TRB': team_data['TRB'],
        'AST': team_data['AST'],
        'STL': team_data['STL'],
        'BLK': team_data['BLK'],
        'TOV': team_data['TOV'],
        'PF': team_data['Opp PF'],
        'ORtg': team_data['ORtg'],
        'FTr': team_data['FTr'],
        '3PAr': team_data['3PAr'],
        'TS%': team_data['TS%'],
        'TRB%': team_data['TRB%'],
        '2C%': team_data['2C%'],
        'AST%': team_data['AST%'],
        'STL%': team_data['STL%'],
        'BLK%': team_data['BLK%'],
        'eFG%': team_data['eFG%'],
        'TOV%': team_data['TOV%'],
        'ORB%': team_data['ORB%'],
        'FT/FGA': team_data['FT/FGA'],
        'Live ORtg': team_data['Live ORtg'],
        'Live DRtg': team_data['Live DRtg'],
        'Live Net Rtg': team_data['Live Net Rtg'],
        'Live Tempo': team_data['Live Tempo'],
        'Consensus ORtg': team_data['Consensus ORtg'],
        'Consensus DRtg': team_data['Consensus DRtg'],
        'Consensus Net Rtg': team_data['Consensus Net Rtg'],
        'Consensus Tempo': team_data['Consensus Tempo'],
        'Adj. Net FF': team_data['Adj. Net FF'],
        'SRS': team_data['SRS'],
        'Eff. Ht': team_data['Eff. Ht'],
        'Adj. ORtg': team_data['Adj. ORtg'],
        'Adj. DRtg': team_data['Adj. DRtg'],
        'Adj. Net Rtg': team_data['Adj. Net Rtg'],
        'Adj. Tempo': team_data['Adj. Tempo'],
        'HCA': team_data.get('HCA', 3.2)
    }
    opponent_stats = {
        'Opp PF': team_data['PF'],
        'Opp FG': team_data['Opp FG'],
        'Opp FGA': team_data['Opp FGA'],
        'Opp FG%': team_data['Opp FG%'],
        'Opp 2P': team_data['Opp 2P'],
        'Opp 2PA': team_data['Opp 2PA'],
        'Opp 2P%': team_data['Opp 2P%'],
        'Opp 3P': team_data['Opp 3P'],
        'Opp 3PA': team_data['Opp 3PA'],
        'Opp 3P%': team_data['Opp 3P%'],
        'Opp ORB': team_data['Opp ORB'],
        'Opp TRB': team_data['Opp TRB'],
        'Opp AST': team_data['Opp AST'],
        'Opp STL': team_data['Opp STL'],
        'Opp BLK': team_data['Opp BLK'],
        'Opp TOV': team_data['Opp TOV'],
        'Opp ORtg': team_data['Opp ORtg'],
        'Opp FTr': team_data['Opp FTr'],
        'Opp 3PAr': team_data['Opp 3PAr'],
        'Opp TS%': team_data['Opp TS%'],
        'Opp TRB%': team_data['Opp TRB%'],
        'Opp 2C%': team_data['Opp 2C%'],
        'Opp AST%': team_data['Opp AST%'],
        'Opp STL%': team_data['Opp STL%'],
        'Opp BLK%': team_data['Opp BLK%'],
        'Opp eFG%': team_data['Opp eFG%'],
        'Opp TOV%': team_data['Opp TOV%'],
        'Opp ORB%': team_data['Opp ORB%'],
        'Opp FT/FGA': team_data['Opp FT/FGA'],
        'Opp Possessions': team_data['Opp Possessions'],
        'Adj. Net FF': team_data['Adj. Net FF'],
        'Live ORtg': team_data['Live ORtg'],
        'Live DRtg': team_data['Live DRtg'],
        'Live Net Rtg': team_data['Live Net Rtg'],
        'Live Tempo': team_data['Live Tempo'],
        'Consensus ORtg': team_data['Consensus ORtg'],
        'Consensus DRtg': team_data['Consensus DRtg'],
        'Consensus Net Rtg': team_data['Consensus Net Rtg'],
        'Consensus Tempo': team_data['Consensus Tempo'],
        'Pace': team_data['Pace'],
        'Eff. Ht': team_data['Eff. Ht'],
        'SRS': team_data['SRS'],
        'Adj. ORtg': team_data['Adj. ORtg'],
        'Adj. DRtg': team_data['Adj. DRtg'],
        'Adj. Net Rtg': team_data['Adj. Net Rtg'],
        'Adj. Tempo': team_data['Adj. Tempo'],
    }
    return {'team': team_stats, 'opponent': opponent_stats}


file_path = os.path.join("data", "stats_master.json")


def load_dataset(file_path=None):
    if file_path is None:
        file_path = os.path.join("data", "stats_master.json")
    if not os.path.exists(file_path):
        raise FileNotFoundError(f"File not found. Ensure the file exists at: {file_path}")

    if str(file_path).lower().endswith(".json"):
        with open(file_path, "r", encoding="utf-8") as f:
            payload = json.load(f)
        df = pd.DataFrame(payload.get("teams", payload))
    else:
        df = pd.read_excel(file_path, sheet_name='Worksheet', header=1)

    relevant_columns = [
        'Kenpom Name', 'CBBRef Name', 'Warren Name', 'School', 'Possessions',
        'Pace', 'FG', 'FGA', 'FG%', '2P', '2PA', '2P%', '3P', '3PA', '3P%',
        'FT%', 'ORB', 'TRB', 'AST', 'STL', 'BLK', 'TOV', 'PF', 'ORtg', '2C%',
        'FTr', '3PAr', 'TS%', 'TRB%', 'AST%', 'STL%', 'BLK%', 'eFG%', 'TOV%',
        'ORB%', 'FT/FGA', 'Opp FG', 'Opp FGA', 'Opp FG%', 'Opp 2P', 'Opp 2PA',
        'Opp 2P%', 'Opp 3P', 'Opp 3PA', 'Opp 3P%', 'Opp ORB', 'Opp TRB', 'Opp 2C%', 'Opp AST',
        'Opp STL', 'Opp BLK', 'Opp TOV', 'Opp PF', 'Opp ORtg', 'Opp FTr', 'Opp 3PAr',
        'Opp TS%', 'Opp TRB%', 'Opp AST%', 'Opp STL%', 'Opp BLK%', 'Opp eFG%',
        'Opp TOV%', 'Opp ORB%', 'Opp FT/FGA', 'Opp Possessions', 'Adj. Net FF',
        'Adj. ORtg', 'Adj. DRtg', 'Adj. Net Rtg', 'Adj. Tempo', 'Net Score', 'SRS', 'Eff. Ht',
        'Live ORtg', 'Live DRtg', 'Live Net Rtg', 'Live Tempo',
        'Consensus ORtg', 'Consensus DRtg', 'Consensus Net Rtg', 'Consensus Tempo',
    ]

    missing_columns = [col for col in relevant_columns if col not in df.columns]
    if missing_columns:
        raise KeyError(f"The following columns are missing from the dataset: {missing_columns}")

    df_relevant = df[relevant_columns].copy()

    hca_csv = os.path.join("data", "raw", "kenpom_hca.csv")
    if "HCA" in df.columns:
        df_relevant["HCA"] = pd.to_numeric(df["HCA"], errors="coerce")
    elif os.path.isfile(hca_csv):
        hca_df = pd.read_csv(hca_csv)
        hca_map = dict(zip(hca_df["Team"].astype(str).str.strip().str.lower(), pd.to_numeric(hca_df["HCA"], errors="coerce")))
        df_relevant["HCA"] = df_relevant["Kenpom Name"].astype(str).str.strip().str.lower().map(hca_map)
    else:
        df_relevant["HCA"] = 3.2
    d1_hca_mean = float(df_relevant["HCA"].dropna().mean()) if df_relevant["HCA"].notna().any() else 3.2
    df_relevant["HCA"] = df_relevant["HCA"].fillna(d1_hca_mean)

    league_averages = calculate_league_averages(df_relevant)
    return df_relevant, league_averages


if __name__ == "__main__":
    away_name = input("Enter Away team name: ").strip().title()
    home_name = input("Enter Home team name: ").strip().title()

    df_stats, league_averages = load_dataset(file_path)
    df_stats['School'] = df_stats['School'].str.strip().str.title()

    team1_data = assign_full_team_stats(df_stats, away_name)
    team2_data = assign_full_team_stats(df_stats, home_name)

    team1_strengths = calculate_model_strengths(team1_data['team'], team2_data['opponent'], league_averages, "live")
    team2_strengths = calculate_model_strengths(team2_data['team'], team1_data['opponent'], league_averages, "live")
    num_possessions = int(round((team1_data['team']['Live Tempo'] + team2_data['team']['Live Tempo']) / 2))

    n_sims = 250_000
    res = simulate_matchup_vectorized(
        team1_data, team2_data, league_averages, num_possessions,
        [team1_strengths, team2_strengths], n_sims=n_sims, track_stats=True
    )

    t1_name = team1_data['team']['Kenpom Name']
    t2_name = team2_data['team']['Kenpom Name']
    print(
        f"\nFinal Score ({n_sims:,} sims): {t1_name} {res['ps1']:.1f} - {t2_name} {res['ps2']:.1f}\n"
        f"Win Probability: {t1_name} {res['wp1']*100:.2f}% - {t2_name} {res['wp2']*100:.2f}%\n"
        f"OT: {res['ot_pct']:.2f}% | 2OT: {res['double_ot_pct']:.2f}%"
    )