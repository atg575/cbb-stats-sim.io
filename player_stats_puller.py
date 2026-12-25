#!/usr/bin/env python3
"""
player_stats_puller.py
Pulls 2026-27 D-I player stats from:
  1. Bart Torvik (getadvstats.php) — full D-I box & advanced stats + Avg Game Score (GmSc)
  2. EvanMiya (https://evanmiya.com/player-ratings?poss=0) — BPR, OBPR, DBPR, Rank, Possessions
  3. ESPN Site API v2 (/teams/{id}/roster) — player headshot IDs across all 365 D-I teams

Outputs:
  data/raw/torvik_players.csv           (raw Torvik archive)
  data/raw/evanmiya_players.csv         (cached EvanMiya player ratings)
  data/raw/espn_player_ids.json         (cached ESPN athlete headshot map)
  data/players_master.json              (full player dataset)
  data/player_rank_history.json         (full-season daily national rank archive)
  docs/players.json                     (compact frontend payload, sorted by BPM)
  docs/player_history/<team_slug>.json  (lazy-loaded per-team season rank history)

Usage:
  python3 player_stats_puller.py
  python3 player_stats_puller.py --skip-evanmiya
  python3 player_stats_puller.py --evanmiya-csv data/raw/evanmiya_players.csv
"""

import argparse
import concurrent.futures
import csv
import datetime
import io
import json
import math
import os
import re
import ssl
import sys
import time
import unicodedata
import urllib.request
from collections import defaultdict
from zoneinfo import ZoneInfo

try:
    from build_pages_site import (
        BRACKET_ALIASES,
        build_team_matcher,
        extract_teams_from_json,
        get_cbb_slate_date,
    )
except ImportError:
    BRACKET_ALIASES = {}
    build_team_matcher = None
    extract_teams_from_json = None

    def get_cbb_slate_date():
        return (
            datetime.datetime.now(ZoneInfo("America/New_York"))
            - datetime.timedelta(hours=4)
        ).date()


# First 67 documented fields in Bart Torvik's headerless getadvstats.php CSV
TORVIK_PLAYER_COLS = [
    "player_name", "team", "conf", "games", "min_pct", "o_rtg", "usage",
    "e_fg", "ts_pct", "orb_pct", "drb_pct", "ast_pct", "to_pct",
    "ftm", "fta", "ft_pct", "two_pm", "two_pa", "two_p_pct",
    "three_pm", "three_pa", "three_p_pct", "blk_pct", "stl_pct", "ftr",
    "class", "height", "number", "porpag", "adj_oe", "pfr", "year",
    "player_id", "hometown", "rec_rank", "ast_to",
    "rim_made", "rim_attempts", "mid_made", "mid_attempts", "rim_pct", "mid_pct",
    "dunks_made", "dunks_attempts", "dunks_pct", "pick",
    "drtg", "adrtg", "dporpag", "stops",
    "bpm", "obpm", "dbpm", "gbpm", "minutes", "ogbpm", "dgbpm",
    "oreb", "dreb", "treb", "ast", "stl", "blk", "pts",
    "role", "threat", "recruit_date",
]

TORVIK_TEAM_ALIASES = {
    "nc state": "N.C. State", "n.c. state": "N.C. State",
    "miami fl": "Miami FL", "miami (fl)": "Miami FL",
    "miami oh": "Miami OH", "miami (oh)": "Miami OH",
    "ole miss": "Mississippi", "uconn": "Connecticut",
    "louisiana lafayette": "Louisiana", "louisiana monroe": "Louisiana Monroe",
    "illinois chicago": "Illinois Chicago",
    "texas a&m corpus chris": "Texas A&M Corpus Chris",
    "texas a&m-corpus christi": "Texas A&M Corpus Chris",
    "southeast missouri st.": "Southeast Missouri",
    "southeast missouri": "Southeast Missouri",
    "st. francis pa": "Saint Francis", "saint francis": "Saint Francis",
    "st. thomas": "St. Thomas", "st. thomas (mn)": "St. Thomas",
    "queens": "Queens", "queens (nc)": "Queens",
    "nebraska omaha": "Nebraska Omaha", "omaha": "Nebraska Omaha",
    "ut rio grande valley": "UT Rio Grande Valley",
    "east texas a&m": "East Texas A&M", "texas a&m commerce": "East Texas A&M",
    "cal st. bakersfield": "Cal St. Bakersfield",
    "cal st. fullerton": "Cal St. Fullerton",
    "cal st. northridge": "CSUN", "csun": "CSUN",
    "siu edwardsville": "SIUE", "siue": "SIUE",
    "long island": "LIU", "liu": "LIU",
    "tennessee martin": "Tennessee Martin", "ut martin": "Tennessee Martin",
    "arkansas pine bluff": "Arkansas Pine Bluff",
    "bethune cookman": "Bethune Cookman",
    "gardner webb": "Gardner Webb",
    "grambling st.": "Grambling St.",
    "maryland eastern shore": "Maryland Eastern Shore",
    "mississippi valley st.": "Mississippi Valley St.",
    "prairie view a&m": "Prairie View A&M",
    "sam houston st.": "Sam Houston St.", "sam houston": "Sam Houston St.",
    "mcneese st.": "McNeese", "mcneese": "McNeese",
    "nicholls st.": "Nicholls", "nicholls": "Nicholls",
    "northwestern st.": "Northwestern St.",
    "southeastern louisiana": "Southeastern Louisiana",
    "stephen f. austin": "Stephen F. Austin",
    "incarnate word": "Incarnate Word",
    "florida gulf coast": "Florida Gulf Coast",
    "florida international": "FIU", "fiu": "FIU",
    "central connecticut": "Central Connecticut",
    "central connecticut st.": "Central Connecticut",
    "fairleigh dickinson": "Fairleigh Dickinson",
    "loyola md": "Loyola MD", "loyola chicago": "Loyola Chicago",
    "loyola marymount": "Loyola Marymount",
    "saint mary's": "Saint Mary's", "st. john's": "St. John's",
    "saint joseph's": "Saint Joseph's", "saint louis": "Saint Louis",
    "saint peter's": "Saint Peter's", "mount st. mary's": "Mount St. Mary's",
    "umass lowell": "UMass Lowell", "umkc": "Kansas City",
    "kansas city": "Kansas City", "detroit": "Detroit Mercy",
    "detroit mercy": "Detroit Mercy", "albany": "Albany", "ualbany": "Albany",
    "new orleans": "LSU New Orleans", "seattle": "Seattle",
    "purdue fort wayne": "Purdue Fort Wayne", "iu indy": "IU Indy",
    "iupui": "IU Indy", "southern indiana": "Southern Indiana",
    "stonehill": "Stonehill", "le moyne": "Le Moyne",
    "lindenwood": "Lindenwood", "mercyhurst": "Mercyhurst",
    "west georgia": "West Georgia", "new haven": "New Haven",
    "west florida": "West Florida",
}

NATIONAL_RANK_SPECS = {
    "pts":         (True,  None),
    "treb":        (True,  None),
    "ast":         (True,  None),
    "stl":         (True,  None),
    "blk":         (True,  None),
    "mpg":         (True,  None),
    "gmsc":        (True,  None),
    "o_rtg":       (True,  None),
    "usage":       (True,  None),
    "e_fg":        (True,  lambda p: p["fga_pg"] >= 4.0),
    "ts_pct":      (True,  lambda p: p["fga_pg"] >= 4.0),
    "two_p_pct":   (True,  lambda p: p["two_pa_pg"] >= 2.5),
    "three_p_pct": (True,  lambda p: p["three_pa_pg"] >= 2.0),
    "ft_pct":      (True,  lambda p: p["fta_pg"] >= 1.5),
    "rim_pct":     (True,  lambda p: p["rim_att_pg"] >= 1.5),
    "orb_pct":     (True,  None),
    "drb_pct":     (True,  None),
    "ast_pct":     (True,  None),
    "to_pct":      (False, None),
    "stl_pct":     (True,  None),
    "blk_pct":     (True,  None),
    "ftr":         (True,  lambda p: p["fga_pg"] >= 3.0),
    "porpag":      (True,  None),   # PORPAGATU!
    "dporpag":     (True,  None),   # D-PORPAGATU!
    "bpm":         (True,  None),
    "obpm":        (True,  None),
    "dbpm":        (True,  None),
    "gbpm":        (True,  None),
    "em_bpr":      (True,  None),
    "em_obpr":     (True,  None),
    "em_dbpr":     (True,  None),
}

RANK_KEYS = list(NATIONAL_RANK_SPECS.keys())

HISTORY_METRICS = [
    "bpm",
    "em_bpr",
    "gmsc",
    "porpag",
    "dporpag",
    "pts",
    "treb",
    "ast",
    "o_rtg",
    "e_fg",
    "three_p_pct",
    "ast_pct",
    "to_pct",
    "drb_pct",
    "blk_pct",
]

POSITION_SCOUTING_RUBRIC = {
    "Guard": [
        ("ast_pct",     "Playmaking (AST%)",        True,  None,
         "Creates offense at an elite clip for teammates",
         "Limited secondary creation and table-setting"),
        ("to_pct",      "Ball Security (TOV%)",     False, None,
         "Protects the basketball under perimeter pressure",
         "Turnover-prone when initiating against pressure"),
        ("three_p_pct", "Perimeter Shooting (3P%)", True,  lambda p: p["three_pa_pg"] >= 2.0,
         "High-level floor spacer from beyond the arc",
         "Struggles to punish defenses from three-point range"),
        ("ts_pct",      "Scoring Efficiency (TS%)", True,  lambda p: p["fga_pg"] >= 4.0,
         "Converts scoring chances well above guard average",
         "Inefficient shot profile relative to usage"),
        ("ft_pct",      "Free Throw Touch (FT%)",   True,  lambda p: p["fta_pg"] >= 1.5,
         "Automatic late-game closer at the stripe",
         "Leaves points on the board at the free throw line"),
        ("rim_pct",     "Rim Finishing (Rim%)",     True,  lambda p: p["rim_att_pg"] >= 1.5,
         "Finishes through contact at the basket",
         "Difficulty converting drives around the rim"),
        ("stl_pct",     "On-Ball Disruption (STL%)", True, None,
         "Generates live-ball steals and transition looks",
         "Low event creation on the perimeter defensively"),
        ("o_rtg",       "Offensive Efficiency (ORtg)", True, None,
         "Highly productive per possession used",
         "Below-average overall offensive efficiency"),
        ("dbpm",        "Perimeter Defense (DBPM)", True,  None,
         "Strong point-of-attack and team defensive impact",
         "Targeted defensively on the perimeter"),
         ("dporpag", "Defensive Impact (D-PORPAGATU!)", True, None, "High-value defensive playmaker relative to replacement", "Below-average defensive value per adjusted game")
    ],
    "Wing": [
        ("e_fg",        "Shot Making (eFG%)",       True,  lambda p: p["fga_pg"] >= 4.0,
         "Efficient multi-level scorer from the floor",
         "Inconsistent efficiency on perimeter and mid-range looks"),
        ("three_p_pct", "Floor Spacing (3P%)",      True,  lambda p: p["three_pa_pg"] >= 2.0,
         "Reliable catch-and-shoot threat who stretches the floor",
         "Defenses can help off him from the three-point line"),
        ("two_p_pct",   "Interior Scoring (2P%)",   True,  lambda p: p["two_pa_pg"] >= 2.5,
         "Attacks closeouts and finishes well inside the arc",
         "Struggles to finish two-point attempts consistently"),
        ("ftr",         "Rim Pressure (FTr)",       True,  lambda p: p["fga_pg"] >= 3.0,
         "Consistently draws contact and gets to the line",
         "Rarely pressures the rim to generate free throws"),
        ("to_pct",      "Ball Security (TOV%)",     False, None,
         "Low-mistake decision-maker on the wing",
         "Coughs up possessions when asked to self-create"),
        ("drb_pct",     "Defensive Glass (DRB%)",   True,  None,
         "Helps close defensive possessions on the glass",
         "Light contribution on defensive rebounds for a wing"),
        ("stl_pct",     "Passing-Lane Activity (STL%)", True, None,
         "Disruptive length in passing lanes and digs",
         "Low deflection and steal generation defensively"),
        ("blk_pct",     "Weak-Side Rim Help (BLK%)", True, None,
         "Provides valuable weak-side shot-blocking help",
         "Minimal rim-contesting impact from the wing"),
        ("bpm",         "Two-Way Impact (BPM)",     True,  None,
         "High-impact two-way contributor across the box score",
         "Negative overall box-score impact on the floor"),
         ("dporpag", "Defensive Impact (D-PORPAGATU!)", True, None, "High-value defensive playmaker relative to replacement", "Below-average defensive value per adjusted game")
    ],
    "Big": [
        ("two_p_pct",   "Interior Finishing (2P%)", True,  lambda p: p["two_pa_pg"] >= 2.5,
         "Highly efficient finisher around the paint",
         "Struggles to convert consistently inside the arc"),
        ("rim_pct",     "At-Rim Conversion (Rim%)", True,  lambda p: p["rim_att_pg"] >= 1.5,
         "Dominant finisher at the cup and on rolls",
         "Below-average touch on contested rim attempts"),
        ("orb_pct",     "Offensive Glass (ORB%)",   True,  None,
         "Relentless on the offensive glass for second chances",
         "Rarely creates extra possessions on the offensive boards"),
        ("drb_pct",     "Defensive Glass (DRB%)",   True,  None,
         "Clears the defensive glass to end opponent trips",
         "Vulnerable to giving up second-chance rebounds"),
        ("blk_pct",     "Rim Protection (BLK%)",    True,  None,
         "High-level interior deterrent and shot blocker",
         "Offers limited vertical rim protection in the paint"),
        ("ftr",         "Paint Physicality (FTr)",  True,  lambda p: p["fga_pg"] >= 3.0,
         "Draws fouls at a high rate through physical interior play",
         "Avoids contact and rarely earns trips to the stripe"),
        ("o_rtg",       "Finishing Efficiency (ORtg)", True, None,
         "Elite efficiency anchor on offensive possessions",
         "Inefficient offensive output in the frontcourt"),
        ("dbpm",        "Anchor Defense (DBPM)",    True,  None,
         "High-impact defensive anchor in the frontcourt",
         "Defensive liability in ball-screen or post coverage"),
        ("dporpag", "Defensive Impact (D-PORPAGATU!)", True, None, "High-value defensive playmaker relative to replacement", "Below-average defensive value per adjusted game"),
        ("to_pct",      "Post Ball Security (TOV%)", False, None,
         "Clean hands and smart passing out of the post",
         "Turnover-prone when doubled or making reads"),
    ],
}


# ---------------------------------------------------------------------------
# Utilities
# ---------------------------------------------------------------------------

def _build_ssl_context():
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except Exception:
        return ssl._create_unverified_context()


SSL_CTX = _build_ssl_context()


def clean_str(v, default=""):
    if v is None:
        return default
    s = str(v).replace("\xa0", " ").replace("—", "-").replace("–", "-").strip()
    if s.lower() in ("nan", "none", "null", "na", "-"):
        return default
    return s


def safe_float(v, d=1, default=None):
    if v is None or isinstance(v, bool):
        return default
    if isinstance(v, (int, float)):
        return round(float(v), d) if math.isfinite(v) else default
    s = str(v).strip().replace("%", "").replace(",", "").replace("+", "")
    if not s or s.lower() in ("nan", "none", "null", "na", "-"):
        return default
    try:
        f = float(s)
        return round(f, d) if math.isfinite(f) else default
    except ValueError:
        return default


def safe_int(v, default=None):
    f = safe_float(v, 4, None)
    return int(round(f)) if f is not None else default


def pct_from_decimal(v, d=1):
    f = safe_float(v, d + 3, None)
    if f is None:
        return None
    if 0.0 <= f <= 1.0:
        return round(f * 100.0, d)
    return round(f, d)


def height_to_inches(ht_str):
    s = clean_str(ht_str)
    m = re.match(r"^(\d)\s*[-']\s*(\d{1,2})", s)
    return (int(m.group(1)) * 12 + int(m.group(2))) if m else None


def team_slug(name):
    return re.sub(r"[^a-z0-9]+", "_", str(name or "").lower()).strip("_")


def norm_player_name(name):
    """Strip accents, suffixes (Jr./III), punctuation for cross-source matching."""
    s = unicodedata.normalize("NFKD", str(name or "")).encode("ascii", "ignore").decode("ascii")
    s = s.lower().replace("'", "").replace(".", "").replace("-", " ")
    s = re.sub(r"\b(jr|sr|ii|iii|iv|v)\b", "", s)
    return re.sub(r"[^a-z0-9 ]+", "", s).strip()


def player_name_keys(name):
    """Return [exact_norm, first_initial + last_name] for resilient matching."""
    norm = re.sub(r"\s+", " ", norm_player_name(name))
    if not norm:
        return []
    parts = norm.split()
    keys = [norm]
    if len(parts) >= 2:
        keys.append(f"{parts[0][0]} {parts[-1]}")
        keys.append(f"{parts[0]} {parts[-1]}")
    return keys


def make_player_slug(team_canon, player_name, player_id):
    base = re.sub(r"[^a-z0-9]+", "-", f"{player_name}-{team_canon}".lower()).strip("-")
    return f"{base}-{player_id}" if player_id else base


def classify_position(role_str, height_str):
    r = clean_str(role_str).lower()
    if r:
        if any(k in r for k in ("pure pg", "scoring pg", "combo g", "pg", "sg")):
            return "Guard"
        if any(k in r for k in ("wing g", "wing f", "wing", "sf")):
            return "Wing"
        if any(k in r for k in ("stretch 4", "pf/c", "pf", "c", "big")):
            return "Big"
        if "guard" in r:
            return "Guard"
    inches = height_to_inches(height_str)
    if inches is not None:
        if inches <= 75:
            return "Guard"
        if inches <= 79:
            return "Wing"
        return "Big"
    return "Wing"


def short_pos_label(role_str, pos_group):
    mapping = {
        "Pure PG": "PG", "Scoring PG": "PG", "Combo G": "G",
        "Wing G": "G/F", "Wing F": "F",
        "Stretch 4": "PF", "PF/C": "F/C", "C": "C",
    }
    return mapping.get(clean_str(role_str), {"Guard": "G", "Wing": "W", "Big": "F/C"}[pos_group])


def _http_get_text(url, timeout=20, extra_headers=None):
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36"
        ),
        "Accept-Language": "en-US,en;q=0.9",
    }
    if extra_headers:
        headers.update(extra_headers)
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=timeout, context=SSL_CTX) as resp:
        return resp.read().decode("utf-8", errors="replace")


# ---------------------------------------------------------------------------
# Team Crosswalk + Canonical Matcher
# ---------------------------------------------------------------------------

def load_crosswalk_lookup(base_dir):
    exact = {}
    teams = []

    master_path = os.path.join(base_dir, "data", "stats_master.json")
    if os.path.isfile(master_path):
        if extract_teams_from_json is not None:
            teams = extract_teams_from_json(master_path)
        else:
            with open(master_path, "r", encoding="utf-8") as f:
                payload = json.load(f)
            for r in payload.get("teams", payload):
                kp = clean_str(r.get("Kenpom Name"))
                if kp:
                    teams.append({
                        "team": kp,
                        "warren_name": clean_str(r.get("Warren Name")),
                        "cbbref_name": clean_str(r.get("CBBRef Name")),
                        "em_name": clean_str(r.get("EvanMiya Name")),
                        "espn_name": clean_str(r.get("ESPN Name")),
                    })

    valid_canon = {t["team"] for t in teams}
    cw_path = os.path.join(base_dir, "data", "team_crosswalk.json")
    if os.path.isfile(cw_path):
        with open(cw_path, "r", encoding="utf-8") as f:
            cw = json.load(f)

        def _reg(rec, fb=None):
            if isinstance(rec, str):
                canon = rec if (not valid_canon or rec in valid_canon) else fb
                if canon and fb:
                    exact[fb.strip().lower()] = canon
                return
            if not isinstance(rec, dict):
                return
            canon = (
                clean_str(rec.get("Kenpom Name")) or clean_str(rec.get("kenpom"))
                or clean_str(rec.get("kenpom_name")) or clean_str(rec.get("team"))
                or clean_str(rec.get("canonical")) or fb
            )
            if not canon:
                return
            if valid_canon and canon not in valid_canon:
                for v in rec.values():
                    if isinstance(v, str) and v.strip() in valid_canon:
                        canon = v.strip()
                        break
            for v in rec.values():
                if isinstance(v, str) and v.strip():
                    exact.setdefault(v.strip().lower(), canon)
                elif isinstance(v, list):
                    for item in v:
                        if isinstance(item, str) and item.strip():
                            exact.setdefault(item.strip().lower(), canon)

        if isinstance(cw, list):
            for rec in cw:
                _reg(rec)
        elif isinstance(cw, dict):
            rows = cw.get("teams") if isinstance(cw.get("teams"), list) else None
            if rows is not None:
                for rec in rows:
                    _reg(rec)
            else:
                for k, v in cw.items():
                    if isinstance(v, str):
                        exact.setdefault(k.strip().lower(), v.strip())
                    else:
                        _reg(v, fb=k)

    for t in teams:
        canon = t["team"]
        for key in ("team", "warren_name", "cbbref_name", "em_name", "espn_name"):
            val = clean_str(t.get(key))
            if val:
                exact.setdefault(val.lower(), canon)

    matcher = build_team_matcher(teams) if (build_team_matcher and teams) else None
    team_meta = {t["team"]: t for t in teams}

    def resolve_team(raw_name):
        s = clean_str(raw_name)
        s = re.sub(r"[^\x00-\x7F]+", "", s).strip()  # strip injury emojis from EvanMiya
        if not s:
            return None
        low = re.sub(r"\s+", " ", s.lower())
        if low in TORVIK_TEAM_ALIASES:
            cand = TORVIK_TEAM_ALIASES[low]
            if not valid_canon or cand in valid_canon:
                return cand
        if low in exact:
            return exact[low]
        norm_st = re.sub(r"\bstate\b", "st.", low)
        if norm_st in exact:
            return exact[norm_st]
        if matcher:
            hit = matcher(s)
            if hit:
                return hit
        if low in BRACKET_ALIASES:
            return BRACKET_ALIASES[low]
        return None

    return resolve_team, team_meta


# ---------------------------------------------------------------------------
# 1. Bart Torvik CSV Fetch & Parse (+ Hollinger Avg Game Score)
# ---------------------------------------------------------------------------

def _looks_like_torvik_csv(text):
    if not text or len(text) < 2000:
        return False
    head = text.lstrip()[:200].lower()
    if head.startswith(("<!doctype", "<html", "<head", "<script")):
        return False
    return text.count("\n") >= 100


def fetch_torvik_player_csv(year=2027, timeout=25):
    url = f"https://barttorvik.com/getadvstats.php?year={year}&csv=1"
    try:
        raw = _http_get_text(url, timeout=timeout, extra_headers={"Referer": "https://barttorvik.com/"})
        if _looks_like_torvik_csv(raw):
            print(f"[Torvik] Direct fetch succeeded ({len(raw):,} bytes).")
            return raw
    except Exception as exc:
        print(f"[Torvik] Direct fetch failed ({exc}); trying Playwright...")

    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        try:
            ctx = browser.new_context(
                user_agent="Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/128.0 Safari/537.36"
            )
            page = ctx.new_page()
            page.goto("https://barttorvik.com/", wait_until="domcontentloaded", timeout=25000)
            page.wait_for_timeout(3000)
            raw = ctx.request.get(url, timeout=25000).text()
            if _looks_like_torvik_csv(raw):
                print(f"[Torvik] Playwright fetch succeeded ({len(raw):,} bytes).")
                return raw
        finally:
            browser.close()
    raise RuntimeError(f"Bart Torvik returned invalid CSV payload from {url}.")


def parse_torvik_csv(csv_text, resolve_team, team_meta):
    players = []
    unmatched_teams = defaultdict(int)
    reader = csv.reader(io.StringIO(csv_text))

    for row in reader:
        if not row or len(row) < 64:
            continue
        if row[0].strip().lower() in ("player_name", "player", "name"):
            continue

        raw = {col: (row[idx] if idx < len(row) else "") for idx, col in enumerate(TORVIK_PLAYER_COLS)}
        name = clean_str(raw["player_name"])
        raw_team = clean_str(raw["team"])
        if not name or not raw_team:
            continue

        canon_team = resolve_team(raw_team)
        if not canon_team:
            unmatched_teams[raw_team] += 1
            continue

        g = safe_int(raw["games"], 0) or 0
        if g <= 0:
            continue

        min_pct = safe_float(raw["min_pct"], 1, 0.0) or 0.0
        raw_min = safe_float(raw["minutes"], 1, 0.0) or 0.0
        mpg = round(raw_min / g, 1) if (raw_min > 55.0 and g > 1) else round(raw_min, 1)

        ftm = safe_int(raw["ftm"], 0) or 0
        fta = safe_int(raw["fta"], 0) or 0
        two_pm = safe_int(raw["two_pm"], 0) or 0
        two_pa = safe_int(raw["two_pa"], 0) or 0
        three_pm = safe_int(raw["three_pm"], 0) or 0
        three_pa = safe_int(raw["three_pa"], 0) or 0
        fgm = two_pm + three_pm
        fga = two_pa + three_pa

        fgm_pg = round(fgm / g, 1)
        fga_pg = round(fga / g, 1)
        ftm_pg = round(ftm / g, 1)
        fta_pg = round(fta / g, 1)

        pts = safe_float(raw["pts"], 1, 0.0) or 0.0
        oreb = safe_float(raw["oreb"], 1, 0.0) or 0.0
        dreb = safe_float(raw["dreb"], 1, 0.0) or 0.0
        treb = safe_float(raw["treb"], 1, 0.0) or 0.0
        ast = safe_float(raw["ast"], 1, 0.0) or 0.0
        stl = safe_float(raw["stl"], 1, 0.0) or 0.0
        blk = safe_float(raw["blk"], 1, 0.0) or 0.0

        to_pct = safe_float(raw["to_pct"], 1, None)
        pfr = safe_float(raw["pfr"], 1, None)

        # Estimate per-game TOV and PF from Torvik TOV% and PFR (fouls/40) for Hollinger Avg Game Score
        if to_pct is not None and 0.0 <= to_pct < 85.0:
            tov_pg = round((to_pct / (100.0 - to_pct)) * (fga_pg + 0.44 * fta_pg), 1)
        else:
            tov_pg = 0.0
        pf_pg = round((pfr * mpg) / 40.0, 1) if (pfr is not None and mpg > 0) else 0.0

        gmsc = round(
            pts
            + 0.4 * fgm_pg
            - 0.7 * fga_pg
            - 0.4 * max(0.0, fta_pg - ftm_pg)
            + 0.7 * oreb
            + 0.3 * dreb
            + stl
            + 0.7 * ast
            + 0.7 * blk
            - 0.4 * pf_pg
            - tov_pg,
            1,
        )

        fg_pct = round((fgm / fga) * 100.0, 1) if fga > 0 else None
        two_p_pct = pct_from_decimal(raw["two_p_pct"], 1) if two_pa > 0 else None
        three_p_pct = pct_from_decimal(raw["three_p_pct"], 1) if three_pa > 0 else None
        ft_pct = pct_from_decimal(raw["ft_pct"], 1) if fta > 0 else None

        rim_att = safe_int(raw["rim_attempts"], 0) or 0
        mid_att = safe_int(raw["mid_attempts"], 0) or 0
        dunks_made = safe_int(raw["dunks_made"], 0) or 0

        role = clean_str(raw["role"])
        height = clean_str(raw["height"])
        pos_group = classify_position(role, height)
        pos_short = short_pos_label(role, pos_group)
        pid = clean_str(raw["player_id"]) or make_player_slug(canon_team, name, "")
        t_info = team_meta.get(canon_team, {})

        players.append({
            "pid": pid,
            "slug": make_player_slug(canon_team, name, pid),
            "espn_id": "",
            "name": name,
            "team": canon_team,
            "conf": t_info.get("conf") or clean_str(raw["conf"]),
            "conf_short": t_info.get("conf_short") or clean_str(raw["conf"]),
            "num": clean_str(raw["number"]),
            "cls": clean_str(raw["class"]),
            "ht": height,
            "ht_in": height_to_inches(height),
            "role": role or pos_group,
            "pos_group": pos_group,
            "pos": pos_short,
            "hometown": clean_str(raw["hometown"]),
            "g": g,
            "min_pct": min_pct,
            "mpg": mpg,
            "pts": pts,
            "oreb": oreb,
            "dreb": dreb,
            "treb": treb,
            "ast": ast,
            "stl": stl,
            "blk": blk,
            "tov_pg": tov_pg,
            "pf_pg": pf_pg,
            "gmsc": gmsc,
            "fgm_pg": fgm_pg,
            "fga_pg": fga_pg,
            "two_pm_pg": round(two_pm / g, 1),
            "two_pa_pg": round(two_pa / g, 1),
            "three_pm_pg": round(three_pm / g, 1),
            "three_pa_pg": round(three_pa / g, 1),
            "ftm_pg": ftm_pg,
            "fta_pg": fta_pg,
            "rim_att_pg": round(rim_att / g, 1),
            "mid_att_pg": round(mid_att / g, 1),
            "dunks": dunks_made,
            "fg_pct": fg_pct,
            "two_p_pct": two_p_pct,
            "three_p_pct": three_p_pct,
            "ft_pct": ft_pct,
            "e_fg": safe_float(raw["e_fg"], 1, None),
            "ts_pct": safe_float(raw["ts_pct"], 1, None),
            "rim_pct": pct_from_decimal(raw["rim_pct"], 1) if rim_att > 0 else None,
            "mid_pct": pct_from_decimal(raw["mid_pct"], 1) if mid_att > 0 else None,
            "o_rtg": safe_float(raw["o_rtg"], 1, None),
            "drtg": safe_float(raw["drtg"], 1, None),
            "adrtg": safe_float(raw["adrtg"], 1, None),
            "usage": safe_float(raw["usage"], 1, None),
            "orb_pct": safe_float(raw["orb_pct"], 1, None),
            "drb_pct": safe_float(raw["drb_pct"], 1, None),
            "ast_pct": safe_float(raw["ast_pct"], 1, None),
            "to_pct": to_pct,
            "ast_to": safe_float(raw["ast_to"], 2, None),
            "stl_pct": safe_float(raw["stl_pct"], 1, None),
            "blk_pct": safe_float(raw["blk_pct"], 1, None),
            "ftr": safe_float(raw["ftr"], 1, None),
            "pfr": pfr,
            "porpag": safe_float(raw["porpag"], 2, None),
            "dporpag": safe_float(raw["dporpag"], 2, None),
            "bpm": safe_float(raw["bpm"], 2, None),
            "obpm": safe_float(raw["obpm"], 2, None),
            "dbpm": safe_float(raw["dbpm"], 2, None),
            "gbpm": safe_float(raw["gbpm"], 2, None),
            # EvanMiya fields (populated in attach_evanmiya_ratings)
            "em_rk": None,
            "em_bpr": None,
            "em_obpr": None,
            "em_dbpr": None,
            "em_poss": None,
        })

    if unmatched_teams:
        print(f"[Torvik] Unmatched teams ({len(unmatched_teams)}): {sorted(unmatched_teams.items(), key=lambda x: -x[1])[:15]}")
    print(f"[Torvik] Parsed {len(players):,} D-I players across {len({p['team'] for p in players})} teams.")
    return players


# ---------------------------------------------------------------------------
# 2. EvanMiya Player Ratings (https://evanmiya.com/player-ratings?poss=0)
# ---------------------------------------------------------------------------

def _normalize_em_row(row_dict):
    """Map EvanMiya header variations (JSON API or HTML grid) to standard keys."""
    low = {re.sub(r"[^a-z0-9]+", "_", str(k).lower()).strip("_"): v for k, v in row_dict.items()}

    def pick(*keys):
        for k in keys:
            if k in low and low[k] not in (None, "", "-"):
                return low[k]
        return None

    name = clean_str(pick("player", "player_name", "name", "athlete"))
    team = clean_str(pick("team", "school", "team_name"))
    if not name or not team or name.lower() == "player":
        return None

    # Clean injury icons / multi-line badges from player/team cells
    name = re.sub(r"[^\x00-\x7F]+", "", name.split("\n")[0]).strip()
    team = re.sub(r"[^\x00-\x7F]+", "", team.split("\n")[0]).strip()

    return {
        "name": name,
        "team": team,
        "em_rk": safe_int(pick("rank", "rk", "bpr_rank", "overall_rank")),
        "em_bpr": safe_float(pick("bpr", "bayesian_performance_rating", "rating"), 2),
        "em_obpr": safe_float(pick("obpr", "o_bpr", "off_bpr", "offensive_bpr"), 2),
        "em_dbpr": safe_float(pick("dbpr", "d_bpr", "def_bpr", "defensive_bpr"), 2),
        "em_poss": safe_int(pick("poss", "possessions", "total_poss", "total_possessions")),
    }


def _extract_em_records_from_json(obj):
    """Walk JSON payloads returned by EvanMiya XHR calls looking for player-ratings arrays."""
    best = []

    def walk(node):
        nonlocal best
        if isinstance(node, list) and len(node) >= 100 and isinstance(node[0], dict):
            sample_keys = {str(k).lower() for k in node[0].keys()}
            if ("bpr" in sample_keys or "obpr" in sample_keys) and any(k in sample_keys for k in ("player", "name", "player_name")):
                if len(node) > len(best):
                    best = node
                return
        elif isinstance(node, dict):
            for v in node.values():
                walk(v)

    walk(obj)
    return [r for r in (_normalize_em_row(x) for x in best) if r and r["em_bpr"] is not None]


def scrape_evanmiya_player_ratings(base_dir, out_csv_path):
    """
    Fetches https://evanmiya.com/player-ratings?poss=0 via Playwright:
      1. Intercepts JSON/API responses containing the full BPR table (fastest, gets all 5,000+ rows).
      2. Falls back to CSV export button or DOM grid extraction (paginating up to 60 pages).
    Supports local playwright_profile, EVANMIYA_SESSION cookie, or EVANMIYA_EMAIL/PASSWORD.
    """
    from playwright.sync_api import sync_playwright

    url = "https://evanmiya.com/player-ratings?poss=0"
    user_data_dir = os.path.join(base_dir, "playwright_profile")
    em_cookie = os.environ.get("EVANMIYA_SESSION", "").strip()
    em_email = os.environ.get("EVANMIYA_EMAIL", "").strip()
    em_pass = os.environ.get("EVANMIYA_PASSWORD", "").strip()

    intercepted_records = []

    def _on_response(resp):
        nonlocal intercepted_records
        try:
            ct = (resp.headers.get("content-type") or "").lower()
            if "json" not in ct or resp.status != 200:
                return
            if "evanmiya" not in resp.url.lower() and "firebase" not in resp.url.lower() and "api" not in resp.url.lower():
                return
            data = resp.json()
            recs = _extract_em_records_from_json(data)
            if len(recs) > len(intercepted_records):
                intercepted_records = recs
        except Exception:
            pass

    def _extract_dom_grid(page):
        script = """
        () => {
            const rows = Array.from(document.querySelectorAll('[role="row"], .rt-tr, tr'));
            const out = [];
            for (const row of rows) {
                const cols = Array.from(row.querySelectorAll('[role="columnheader"], [role="cell"], .rt-td, .rt-th, td, th'));
                if (cols.length >= 4) out.push(cols.map(c => c.innerText.trim()));
            }
            return out;
        }
        """
        raw = page.evaluate(script)
        if not raw or len(raw) < 2:
            return []
        headers = raw[0]
        recs = []
        for r in raw[1:]:
            if len(r) < len(headers):
                continue
            d = dict(zip(headers, r))
            norm = _normalize_em_row(d)
            if norm and norm["em_bpr"] is not None:
                recs.append(norm)
        return recs

    with sync_playwright() as p:
        if os.path.isdir(user_data_dir):
            ctx = p.chromium.launch_persistent_context(user_data_dir=user_data_dir, headless=True)
            page = ctx.pages[0] if ctx.pages else ctx.new_page()
            browser = None
        else:
            browser = p.chromium.launch(headless=True)
            ctx = browser.new_context(
                user_agent="Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/128.0 Safari/537.36"
            )
            if em_cookie:
                ctx.add_cookies([{"name": "em_session", "value": em_cookie, "domain": ".evanmiya.com", "path": "/"}])
            page = ctx.new_page()

        page.on("response", _on_response)

        try:
            print(f"[EvanMiya] Loading {url} ...")
            page.goto(url, wait_until="domcontentloaded", timeout=30000)
            page.wait_for_timeout(4500)

            # Optional email/password sign-in if redirected to login screen in CI
            if em_email and em_pass and page.locator('input[type="password"]').count() > 0:
                try:
                    page.locator('input[type="email"], input[name="email"]').first.fill(em_email)
                    page.locator('input[type="password"]').first.fill(em_pass)
                    page.locator('button[type="submit"]').first.click()
                    page.wait_for_timeout(5000)
                    page.goto(url, wait_until="domcontentloaded", timeout=30000)
                    page.wait_for_timeout(4500)
                except Exception as exc:
                    print(f"[EvanMiya] Login attempt skipped ({exc}).")

            # Wait briefly for table or network payload
            try:
                page.wait_for_selector("text=BPR", timeout=15000)
            except Exception:
                pass
            page.wait_for_timeout(2000)

            records = list(intercepted_records)

            # If XHR interception didn't capture the full table, scrape rendered grid (+ max rows/pagination)
            if len(records) < 300:
                try:
                    for opt in ("5000", "2000", "1000", "500", "All"):
                        sel = page.locator("select").filter(has_text=opt)
                        if sel.count() > 0:
                            sel.first.select_option(label=opt)
                            page.wait_for_timeout(3000)
                            break
                except Exception:
                    pass

                if len(intercepted_records) > len(records):
                    records = list(intercepted_records)
                else:
                    seen = set()
                    dom_recs = []
                    for _page_idx in range(60):
                        batch = _extract_dom_grid(page)
                        added = 0
                        for r in batch:
                            k = (r["name"].lower(), r["team"].lower())
                            if k not in seen:
                                seen.add(k)
                                dom_recs.append(r)
                                added += 1
                        if added == 0:
                            break
                        next_btn = page.locator('button:has-text("Next"), button[aria-label*="Next" i]')
                        if next_btn.count() == 0 or next_btn.first.is_disabled():
                            break
                        next_btn.first.click()
                        page.wait_for_timeout(900)
                    if len(dom_recs) > len(records):
                        records = dom_recs
        finally:
            ctx.close()
            if browser is not None:
                browser.close()

    if records:
        # Sort by BPR desc and fill missing em_rk cleanly
        records.sort(key=lambda r: (r["em_bpr"] if r["em_bpr"] is not None else -999.0), reverse=True)
        for idx, r in enumerate(records, start=1):
            if r["em_rk"] is None:
                r["em_rk"] = idx

        os.makedirs(os.path.dirname(os.path.abspath(out_csv_path)), exist_ok=True)
        with open(out_csv_path, "w", encoding="utf-8", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=["em_rk", "name", "team", "em_bpr", "em_obpr", "em_dbpr", "em_poss"])
            writer.writeheader()
            writer.writerows(records)
        print(f"[EvanMiya] Saved {len(records):,} player ratings -> {out_csv_path}")
    return records


def load_evanmiya_csv(csv_path):
    records = []
    if not os.path.isfile(csv_path):
        return records
    with open(csv_path, "r", encoding="utf-8", errors="replace") as f:
        for row in csv.DictReader(f):
            norm = _normalize_em_row(row)
            if norm and norm["em_bpr"] is not None:
                records.append(norm)
    return records


def attach_evanmiya_ratings(players, em_records, resolve_team):
    if not em_records:
        print("[EvanMiya] No EvanMiya player ratings available; continuing with Torvik + ESPN data.")
        return 0

    by_team_key = {}
    by_name_global = defaultdict(list)

    for rec in em_records:
        canon = resolve_team(rec["team"])
        for nk in player_name_keys(rec["name"]):
            if canon:
                by_team_key.setdefault((canon, nk), rec)
            by_name_global[nk].append(rec)

    matched = 0
    for p in players:
        hit = None
        for nk in player_name_keys(p["name"]):
            hit = by_team_key.get((p["team"], nk))
            if hit:
                break
        if not hit:
            # Unique global full-name fallback (handles mid-season transfers / team spelling edge cases)
            full_nk = player_name_keys(p["name"])[0] if player_name_keys(p["name"]) else ""
            cands = by_name_global.get(full_nk, [])
            if len(cands) == 1:
                hit = cands[0]

        if hit:
            p["em_rk"] = hit["em_rk"]
            p["em_bpr"] = hit["em_bpr"]
            p["em_obpr"] = hit["em_obpr"]
            p["em_dbpr"] = hit["em_dbpr"]
            p["em_poss"] = hit["em_poss"]
            matched += 1

    print(f"[EvanMiya] Matched BPR ratings onto {matched:,}/{len(players):,} players.")
    return matched


# ---------------------------------------------------------------------------
# 3. ESPN Player Headshots (Concurrent Public Site API v2 Roster Pull)
# ---------------------------------------------------------------------------

def fetch_espn_player_headshots(base_dir, resolve_team, team_meta, cache_path, force_refresh=False):
    """
    Fetches ESPN athlete IDs for all D-I teams concurrently so frontend can load
    https://a.espncdn.com/i/headshots/mens-college-basketball/players/full/{espn_id}.png
    """
    cached = {}
    if os.path.isfile(cache_path):
        try:
            with open(cache_path, "r", encoding="utf-8") as f:
                cached = json.load(f)
        except Exception:
            cached = {}

    today_iso = get_cbb_slate_date().isoformat()
    if not force_refresh and cached.get("updated") == today_iso and len(cached.get("teams") or {}) >= 300:
        print(f"[ESPN] Reusing today's cached headshot map ({len(cached['teams'])} teams).")
        return cached["teams"]

    # Step 1: Map canonical team names -> ESPN team IDs
    teams_url = "https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/teams?limit=500"
    try:
        raw = json.loads(_http_get_text(teams_url, timeout=20))
    except Exception as exc:
        print(f"[ESPN] Team directory fetch failed ({exc}); using cached headshots.")
        return cached.get("teams") or {}

    espn_entries = raw.get("sports", [{}])[0].get("leagues", [{}])[0].get("teams", [])
    by_espn_name = {
        clean_str(t.get("espn_name")).lower(): t["team"]
        for t in team_meta.values() if t.get("espn_name")
    }

    team_id_pairs = []
    seen_canon = set()
    for entry in espn_entries:
        tm = entry.get("team") or {}
        tid = clean_str(tm.get("id"))
        if not tid:
            continue
        canon = None
        for cand in (tm.get("displayName"), tm.get("location"), tm.get("shortDisplayName"), tm.get("name")):
            if not cand:
                continue
            low = cand.strip().lower()
            if low in by_espn_name:
                canon = by_espn_name[low]
                break
            canon = resolve_team(cand)
            if canon:
                break
        if canon and canon not in seen_canon:
            seen_canon.add(canon)
            team_id_pairs.append((canon, tid))

    # Step 2: Fetch rosters concurrently (16 threads -> ~3-5s total for 365 teams)
    def _pull_one_roster(pair):
        canon, tid = pair
        r_url = f"https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/teams/{tid}/roster"
        try:
            data = json.loads(_http_get_text(r_url, timeout=12))
            athletes = data.get("athletes") or []
            out = {}
            for a in athletes:
                aid = clean_str(a.get("id"))
                dname = clean_str(a.get("displayName") or a.get("fullName"))
                if not aid or not dname:
                    continue
                for nk in player_name_keys(dname):
                    out.setdefault(nk, aid)
            return canon, out
        except Exception:
            return canon, {}

    team_rosters = dict(cached.get("teams") or {})
    fetched_ok = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=16) as pool:
        for canon, rmap in pool.map(_pull_one_roster, team_id_pairs):
            if rmap:
                team_rosters[canon] = rmap
                fetched_ok += 1

    os.makedirs(os.path.dirname(os.path.abspath(cache_path)), exist_ok=True)
    with open(cache_path, "w", encoding="utf-8") as f:
        json.dump({"updated": today_iso, "teams": team_rosters}, f, separators=(",", ":"))
    print(f"[ESPN] Fetched athlete headshots for {fetched_ok}/{len(team_id_pairs)} D-I teams.")
    return team_rosters


def attach_espn_headshots(players, espn_team_map):
    if not espn_team_map:
        return 0
    matched = 0
    for p in players:
        rmap = espn_team_map.get(p["team"])
        if not rmap:
            continue
        for nk in player_name_keys(p["name"]):
            aid = rmap.get(nk)
            if aid:
                p["espn_id"] = aid
                matched += 1
                break
    print(f"[ESPN] Linked headshot IDs to {matched:,}/{len(players):,} players.")
    return matched


# ---------------------------------------------------------------------------
# 4. Rankings & Position-Specific Scouting Tags
# ---------------------------------------------------------------------------

def _rank_cohort(cohort, metric, higher_is_better):
    valid = [(p["pid"], p[metric]) for p in cohort if p.get(metric) is not None]
    n = len(valid)
    if n == 0:
        return {}, {}, 0

    valid.sort(key=lambda x: x[1], reverse=higher_is_better)
    ranks, pcts = {}, {}
    prev_val, prev_rk = None, 1
    for idx, (pid, val) in enumerate(valid, start=1):
        if prev_val is not None and val == prev_val:
            rk = prev_rk
        else:
            rk = idx
            prev_rk = rk
            prev_val = val
        ranks[pid] = rk
        pcts[pid] = round(((n - rk) / max(1, n - 1)) * 100.0, 1) if n > 1 else 100.0
    return ranks, pcts, n


def compute_rankings_and_scouting(players, min_games=3, min_pct=15.0):
    max_g = max((p["g"] for p in players), default=0)
    eff_min_games = min_games if max_g >= min_games else max(1, max_g)

    qualified = []
    for p in players:
        is_q = (p["g"] >= eff_min_games) and (p["min_pct"] >= min_pct)
        p["qualified"] = is_q
        p["nat_rk"] = {}
        p["pos_rk"] = {}
        p["pos_pct"] = {}
        if is_q:
            qualified.append(p)

    nat_pool_sizes = {}
    for metric, (hib, vol_gate) in NATIONAL_RANK_SPECS.items():
        cohort = [p for p in qualified if (vol_gate(p) if vol_gate else True)]
        ranks, _, n = _rank_cohort(cohort, metric, hib)
        nat_pool_sizes[metric] = n
        for p in cohort:
            if p["pid"] in ranks:
                p["nat_rk"][metric] = ranks[p["pid"]]

    by_pos = defaultdict(list)
    for p in qualified:
        by_pos[p["pos_group"]].append(p)
    pos_pool_sizes = {pos: len(grp) for pos, grp in by_pos.items()}

    for pos_group, grp in by_pos.items():
        for metric, (hib, vol_gate) in NATIONAL_RANK_SPECS.items():
            cohort = [p for p in grp if (vol_gate(p) if vol_gate else True)]
            ranks, pcts, _ = _rank_cohort(cohort, metric, hib)
            for p in cohort:
                pid = p["pid"]
                if pid in ranks:
                    p["pos_rk"][metric] = ranks[pid]
                    p["pos_pct"][metric] = pcts[pid]

    for p in players:
        strengths, weaknesses = [], []
        pos_group = p["pos_group"]
        if p["qualified"]:
            for metric, label, _hib, vol_gate, s_note, w_note in POSITION_SCOUTING_RUBRIC[pos_group]:
                if vol_gate and not vol_gate(p):
                    continue
                pct = p["pos_pct"].get(metric)
                val = p.get(metric)
                if pct is None or val is None:
                    continue
                entry = {
                    "metric": metric, "label": label, "val": val,
                    "pos_pct": pct, "pos_rk": p["pos_rk"].get(metric), "nat_rk": p["nat_rk"].get(metric),
                }
                if pct >= 80.0:
                    entry["note"] = s_note
                    strengths.append(entry)
                elif pct <= 25.0:
                    entry["note"] = w_note
                    weaknesses.append(entry)

            if pos_group == "Big" and (p.get("three_pa_pg") or 0) >= 1.5 and (p.get("three_p_pct") or 0) >= 34.0:
                strengths.append({
                    "metric": "three_p_pct",
                    "label": "Floor-Spacing Big (3P%)",
                    "val": p["three_p_pct"],
                    "pos_pct": p["pos_pct"].get("three_p_pct", 90.0),
                    "pos_rk": p["pos_rk"].get("three_p_pct"),
                    "nat_rk": p["nat_rk"].get("three_p_pct"),
                    "note": "Pulls opposing rim protectors out of the paint with perimeter shooting",
                })

            strengths.sort(key=lambda x: x["pos_pct"], reverse=True)
            weaknesses.sort(key=lambda x: x["pos_pct"])

        p["strengths"] = strengths[:4]
        p["weaknesses"] = weaknesses[:4]

    return {
        "qualified_players": len(qualified),
        "min_games": eff_min_games,
        "min_pct": min_pct,
        "nat_pools": nat_pool_sizes,
        "pos_pools": pos_pool_sizes,
    }

AURA_TIERS = [
    # (min_impact_pct, tier_id, tier_name)
    (99.0, 5, "MYTHIC"),
    (96.0, 4, "HALL OF FAME"),
    (88.0, 3, "GOLD"),
    (70.0, 2, "SILVER"),
    (40.0, 1, "BRONZE"),
    (0.0,  0, "STANDARD"),
]


def _pick_archetype_name(p):
    """Build a 2K-style '[Modifier] [Core Archetype]' from positional percentiles."""
    pos = p["pos_group"]
    pct = p.get("pos_pct") or {}
    g = lambda k: pct.get(k, 50.0)

    off_elite = (g("o_rtg") >= 72 and (g("porpag") >= 75 or g("obpm") >= 75))
    def_elite = (g("dporpag") >= 78 or g("dbpm") >= 78 or g("em_dbpr") >= 78)
    lockdown = (g("dporpag") >= 86 or g("dbpm") >= 86 or g("stl_pct") >= 88 or g("blk_pct") >= 88)
    two_way = off_elite and def_elite

    is_shooter = (p.get("three_pa_pg") or 0) >= 2.2 and (g("three_p_pct") >= 72 or (p.get("three_p_pct") or 0) >= 37.5)
    is_sniper = (p.get("three_pa_pg") or 0) >= 3.5 and (g("three_p_pct") >= 82 or (p.get("three_p_pct") or 0) >= 39.5)
    is_slasher = (g("rim_pct") >= 72 or g("two_p_pct") >= 75) and ((p.get("rim_att_pg") or 0) >= 2.2 or g("ftr") >= 75)
    is_passer = g("ast_pct") >= 78
    is_high_usg = g("usage") >= 74
    is_three_level = is_shooter and is_slasher and is_high_usg

    if pos == "Guard":
        if is_passer and g("to_pct") >= 65:
            core = "Floor General"
        elif is_three_level:
            core = "3-Level Shot Creator"
        elif is_sniper:
            core = "Sharpshooter"
        elif is_passer and is_slasher:
            core = "Slashing Playmaker"
        elif is_shooter and def_elite:
            core = "3&D Guard"
        elif is_high_usg and g("ts_pct") >= 68:
            core = "Shot Creator"
        elif is_slasher:
            core = "Slashing Guard"
        elif lockdown and not off_elite:
            core = "Perimeter Lockdown"
        elif is_passer:
            core = "Playmaking Guard"
        else:
            core = "Combo Guard"

        # Prefix without redundancy
        if two_way and "3&D" not in core and "Lockdown" not in core:
            return f"2-Way {core}"
        if is_passer and "Floor General" not in core and "Playmak" not in core:
            return f"Diming {core}"
        if is_shooter and "Sharp" not in core and "3&D" not in core and "3-Level" not in core:
            return f"Floor-Spacing {core}"
        return core

    if pos == "Wing":
        if is_three_level:
            core = "3-Level Scorer"
        elif is_shooter and def_elite:
            core = "3&D Wing"
        elif is_passer and is_high_usg:
            core = "Point Forward"
        elif is_sniper:
            core = "Sharpshooting Wing"
        elif is_slasher and g("orb_pct") >= 72:
            core = "Slashing Rebounder"
        elif is_slasher:
            core = "Slashing Wing"
        elif lockdown and not off_elite:
            core = "Lockdown Defender"
        elif g("drb_pct") >= 78 and g("bpm") >= 65:
            core = "All-Around Wing"
        else:
            core = "Glue Wing"

        if two_way and "3&D" not in core and "Lockdown" not in core:
            return f"2-Way {core}"
        if is_passer and "Point" not in core:
            return f"Diming {core}"
        if lockdown and "3&D" in core:
            return "Lockdown 3&D Wing"
        return core

    # Bigs (Stretch 4 / PF / C)
    is_stretch = (p.get("three_pa_pg") or 0) >= 1.5 and (p.get("three_p_pct") or 0) >= 34.0
    is_rim_prot = g("blk_pct") >= 78
    is_glass = g("orb_pct") >= 78 or g("drb_pct") >= 80
    is_post_finisher = g("two_p_pct") >= 75 or g("rim_pct") >= 75
    is_point_big = g("ast_pct") >= 82

    if is_stretch and is_rim_prot:
        core = "Stretch Rim Protector"
    elif is_stretch and is_glass:
        core = "Glass-Cleaning Stretch"
    elif is_stretch:
        core = "Stretch Big"
    elif is_point_big and is_post_finisher:
        core = "Playmaking Paint Hub"
    elif is_rim_prot and is_post_finisher and is_high_usg:
        core = "Paint Beast"
    elif is_rim_prot and is_glass:
        core = "Glass-Cleaning Anchor"
    elif is_rim_prot:
        core = "Rim Protector"
    elif is_glass and is_post_finisher:
        core = "Interior Finisher"
    elif is_glass:
        core = "Glass Cleaner"
    elif is_post_finisher:
        core = "Post Scorer"
    else:
        core = "Energy Big"

    if is_point_big and "Playmaking" not in core:
        return f"Diming {core}"
    if two_way and "Rim Protector" not in core and "Anchor" not in core:
        return f"2-Way {core}"
    if two_way and ("Rim Protector" in core or "Anchor" in core):
        return f"2-Way {core}"
    return core


def compute_archetypes_and_aura(players):
    """
    Computes a 0-99 composite national Aura score (blending BPM, PORPAGATU!,
    D-PORPAGATU!, Avg GmSc, and EvanMiya BPR) + 2K archetype & tier for every player.
    """
    qualified = [p for p in players if p.get("qualified")]
    n_q = len(qualified)

    # Convert each core impact metric to a national percentile (0-100) across qualified D-I players
    impact_metrics = [
        ("bpm",     0.30),
        ("porpag",  0.25),
        ("em_bpr",  0.22),
        ("gmsc",    0.13),
        ("dporpag", 0.10),
    ]
    nat_pcts = defaultdict(dict)
    for m, _w in impact_metrics:
        ranks, pcts, _n = _rank_cohort(qualified, m, True)
        for pid, pct in pcts.items():
            nat_pcts[pid][m] = pct

    # Raw weighted impact score for each qualified player, then re-rank to exact 0-100 percentile
    raw_scores = []
    for p in qualified:
        pid = p["pid"]
        w_sum = 0.0
        val_sum = 0.0
        for m, w in impact_metrics:
            if m in nat_pcts[pid]:
                val_sum += nat_pcts[pid][m] * w
                w_sum += w
        score = (val_sum / w_sum) if w_sum > 0 else 50.0
        raw_scores.append((pid, score))

    raw_scores.sort(key=lambda x: x[1], reverse=True)
    aura_pct_map = {}
    for idx, (pid, _sc) in enumerate(raw_scores, start=1):
        aura_pct_map[pid] = round(((n_q - idx) / max(1, n_q - 1)) * 100.0, 2) if n_q > 1 else 100.0

    for p in players:
        if not p.get("qualified"):
            p["arch_name"] = f"Developing {p['pos_group']}"
            p["aura_tier"] = 0
            p["aura_label"] = "STANDARD"
            p["aura_score"] = 0
            continue

        pct = aura_pct_map.get(p["pid"], 50.0)
        # Map percentile onto a crisp 2K-style 60-99 Aura Rating (top ~35 hit 95-99)
        if pct >= 99.0:
            aura_ovr = min(99, 95 + int(round((pct - 99.0) * 4.0)))
        elif pct >= 96.0:
            aura_ovr = 90 + int(round(((pct - 96.0) / 3.0) * 4.0))
        elif pct >= 88.0:
            aura_ovr = 84 + int(round(((pct - 88.0) / 8.0) * 5.0))
        elif pct >= 70.0:
            aura_ovr = 77 + int(round(((pct - 70.0) / 18.0) * 6.0))
        elif pct >= 40.0:
            aura_ovr = 70 + int(round(((pct - 40.0) / 30.0) * 6.0))
        else:
            aura_ovr = max(60, 60 + int(round((pct / 40.0) * 9.0)))

        tier_id, tier_name = 0, "STANDARD"
        for min_pct, tid, tname in AURA_TIERS:
            if pct >= min_pct:
                tier_id, tier_name = tid, tname
                break

        p["arch_name"] = _pick_archetype_name(p)
        p["aura_tier"] = tier_id
        p["aura_label"] = tier_name
        p["aura_score"] = aura_ovr

# ---------------------------------------------------------------------------
# 5. Season-Long Daily National Rank History + Split Per-Team Output
# ---------------------------------------------------------------------------

def update_rank_history(players, history_path, today_iso, lookback_days=7):
    if os.path.isfile(history_path):
        try:
            with open(history_path, "r", encoding="utf-8") as f:
                hist = json.load(f)
        except Exception:
            hist = {}
    else:
        hist = {}

    dates = list(hist.get("dates") or [])
    p_store = hist.get("players") or {}

    if today_iso in dates:
        day_idx = dates.index(today_iso)
    else:
        dates.append(today_iso)
        day_idx = len(dates) - 1

    prior_indices = [i for i, d in enumerate(dates) if d < today_iso]
    ref_idx = prior_indices[-min(len(prior_indices), lookback_days)] if prior_indices else None

    for p in players:
        pid = p["pid"]
        nat_rk = p.get("nat_rk") or {}
        if not p.get("qualified") or not nat_rk:
            continue

        rec = p_store.setdefault(pid, {"d": [], "r": {m: [] for m in HISTORY_METRICS}})
        d_list = rec["d"]
        r_map = rec["r"]

        for m in HISTORY_METRICS:
            if m not in r_map:
                r_map[m] = [None] * len(d_list)
            elif len(r_map[m]) < len(d_list):
                r_map[m].extend([None] * (len(d_list) - len(r_map[m])))

        if day_idx in d_list:
            pos = d_list.index(day_idx)
            for m in HISTORY_METRICS:
                r_map[m][pos] = nat_rk.get(m)
        else:
            d_list.append(day_idx)
            for m in HISTORY_METRICS:
                r_map[m].append(nat_rk.get(m))

        rk_summary = {}
        ref_pos = d_list.index(ref_idx) if (ref_idx is not None and ref_idx in d_list) else None
        for m in HISTORY_METRICS:
            cur = nat_rk.get(m)
            vals = [v for v in r_map[m] if v is not None]
            if not vals or cur is None:
                continue
            delta = (int(r_map[m][ref_pos]) - int(cur)) if (ref_pos is not None and r_map[m][ref_pos] is not None) else None
            rk_summary[m] = {"hi": min(vals), "lo": max(vals), "d7": delta}
        p["rk_summary"] = rk_summary

    return {
        "season": "2026-27",
        "updated": today_iso,
        "metrics": HISTORY_METRICS,
        "dates": dates,
        "players": p_store,
    }


def write_json_atomic(path, obj):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    tmp = path + ".tmp"
    payload = json.dumps(obj, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(payload)
    os.replace(tmp, path)
    return os.path.getsize(path) / 1024.0


def _bpm_sort_key(p):
    """Sort rosters by BPM descending (qualified rotation players ranked ahead of tiny-sample walk-ons)."""
    bpm = p.get("bpm")
    return (1 if p.get("qualified") else 0, bpm if bpm is not None else -999.0, p.get("min_pct") or 0.0)


def build_full_master_payload(players, pool_meta, today_iso):
    by_team = defaultdict(list)
    for p in players:
        by_team[p["team"]].append(p)
    for roster in by_team.values():
        roster.sort(key=_bpm_sort_key, reverse=True)
    return {
        "meta": {
            "season": "2026-27",
            "build_date": today_iso,
            "generated_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            "player_count": len(players),
            "team_count": len(by_team),
            **pool_meta,
        },
        "rosters": dict(sorted(by_team.items())),
    }


def build_compact_frontend_payload(players, pool_meta, today_iso):
    """Compact docs/players.json (~2.4 MB raw / ~400 KB gzipped), sorted by BPM."""
    rubric_meta = {
        pos: {m: {"label": lbl, "s": s_note, "w": w_note} for (m, lbl, _h, _g, s_note, w_note) in items}
        for pos, items in POSITION_SCOUTING_RUBRIC.items()
    }
    rubric_meta["Big"]["three_p_pct"] = {
        "label": "Floor-Spacing Big (3P%)",
        "s": "Pulls opposing rim protectors out of the paint with perimeter shooting",
        "w": "",
    }

    by_team = defaultdict(list)
    for p in players:
        if p["qualified"]:
            nrk = [p["nat_rk"].get(k) for k in RANK_KEYS]
            prk = [p["pos_rk"].get(k) for k in RANK_KEYS]
            ppct = [p["pos_pct"].get(k) for k in RANK_KEYS]
            st_c = [[x["metric"], x["val"], x["pos_pct"], x["pos_rk"], x["nat_rk"]] for x in p["strengths"]]
            wk_c = [[x["metric"], x["val"], x["pos_pct"], x["pos_rk"], x["nat_rk"]] for x in p["weaknesses"]]
            rks = {m: [v["hi"], v["lo"], v["d7"]] for m, v in (p.get("rk_summary") or {}).items()}
        else:
            nrk, prk, ppct, st_c, wk_c, rks = None, None, None, [], [], {}

        by_team[p["team"]].append({
            "pid": p["pid"],
            "slug": p["slug"],
            "espn_id": p["espn_id"],
            "name": p["name"],
            "num": p["num"],
            "cls": p["cls"],
            "ht": p["ht"],
            "role": p["role"],
            "pos_group": p["pos_group"],
            "pos": p["pos"],
            "hometown": p["hometown"],
            "q": 1 if p["qualified"] else 0,
            "g": p["g"],
            "min_pct": p["min_pct"],
            "mpg": p["mpg"],
            "pts": p["pts"],
            "oreb": p["oreb"],
            "dreb": p["dreb"],
            "treb": p["treb"],
            "ast": p["ast"],
            "stl": p["stl"],
            "blk": p["blk"],
            "tov_pg": p["tov_pg"],
            "gmsc": p["gmsc"],
            "fg_pct": p["fg_pct"],
            "two_p_pct": p["two_p_pct"],
            "three_p_pct": p["three_p_pct"],
            "ft_pct": p["ft_pct"],
            "e_fg": p["e_fg"],
            "ts_pct": p["ts_pct"],
            "rim_pct": p["rim_pct"],
            "mid_pct": p["mid_pct"],
            "dunks": p["dunks"],
            "o_rtg": p["o_rtg"],
            "drtg": p["drtg"],
            "usage": p["usage"],
            "orb_pct": p["orb_pct"],
            "drb_pct": p["drb_pct"],
            "ast_pct": p["ast_pct"],
            "to_pct": p["to_pct"],
            "ast_to": p["ast_to"],
            "stl_pct": p["stl_pct"],
            "blk_pct": p["blk_pct"],
            "ftr": p["ftr"],
            "porpag": p["porpag"],
            "dporpag": p["dporpag"],
            "bpm": p["bpm"],
            "obpm": p["obpm"],
            "dbpm": p["dbpm"],
            "gbpm": p["gbpm"],
            "em_rk": p["em_rk"],
            "em_bpr": p["em_bpr"],
            "em_obpr": p["em_obpr"],
            "em_dbpr": p["em_dbpr"],
            "em_poss": p["em_poss"],
            "nrk": nrk,
            "prk": prk,
            "ppct": ppct,
            "str": st_c,
            "wk": wk_c,
            "rks": rks,
            "arch": [p["arch_name"], p["aura_tier"], p["aura_score"]],
        })

    for roster in by_team.values():
        roster.sort(
            key=lambda x: (x["q"], x["bpm"] if x["bpm"] is not None else -999.0, x["min_pct"] or 0.0),
            reverse=True,
        )

    return {
        "meta": {
            "season": "2026-27",
            "build_date": today_iso,
            "generated_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            "player_count": len(players),
            "team_count": len(by_team),
            "rank_keys": RANK_KEYS,
            "history_metrics": HISTORY_METRICS,
            "rubric": rubric_meta,
            **pool_meta,
        },
        "rosters": dict(sorted(by_team.items())),
    }


def write_per_team_rank_history(players, history_payload, out_dir):
    os.makedirs(out_dir, exist_ok=True)
    dates = history_payload.get("dates") or []
    p_store = history_payload.get("players") or {}

    by_team_pids = defaultdict(list)
    for p in players:
        if p["pid"] in p_store:
            by_team_pids[p["team"]].append(p["pid"])

    total_kb = 0.0
    for t_name, pids in by_team_pids.items():
        obj = {
            "team": t_name,
            "dates": dates,
            "metrics": HISTORY_METRICS,
            "players": {pid: p_store[pid] for pid in pids},
        }
        total_kb += write_json_atomic(os.path.join(out_dir, f"{team_slug(t_name)}.json"), obj)
    return len(by_team_pids), total_kb


def main():
    base_dir = os.path.dirname(os.path.abspath(__file__))

    parser = argparse.ArgumentParser(description="Pull Torvik + EvanMiya + ESPN player data & rank history.")
    parser.add_argument("--year", type=int, default=2027, help="Season ending year (2027 for 2026-27)")
    parser.add_argument("--min-games", type=int, default=3, help="Min games played to qualify for rankings")
    parser.add_argument("--min-pct", type=float, default=15.0, help="Min %% of team minutes to qualify")
    parser.add_argument("--local-csv", help="Optional path to an already-downloaded Torvik CSV")
    parser.add_argument("--evanmiya-csv", help="Optional path to an already-downloaded EvanMiya player ratings CSV")
    parser.add_argument("--skip-evanmiya", action="store_true", help="Skip live EvanMiya scrape (use cached CSV if present)")
    parser.add_argument("--skip-espn", action="store_true", help="Skip live ESPN headshot fetch (use cache if present)")
    parser.add_argument("--refresh-espn", action="store_true", help="Force refresh of ESPN headshot cache today")
    args = parser.parse_args()

    today_iso = get_cbb_slate_date().isoformat()
    raw_csv_path = os.path.join(base_dir, "data", "raw", "torvik_players.csv")
    em_csv_path = args.evanmiya_csv or os.path.join(base_dir, "data", "raw", "evanmiya_players.csv")
    espn_cache_path = os.path.join(base_dir, "data", "raw", "espn_player_ids.json")

    # 1. Bart Torvik
    if args.local_csv and os.path.isfile(args.local_csv):
        with open(args.local_csv, "r", encoding="utf-8", errors="replace") as f:
            csv_text = f.read()
        print(f"[Torvik] Loaded local CSV: {args.local_csv}")
    else:
        csv_text = fetch_torvik_player_csv(year=args.year)
        os.makedirs(os.path.dirname(raw_csv_path), exist_ok=True)
        with open(raw_csv_path, "w", encoding="utf-8") as f:
            f.write(csv_text)

    resolve_team, team_meta = load_crosswalk_lookup(base_dir)
    players = parse_torvik_csv(csv_text, resolve_team, team_meta)
    if not players:
        print("ERROR: Parsed 0 players from Torvik CSV; aborting.")
        sys.exit(1)

    # 2. EvanMiya Player Ratings (with automatic cached CSV fallback)
    em_records = []
    if args.evanmiya_csv or args.skip_evanmiya:
        em_records = load_evanmiya_csv(em_csv_path)
    else:
        try:
            em_records = scrape_evanmiya_player_ratings(base_dir, em_csv_path)
        except Exception as exc:
            print(f"[EvanMiya] Live scrape failed ({exc}); falling back to cached CSV if available.")
        if not em_records:
            em_records = load_evanmiya_csv(em_csv_path)
    attach_evanmiya_ratings(players, em_records, resolve_team)

    # 3. ESPN Player Headshots
    if args.skip_espn and os.path.isfile(espn_cache_path):
        with open(espn_cache_path, "r", encoding="utf-8") as f:
            espn_map = json.load(f).get("teams") or {}
    else:
        espn_map = fetch_espn_player_headshots(
            base_dir, resolve_team, team_meta, espn_cache_path, force_refresh=args.refresh_espn
        )
    attach_espn_headshots(players, espn_map)

    # 4. Rankings, Scouting & History
    pool_meta = compute_rankings_and_scouting(players, min_games=args.min_games, min_pct=args.min_pct)
    compute_archetypes_and_aura(players)
    data_hist_path = os.path.join(base_dir, "data", "player_rank_history.json")
    history_payload = update_rank_history(players, data_hist_path, today_iso, lookback_days=7)

    # 5. Write master + compact docs/players.json + split docs/player_history/<team>.json
    write_json_atomic(os.path.join(base_dir, "data", "players_master.json"), build_full_master_payload(players, pool_meta, today_iso))
    kb_docs = write_json_atomic(os.path.join(base_dir, "docs", "players.json"), build_compact_frontend_payload(players, pool_meta, today_iso))
    write_json_atomic(data_hist_path, history_payload)
    n_files, kb_split = write_per_team_rank_history(players, history_payload, os.path.join(base_dir, "docs", "player_history"))

    # Clean up legacy monolithic docs/player_rank_history.json if it exists
    old_mono = os.path.join(base_dir, "docs", "player_rank_history.json")
    if os.path.isfile(old_mono):
        os.remove(old_mono)

    print(
        f"[Players] Done ({today_iso}) — {len(players):,} players ({pool_meta['qualified_players']:,} qualified). "
        f"docs/players.json: {kb_docs:.1f} KB | "
        f"docs/player_history/: {n_files} files ({kb_split:.1f} KB total, avg {kb_split / max(1, n_files):.1f} KB/team)."
    )


if __name__ == "__main__":
    main()