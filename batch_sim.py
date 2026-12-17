import json
import os
import subprocess
import sys
from datetime import datetime
from zoneinfo import ZoneInfo

import pandas as pd

from cbb_sim_live_moreyz import (
    assign_full_team_stats,
    calculate_model_strengths,
    load_dataset,
    simulate_matchup_vectorized,
)
from game_extractor import extract_games
from stream_resolver import resolve_slate_streams

N_SIMS = 250_000  # 250k = ±0.06 pts / ±0.20% (95% CI); 1_000_000 = ±0.03 pts / ±0.10% (95% CI)

file_path = os.path.join("data", "stats_master.json")
dataset, league_averages = load_dataset(file_path)
dataset['Warren Name'] = dataset['Warren Name'].str.strip().str.lower()

url_date = sys.argv[1] if len(sys.argv) > 1 else datetime.now(ZoneInfo("America/New_York")).strftime("%Y-%m-%d")
url = "https://www.warrennolan.com/basketball/2027/scores-live?type=All%20Games&date=" + url_date
schedule = extract_games(url)

os.makedirs(os.path.join("data", "sims"), exist_ok=True)
sim_json_path = os.path.join("data", "sims", f"{url_date}.json")

# Guard against wiping an existing daily slate if Warren Nolan returns empty HTML
if not schedule and os.path.isfile(sim_json_path):
    print(f"[WARN] extract_games returned 0 matchups for {url_date}; keeping existing {sim_json_path}.")
    sys.exit(0)

# Preserve already-graded games in full (pre-tip predictions, grades & proj_stats) on same-day re-runs
existing_graded = {}
if os.path.isfile(sim_json_path):
    try:
        with open(sim_json_path, "r", encoding="utf-8") as f:
            for g in json.load(f).get("games", []):
                if g.get("s1") is not None and g.get("s2") is not None:
                    existing_graded[(g["t1"].strip().lower(), g["t2"].strip().lower())] = g
    except Exception:
        pass


def summarize_mc_box_stats(tot1, tot2, pts1_sum, pts2_sum, n_sims, avg_poss):
    """Convert N-sim integer totals into averaged Basic + Advanced box-score dicts."""
    def _side(tot, opp_tot, pts_avg, opp_pts_avg):
        two_pm, two_pa, tpm, tpa, ftm, fta, orb, drb, tov, pf = [v / n_sims for v in tot]
        opp_drb = opp_tot[7] / n_sims
        fgm = two_pm + tpm
        fga = two_pa + tpa
        trb = orb + drb

        fg_pct = (fgm / fga * 100.0) if fga > 0 else 0.0
        two_pct = (two_pm / two_pa * 100.0) if two_pa > 0 else 0.0
        three_pct = (tpm / tpa * 100.0) if tpa > 0 else 0.0
        ft_pct = (ftm / fta * 100.0) if fta > 0 else 0.0
        efg_pct = ((fgm + 0.5 * tpm) / fga * 100.0) if fga > 0 else 0.0
        ts_den = 2.0 * (fga + 0.44 * fta)
        ts_pct = (pts_avg / ts_den * 100.0) if ts_den > 0 else 0.0
        tov_den = fga + 0.44 * fta + tov
        tov_pct = (tov / tov_den * 100.0) if tov_den > 0 else 0.0
        orb_den = orb + opp_drb
        orb_pct = (orb / orb_den * 100.0) if orb_den > 0 else 0.0
        ftr = (fta / fga * 100.0) if fga > 0 else 0.0
        three_par = (tpa / fga * 100.0) if fga > 0 else 0.0
        ortg = (pts_avg / avg_poss * 100.0) if avg_poss > 0 else 0.0
        drtg = (opp_pts_avg / avg_poss * 100.0) if avg_poss > 0 else 0.0

        return {
            "pts": round(pts_avg, 1),
            "fgm": round(fgm, 1), "fga": round(fga, 1), "fgPct": round(fg_pct, 1),
            "twoPm": round(two_pm, 1), "twoPa": round(two_pa, 1), "twoPct": round(two_pct, 1),
            "tpm": round(tpm, 1), "tpa": round(tpa, 1), "threePct": round(three_pct, 1),
            "ftm": round(ftm, 1), "fta": round(fta, 1), "ftPct": round(ft_pct, 1),
            "orb": round(orb, 1), "drb": round(drb, 1), "trb": round(trb, 1),
            "tov": round(tov, 1), "pf": round(pf, 1),
            "efgPct": round(efg_pct, 1), "tsPct": round(ts_pct, 1),
            "tovPct": round(tov_pct, 1), "orbPct": round(orb_pct, 1),
            "ftr": round(ftr, 1), "threePAr": round(three_par, 1),
            "ortg": round(ortg, 1), "drtg": round(drtg, 1), "pace": round(float(avg_poss), 1),
        }

    p1 = pts1_sum / n_sims
    p2 = pts2_sum / n_sims
    return [_side(tot1, tot2, p1, p2), _side(tot2, tot1, p2, p1)]


def safe_tempo(t1_dict, t2_dict, key, default=68.0):
    v1 = t1_dict.get(key)
    v2 = t2_dict.get(key)
    v1 = default if pd.isna(v1) or float(v1) <= 0 else float(v1)
    v2 = default if pd.isna(v2) or float(v2) <= 0 else float(v2)
    return int(round((v1 + v2) / 2.0))


def effective_hca(home_team_dict, is_neutral):
    if is_neutral:
        return 0.0
    d1_hca = float(league_averages.get('HCA', 3.2) or 3.2)
    raw_hca = home_team_dict.get('HCA', d1_hca)
    raw_hca = d1_hca if pd.isna(raw_hca) else float(raw_hca)
    return max(0.0, min(6.0, 0.30 * raw_hca + 0.70 * d1_hca))


def pair_strengths(t1, t2, rating_mode, hca_pts=0.0):
    return [
        calculate_model_strengths(t1['team'], t2['opponent'], league_averages, rating_mode, hca_pts=hca_pts, is_home=False),
        calculate_model_strengths(t2['team'], t1['opponent'], league_averages, rating_mode, hca_pts=hca_pts, is_home=True),
    ]

watch_urls = resolve_slate_streams(schedule, url_date, skip_keys=set(existing_graded.keys()))
slate_games = []
skipped = []

for game_num, game in enumerate(schedule, start=1):
    t1_raw, t2_raw = game[0], game[1]
    is_neutral = bool(game[2]) if len(game) > 2 else False
    key = (str(t1_raw).strip().lower(), str(t2_raw).strip().lower())
    if key in existing_graded:
        slate_games.append(existing_graded[key])
        print(f"[{game_num}/{len(schedule)}] {t1_raw} vs {t2_raw} | Preserved graded result")
        continue

    try:
        team1_data = assign_full_team_stats(dataset, t1_raw)
        team2_data = assign_full_team_stats(dataset, t2_raw)
        hca_pts = effective_hca(team2_data['team'], is_neutral)
        live_str = pair_strengths(team1_data, team2_data, "live", hca_pts)
        con_str = pair_strengths(team1_data, team2_data, "consensus", hca_pts)
        adj_str = pair_strengths(team1_data, team2_data, "adj_eff", hca_pts)
        base_str = pair_strengths(team1_data, team2_data, "base", hca_pts)
    except ValueError as exc:
        skipped.append((t1_raw, t2_raw, str(exc)))
        print(f"[{game_num}/{len(schedule)}] SKIP {t1_raw} vs {t2_raw} ({exc})")
        continue

    try:
        team1_data = assign_full_team_stats(dataset, t1_raw)
        team2_data = assign_full_team_stats(dataset, t2_raw)
    except ValueError as exc:
        skipped.append((t1_raw, t2_raw, str(exc)))
        print(f"[{game_num}/{len(schedule)}] SKIP {t1_raw} vs {t2_raw} ({exc})")
        continue

    hca_pts = effective_hca(team2_data['team'], is_neutral)
    live_str = pair_strengths(team1_data, team2_data, "live", hca_pts)
    con_str = pair_strengths(team1_data, team2_data, "consensus", hca_pts)
    adj_str = pair_strengths(team1_data, team2_data, "adj_eff", hca_pts)
    base_str = pair_strengths(team1_data, team2_data, "base", hca_pts)

    live_poss = safe_tempo(team1_data['team'], team2_data['team'], 'Live Tempo')
    con_poss = safe_tempo(team1_data['team'], team2_data['team'], 'Consensus Tempo')
    adj_poss = safe_tempo(team1_data['team'], team2_data['team'], 'Adj. Tempo')
    reg_poss = safe_tempo(team1_data['team'], team2_data['team'], 'Pace')

    res_adj_m = simulate_matchup_vectorized(
        team1_data, team2_data, league_averages, live_poss, live_str,
        n_sims=N_SIMS, track_stats=True, prob_mode="moreyz", use_size_orb=False,
    )
    res_con_m = simulate_matchup_vectorized(
        team1_data, team2_data, league_averages, con_poss, con_str,
        n_sims=N_SIMS, track_stats=False, prob_mode="moreyz", use_size_orb=True,
    )
    res_adj = simulate_matchup_vectorized(
        team1_data, team2_data, league_averages, live_poss, live_str,
        n_sims=N_SIMS, track_stats=False, prob_mode="log5", use_size_orb=False,
    )
    res_con = simulate_matchup_vectorized(
        team1_data, team2_data, league_averages, con_poss, con_str,
        n_sims=N_SIMS, track_stats=False, prob_mode="log5", use_size_orb=True,
    )
    res_old = simulate_matchup_vectorized(
        team1_data, team2_data, league_averages, adj_poss, adj_str,
        n_sims=N_SIMS, track_stats=False, prob_mode="adj_eff", use_size_orb=True,
    )
    res_reg = simulate_matchup_vectorized(
        team1_data, team2_data, league_averages, reg_poss, base_str,
        n_sims=N_SIMS, track_stats=False, prob_mode="base", use_size_orb=False,
    )

    proj_stats = summarize_mc_box_stats(
        res_adj_m["t1_totals"], res_adj_m["t2_totals"],
        res_adj_m["pts1_sum"], res_adj_m["pts2_sum"],
        N_SIMS, res_adj_m["avg_poss"],
    )

    slate_games.append({
        "t1": t1_raw,
        "t2": t2_raw,
        "s1": None,
        "s2": None,
        "watch_url": watch_urls.get(key, ""),
        "proj_stats": proj_stats,
        "models": {
            "Live Morey Z":      {"wp1": res_adj_m["wp1"], "wp2": res_adj_m["wp2"], "ps1": res_adj_m["ps1"], "ps2": res_adj_m["ps2"]},
            "Consensus Morey Z": {"wp1": res_con_m["wp1"], "wp2": res_con_m["wp2"], "ps1": res_con_m["ps1"], "ps2": res_con_m["ps2"]},
            "Live Log5":         {"wp1": res_adj["wp1"],   "wp2": res_adj["wp2"],   "ps1": res_adj["ps1"],   "ps2": res_adj["ps2"]},
            "Consensus Log5":    {"wp1": res_con["wp1"],   "wp2": res_con["wp2"],   "ps1": res_con["ps1"],   "ps2": res_con["ps2"]},
            "Adj. Eff.":         {"wp1": res_old["wp1"],   "wp2": res_old["wp2"],   "ps1": res_old["ps1"],   "ps2": res_old["ps2"]},
            "Base":              {"wp1": res_reg["wp1"],   "wp2": res_reg["wp2"],   "ps1": res_reg["ps1"],   "ps2": res_reg["ps2"]},
        },
    })

    t1_name = team1_data['team']['Kenpom Name']
    t2_name = team2_data['team']['Kenpom Name']
    print(
        f"[{game_num}/{len(schedule)}] {t1_name} vs {t2_name} | "
        f"Live Morey Z: {res_adj_m['ps1']:.1f}-{res_adj_m['ps2']:.1f} "
        f"({res_adj_m['wp1']*100:.2f}% - {res_adj_m['wp2']*100:.2f}%)"
    )

tmp_path = sim_json_path + ".tmp"
with open(tmp_path, "w", encoding="utf-8") as f:
    json.dump({"date": url_date, "games": slate_games}, f, indent=2, ensure_ascii=False)
os.replace(tmp_path, sim_json_path)
print(f"\nSaved {len(slate_games)} simulated matchups ({N_SIMS:,} sims x 6 models) to {sim_json_path}.")
if skipped:
    print(f"Skipped {len(skipped)} non-D1/unmapped matchups: {[f'{a} vs {b}' for a, b, _ in skipped]}")

if os.environ.get("SKIP_SITE_BUILD") != "1":
    build_script = os.path.join(os.path.dirname(os.path.abspath(__file__)), "build_pages_site.py")
    env = os.environ.copy()
    env.setdefault("SKIP_BRACKETOLOGY_SYNC", "1")
    subprocess.run([sys.executable, build_script], env=env, check=True)