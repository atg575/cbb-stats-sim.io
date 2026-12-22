import json
import pandas as pd
import requests
from bs4 import BeautifulSoup
import os
import re
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
import sys
import subprocess

# Allows non-interactive cloud runs while keeping local prompt support
if len(sys.argv) > 1:
    url_date = sys.argv[1]
elif os.environ.get("GITHUB_ACTIONS") == "true":
    url_date = (datetime.now(ZoneInfo("America/New_York")) - timedelta(hours=4)).strftime("%Y-%m-%d")
else:
    if input("PAST DATE GRADING MODE? (y/n): ").strip().lower() == 'y':
        url_date = input("Enter the date to grade (YYYY-MM-DD): ").strip()
    else:
        url_date = (datetime.now(ZoneInfo("America/New_York")) - timedelta(hours=4)).strftime("%Y-%m-%d")


def normalize_name(name):
    """Normalizes team names so minor punctuation/dash differences never skip a game."""
    if pd.isna(name):
        return ""
    s = str(name).lower().strip()
    s = s.replace('\xa0', ' ').replace('—', '-').replace('–', '-')
    s = re.sub(r"[^\w\s-]", "", s)
    return re.sub(r"\s+", " ", s).strip()


def get_accuracy(pred_away, pred_home, act_away, act_home, prob_away=None, prob_home=None):
    EPS = 1e-9
    pred_margin = pred_away - pred_home
    act_margin = act_away - act_home

    pred_total = pred_away + pred_home
    act_total = act_away + act_home

    if prob_away is not None and prob_home is not None and abs(prob_away - prob_home) > EPS:
        pred_winner = "Away" if prob_away > prob_home else "Home"
    else:
        pred_winner = "Away" if pred_away > pred_home + EPS else "Home" if pred_home > pred_away + EPS else "Tie"
    act_winner = "Away" if act_away > act_home else "Home" if act_home > act_away else "Tie"

    margin_diff = abs(pred_margin - act_margin)
    max_margin = max(abs(pred_margin), abs(act_margin))
    margin_pct = (margin_diff / max_margin) if max_margin > EPS else 0.0

    # Match exact rounded final score so 1-decimal projections can still earn SUPER ALL
    exact_score = (int(round(pred_away)) == int(act_away)) and (int(round(pred_home)) == int(act_home))
    margin_accurate = (margin_diff <= 5.0 + EPS) or (margin_pct <= 0.4 + EPS)
    total_accurate = abs(pred_total - act_total) <= 10.0 + EPS
    winner_accurate = (pred_winner == act_winner)

    if exact_score and winner_accurate: return "SUPER ALL"
    elif margin_accurate and total_accurate and winner_accurate: return "ALL"
    elif margin_accurate and winner_accurate: return "TEAM AND DIFF"
    elif winner_accurate: return "TEAM"
    elif total_accurate: return "TOTAL"
    else: return "WRONG"


def get_certainty(prob_away, prob_home):
    max_prob = max(prob_away, prob_home)
    if max_prob >= 0.90: return "90%+"
    elif max_prob >= 0.75: return "75%+"
    elif max_prob >= 0.60: return "60%+"
    elif max_prob >= 0.50: return "50%+"
    else: return "-"


def is_strictly_final(tokens):
    """
    Returns True ONLY if the game box tokens explicitly contain a 'FINAL' status
    and do NOT contain an active in-progress status or running game clock.
    """
    low_tokens = [t.lower().strip() for t in tokens if t.strip()]

    has_final_token = any(
        re.search(r"\bfinal\b", t) and len(t) <= 24
        for t in low_tokens
    )
    if not has_final_token:
        return False

    reject_keywords = {"halftime", "in progress", "delayed", "postponed", "canceled", "cancelled"}
    for i, t in enumerate(low_tokens):
        if t in reject_keywords:
            return False
        # Reject running game clocks like '14:22' (ignore tipoff times followed by am/pm)
        if re.match(r"^\d{1,2}:\d{2}(\.\d+)?$", t):
            nxt = low_tokens[i + 1] if i + 1 < len(low_tokens) else ""
            if not re.match(r"^(?:am|pm|et|est|edt|ct|cst|cdt)\b", nxt):
                return False

    return True


def extract_verified_total_from_numbers(nums):
    """
    Prefers period-summed totals ([1H, 2H, (OT...), Total]) to guard against OT-only cells,
    and falls back to the trailing score integer only when no period splits exist.
    """
    if len(nums) >= 3:
        for end_idx in range(len(nums), 2, -1):
            candidate_total = nums[end_idx - 1]
            if candidate_total < 10:
                continue
            for start_idx in range(0, end_idx - 2):
                periods = nums[start_idx:end_idx - 1]
                if len(periods) >= 2 and periods[0] >= 5 and periods[1] >= 5 and sum(periods) == candidate_total:
                    return candidate_total
        return None

    # Verified FINAL table without half-by-half columns (e.g. [Total] or [Rank, Total])
    if len(nums) in (1, 2) and nums[-1] >= 15:
        return nums[-1]

    return None


def scrape_completed_matchups(soup):
    """
    Extracts every verified FINAL game box from Warren Nolan's scores-live page.
    """
    completed_games = []

    for table in soup.find_all("table"):
        if table.find("table"):
            continue

        # Walk up to the outermost ancestor that still wraps ONLY this single game's table
        game_container = table
        cur = table.parent
        while cur and cur.name not in ("body", "html", "[document]"):
            if len(cur.find_all("table")) == 1:
                game_container = cur
                cur = cur.parent
            else:
                break

        box_tokens = [t.strip() for t in game_container.stripped_strings if t.strip()]
        if not is_strictly_final(box_tokens):
            continue

        game_scores = {}
        for tr in table.find_all("tr"):
            row_tokens = [t.strip() for t in tr.stripped_strings if t.strip()]
            if not row_tokens:
                continue

            nums = [int(tok) for tok in row_tokens if tok.isdigit()]
            total_score = extract_verified_total_from_numbers(nums)
            if total_score is None:
                continue

            for raw_tok in row_tokens:
                norm_tok = normalize_name(raw_tok)
                if norm_tok and not raw_tok.isdigit() and not raw_tok.startswith("("):
                    game_scores[norm_tok] = total_score

        if len(game_scores) >= 2:
            completed_games.append(game_scores)

    return completed_games


def _load_espn_to_warren_aliases():
    """Maps normalized ESPN/KenPom names -> all normalized aliases (including Warren Name)."""
    alias_map = {}
    master_path = os.path.join("data", "stats_master.json")
    if not os.path.isfile(master_path):
        return alias_map
    try:
        with open(master_path, "r", encoding="utf-8") as f:
            payload = json.load(f)
        rows = payload.get("teams", payload) if isinstance(payload, dict) else payload
        for r in rows:
            names = [
                normalize_name(r.get(k))
                for k in ("Warren Name", "ESPN Name", "Kenpom Name", "CBBRef Name", "EvanMiya Name")
                if r.get(k)
            ]
            names = [n for n in names if n]
            for n in names:
                alias_map.setdefault(n, set()).update(names)
    except Exception:
        pass
    return alias_map


def fetch_espn_completed_matchups(url_date):
    """Fallback: fetches verified FINAL games from ESPN's public scoreboard JSON API."""
    espn_date = url_date.replace("-", "")
    url = (
        f"https://site.api.espn.com/apis/site/v2/sports/basketball/"
        f"mens-college-basketball/scoreboard?dates={espn_date}&groups=50&limit=500"
    )
    resp = requests.get(url, headers={"User-Agent": "Mozilla/5.0"}, timeout=15)
    resp.raise_for_status()
    data = resp.json()

    alias_map = _load_espn_to_warren_aliases()
    completed_games = []

    for event in data.get("events", []):
        comps = event.get("competitions") or []
        if not comps:
            continue
        comp = comps[0]
        st = (comp.get("status") or {}).get("type") or {}
        if not (st.get("completed") is True and st.get("state") == "post" and "FINAL" in str(st.get("name", "")).upper()):
            continue

        game_scores = {}
        for c in comp.get("competitors", []):
            raw_score = c.get("score")
            if raw_score is None or not str(raw_score).isdigit():
                continue
            score = int(raw_score)
            tm = c.get("team") or {}
            cands = {
                normalize_name(tm.get(k))
                for k in ("displayName", "location", "shortDisplayName", "name", "abbreviation")
                if tm.get(k)
            }
            expanded = set(cands)
            for k in list(cands):
                if k in alias_map:
                    expanded.update(alias_map[k])
            for k in expanded:
                if k:
                    game_scores[k] = score

        if len(game_scores) >= 2:
            completed_games.append(game_scores)

    return completed_games


def grade_games(url_date):
    sim_path = os.path.join("data", "sims", f"{url_date}.json")
    if not os.path.isfile(sim_path):
        print(f"Simulation file '{sim_path}' not found!")
        return

    with open(sim_path, "r", encoding="utf-8") as f:
        slate = json.load(f)

    games = slate.get("games", [])
    if not games:
        print(f"No games found in {sim_path}.")
        return

    print(f"\nFetching actual scores from Warren Nolan for {url_date}...")
    completed_games = []
    try:
        url = f"https://www.warrennolan.com/basketball/2027/scores-live?type=All%20Games&date={url_date}"
        resp = requests.get(url, headers={"User-Agent": "Mozilla/5.0"}, timeout=15)
        resp.raise_for_status()
        soup = BeautifulSoup(resp.content, "html.parser")
        completed_games = scrape_completed_matchups(soup)
        print(f"  -> Warren Nolan parsed {len(completed_games)} FINAL games.")
    except Exception as exc:
        print(f"  -> Warren Nolan fetch failed ({exc}); falling back to ESPN API.")

    # Always merge ESPN API final games as backup so missed/altered Warren Nolan boxes still grade
    try:
        espn_games = fetch_espn_completed_matchups(url_date)
        print(f"  -> ESPN API parsed {len(espn_games)} FINAL games.")
        completed_games.extend(espn_games)
    except Exception as exc:
        print(f"  -> ESPN API fallback skipped ({exc}).")

    graded_count = 0
    for g in games:
        away_raw = str(g.get("t1", "")).strip()
        home_raw = str(g.get("t2", "")).strip()
        if not away_raw or not home_raw:
            continue

        norm_away = normalize_name(away_raw)
        norm_home = normalize_name(home_raw)

        act_away, act_home = None, None
        for game_box in completed_games:
            if norm_away in game_box and norm_home in game_box:
                act_away = game_box[norm_away]
                act_home = game_box[norm_home]
                break

        if act_away is None or act_home is None:
            if g.get("s1") is not None and g.get("s2") is not None:
                act_away = int(g["s1"])
                act_home = int(g["s2"])
            else:
                g["s1"] = None
                g["s2"] = None
                for m_data in g.get("models", {}).values():
                    m_data.pop("acc", None)
                    m_data.pop("cert", None)
                print(f"Skipping {away_raw.title()} vs {home_raw.title()} - Game not Final yet.")
                continue

        g["s1"] = int(act_away)
        g["s2"] = int(act_home)
        graded_count += 1

        for m_name, m_data in g.get("models", {}).items():
            try:
                pred_away_score = float(m_data["ps1"])
                pred_home_score = float(m_data["ps2"])
                pred_away_win = float(m_data["wp1"])
                pred_home_win = float(m_data["wp2"])
                if pred_away_win > 1.0:
                    pred_away_win /= 100.0
                if pred_home_win > 1.0:
                    pred_home_win /= 100.0

                m_data["acc"] = get_accuracy(
                    pred_away_score, pred_home_score, act_away, act_home,
                    pred_away_win, pred_home_win
                )
                m_data["cert"] = get_certainty(pred_away_win, pred_home_win)
            except (KeyError, ValueError, TypeError):
                continue

    tmp_path = sim_path + ".tmp"
    with open(tmp_path, "w", encoding="utf-8") as f:
        json.dump({"date": url_date, "games": games}, f, indent=2, ensure_ascii=False)
    os.replace(tmp_path, sim_path)

    print(f"\nSuccessfully graded {graded_count}/{len(games)} final games for '{url_date}' -> {sim_path}!")

    if os.environ.get("SKIP_SITE_BUILD") != "1":
        build_script = os.path.join(os.path.dirname(os.path.abspath(__file__)), "build_pages_site.py")
        env = os.environ.copy()
        env.setdefault("SKIP_BRACKETOLOGY_SYNC", "1")
        subprocess.run([sys.executable, build_script], env=env, check=True)

if __name__ == "__main__":
    grade_games(url_date)
