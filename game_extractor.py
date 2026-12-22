from datetime import datetime
import json
import os
import re
import sys
import time
from zoneinfo import ZoneInfo

from bs4 import BeautifulSoup
import requests

def clean_team_name(raw: str) -> str:
    s = str(raw or "").strip()
    # 1. Strip record/split parentheticals like "(8-2, 4-0 home)" while preserving "miami (oh)" / "miami (fl)"
    s = re.sub(r"\s*\(\s*\d+\s*-\s*\d+[^)]*\)", "", s)
    # 2. Strip leading Top-25 rank numbers glued to the name (e.g. "25kentucky", "19ole miss", "4lsu")
    s = re.sub(r"^\s*#?\d{1,2}\s*(?=[A-Za-z])", "", s)
    return re.sub(r"\s+", " ", s).strip()

def _load_espn_to_warren_map():
    espn_to_warren = {}
    master_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "stats_master.json")
    if os.path.isfile(master_path):
        with open(master_path, "r", encoding="utf-8") as f:
            payload = json.load(f)
        for r in payload.get("teams", payload):
            wn = (r.get("Warren Name") or r.get("Kenpom Name") or "").strip().lower()
            for alias in (r.get("ESPN Name"), r.get("Kenpom Name"), r.get("School"), wn):
                if alias and wn:
                    espn_to_warren[alias.strip().lower()] = wn
    return espn_to_warren


def _fetch_espn_scoreboard(date_str):
    """Return (games_list[(away, home, is_neutral)], neutral_pairs_set) from ESPN's scoreboard API."""
    yyyymmdd = date_str.replace("-", "")
    espn_url = (
        f"https://site.api.espn.com/apis/site/v2/sports/basketball/"
        f"mens-college-basketball/scoreboard?dates={yyyymmdd}&groups=50&limit=400"
    )
    resp = requests.get(espn_url, timeout=15)
    resp.raise_for_status()
    data = resp.json()

    espn_to_warren = _load_espn_to_warren_map()

    def _resolve(team_dict):
        for k in ("displayName", "shortDisplayName", "location"):
            v = (team_dict.get(k) or "").strip().lower()
            if v in espn_to_warren:
                return espn_to_warren[v]
        return None

    games = []
    neutral_pairs = set()
    for ev in data.get("events", []):
        comp = (ev.get("competitions") or [{}])[0]
        comps = comp.get("competitors", [])
        if len(comps) < 2:
            continue
        is_neutral = bool(comp.get("neutralSite", False))
        away = next((c for c in comps if c.get("homeAway") == "away"), comps[0])
        home = next((c for c in comps if c.get("homeAway") == "home"), comps[1])
        t1 = _resolve(away.get("team", {}))
        t2 = _resolve(home.get("team", {}))
        if t1 and t2:
            games.append((t1, t2, is_neutral))
            if is_neutral:
                neutral_pairs.add(frozenset((t1, t2)))

    return games, neutral_pairs


def _fetch_espn_slate_fallback(date_str):
    games, _ = _fetch_espn_scoreboard(date_str)
    print(f"[Fallback] Loaded {len(games)} D1 matchups from ESPN scoreboard for {date_str}.")
    return games


def extract_games(url):
    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36"
    }
    m = re.search(r"date=(\d{4}-\d{2}-\d{2})", url)
    date_str = m.group(1) if m else datetime.now(ZoneInfo("America/New_York")).strftime("%Y-%m-%d")

    # Best-effort fetch of ESPN neutralSite flags (never blocks Warren Nolan if ESPN times out)
    neutral_pairs = set()
    try:
        _, neutral_pairs = _fetch_espn_scoreboard(date_str)
    except Exception:
        pass

    response = None
    for attempt in range(2):
        try:
            response = requests.get(url, headers=headers, timeout=(10, 20))
            response.raise_for_status()
            break
        except requests.RequestException as e:
            print(f"[Warren Nolan] Attempt {attempt + 1} failed: {e}")
            response = None
            if attempt == 0:
                time.sleep(3)

    if response is None:
        return _fetch_espn_slate_fallback(date_str)

    soup = BeautifulSoup(response.content, "html.parser")
    tables = soup.find_all("table")

    games = []
    for table in tables:
        links = table.find_all("a")
        current_game_teams = []
        raw_texts = []

        for link in links:
            href = link.get("href", "")
            if "/schedule/" in href:
                raw_txt = link.get_text(" ", strip=True).lower()
                team_name = clean_team_name(raw_txt)
                if team_name:
                    current_game_teams.append(team_name)
                    raw_texts.append(raw_txt)

        if len(current_game_teams) == 2:
            t1, t2 = current_game_teams[0], current_game_teams[1]
            container = table.find_parent("div") or table
            box_txt = container.get_text(" ", strip=True).lower()
            is_neutral = (
                frozenset((t1, t2)) in neutral_pairs
                or "neutral site" in box_txt
                or "(n)" in box_txt
                or any(re.search(r"\bneutral\)", r) for r in raw_texts)
            )
            games.append((t1, t2, is_neutral))

    return games


if __name__ == "__main__":
    url_date = sys.argv[1] if len(sys.argv) > 1 else datetime.now(ZoneInfo("America/New_York")).strftime("%Y-%m-%d")
    url = f"https://www.warrennolan.com/basketball/2027/scores-live?type=All%20Games&date={url_date}"
    games = extract_games(url)
    n_neut = sum(1 for _, _, n in games if n)
    print(f"Extracted {len(games)} games ({n_neut} neutral-site) for {url_date}:")
    print(games)