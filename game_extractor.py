from datetime import datetime
import json
import os
import re
import sys
import time
from zoneinfo import ZoneInfo

from bs4 import BeautifulSoup
import requests


def _fetch_espn_slate_fallback(date_str):
    """Fallback to ESPN's public scoreboard API mapped to lowercase Warren Name keys."""
    yyyymmdd = date_str.replace("-", "")
    espn_url = (
        f"https://site.api.espn.com/apis/site/v2/sports/basketball/"
        f"mens-college-basketball/scoreboard?dates={yyyymmdd}&groups=50&limit=400"
    )
    resp = requests.get(espn_url, timeout=15)
    resp.raise_for_status()
    data = resp.json()

    espn_to_warren = {}
    master_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "stats_master.json")
    if os.path.isfile(master_path):
        with open(master_path, "r", encoding="utf-8") as f:
            payload = json.load(f)
        for r in payload.get("teams", payload):
            wn = (r.get("Warren Name") or r.get("Kenpom Name") or "").strip().lower()
            for alias in (r.get("ESPN Name"), r.get("Kenpom Name"), wn):
                if alias and wn:
                    espn_to_warren[alias.strip().lower()] = wn

    def _resolve(team_dict):
        for k in ("displayName", "shortDisplayName", "location"):
            v = (team_dict.get(k) or "").strip().lower()
            if v in espn_to_warren:
                return espn_to_warren[v]
        return None

    games = []
    for ev in data.get("events", []):
        comps = (ev.get("competitions") or [{}])[0].get("competitors", [])
        if len(comps) < 2:
            continue
        away = next((c for c in comps if c.get("homeAway") == "away"), comps[0])
        home = next((c for c in comps if c.get("homeAway") == "home"), comps[1])
        t1 = _resolve(away.get("team", {}))
        t2 = _resolve(home.get("team", {}))
        if t1 and t2:
            games.append((t1, t2))

    print(f"[Fallback] Loaded {len(games)} D1 matchups from ESPN scoreboard for {date_str}.")
    return games


def extract_games(url):
    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36"
    }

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
        m = re.search(r"date=(\d{4}-\d{2}-\d{2})", url)
        date_str = m.group(1) if m else datetime.now(ZoneInfo("America/New_York")).strftime("%Y-%m-%d")
        return _fetch_espn_slate_fallback(date_str)

    soup = BeautifulSoup(response.content, "html.parser")
    tables = soup.find_all("table")

    games = []
    for table in tables:
        links = table.find_all("a")
        current_game_teams = []

        for link in links:
            href = link.get("href", "")
            if "/schedule/" in href:
                team_name = link.get_text(strip=True).lower()
                current_game_teams.append(team_name)

        if len(current_game_teams) == 2:
            games.append((current_game_teams[0], current_game_teams[1]))

    return games


if __name__ == "__main__":
    if len(sys.argv) > 1:
        url_date = sys.argv[1]
    else:
        url_date = datetime.now(ZoneInfo("America/New_York")).strftime("%Y-%m-%d")

    url = f"https://www.warrennolan.com/basketball/2027/scores-live?type=All%20Games&date={url_date}"
    games = extract_games(url)
    print(f"Extracted {len(games)} games for {url_date}:")
    print(games)