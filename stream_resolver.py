"""
stream_resolver.py — Strategy A: Home-Team Athletics Schedule ("Watch") Stream Resolver.

1. Auto-builds & caches data/school_athletics_urls.json from the NCAA Division I Directory API.
2. Fetches each playing home team's MBB schedule page (SIDEARM / NextGen / Presto) concurrently
   and extracts the direct per-game streaming URL for `date_iso` (YYYY-MM-DD).

Test standalone:
    python3 stream_resolver.py 2026-12-16
"""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
import json
import os
import re
import sys
from urllib.parse import urlparse

from bs4 import BeautifulSoup
import requests

from build_pages_site import build_team_matcher

URLS_CACHE_PATH = os.path.join("data", "school_athletics_urls.json")
NCAA_DIR_URL = "https://web3.ncaa.org/directory/api/directory/memberList?type=12&division=I"

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36"
    ),
    "Accept-Language": "en-US,en;q=0.9",
}

# Verified streaming / broadcast domains to accept from athletics schedule pages
STREAM_DOMAINS = (
    "bigtenplus.com",
    "flocollege.com",
    "flohoops.com",
    "peacocktv.com",
    "paramountplus.com",
    "foxsports.com",
    "cbssports.com",
    "sports.midco.com",
    "midcosportsplus.com",
    "necfrontrow.com",
    "watch.themw.com",
    "themw.com/watch",
    "tv.swac.org",
    "espn.com/watch",
    "plus.espn.com",
    "tntdrama.com",
    "tbs.com",
    "trutv.com",
    "cwtv.com",
    "usanetwork.com",
    "nbcsports.com",
    "monumentalsportsnetwork.com",
    "yurview.com",
    "ballertv.com",
    "stretchinternet.com",
    "boxcast.tv",
)

SCHEDULE_PATHS = (
    "/sports/mens-basketball/schedule",
    "/sports/mbball/schedule",
)


def _normalize_url(raw_url: str) -> str:
    u = str(raw_url or "").strip()
    if not u:
        return ""
    if not u.startswith(("http://", "https://")):
        u = "https://" + u.lstrip("/")
    return u.rstrip("/")


def _load_master_teams(master_path=os.path.join("data", "stats_master.json")):
    if not os.path.isfile(master_path):
        return []
    with open(master_path, "r", encoding="utf-8") as f:
        payload = json.load(f)
    rows = payload.get("teams", payload)
    out = []
    for r in rows:
        kp = str(r.get("Kenpom Name") or "").strip()
        if not kp:
            continue
        out.append({
            "team": kp,
            "warren_name": str(r.get("Warren Name") or "").strip(),
            "cbbref_name": str(r.get("CBBRef Name") or "").strip(),
            "em_name": str(r.get("EvanMiya Name") or "").strip(),
            "espn_name": str(r.get("ESPN Name") or "").strip(),
        })
    return out


def load_or_build_athletics_map(force_refresh: bool = False) -> dict:
    """Return dict mapping lowercase KenPom & Warren names -> school athletics base URL."""
    if os.path.isfile(URLS_CACHE_PATH) and not force_refresh:
        try:
            with open(URLS_CACHE_PATH, "r", encoding="utf-8") as f:
                cached = json.load(f)
            if isinstance(cached, dict) and len(cached) >= 200:
                return cached
        except Exception:
            pass

    teams = _load_master_teams()
    if not teams:
        return {}

    match_team = build_team_matcher(teams)
    kp_to_aliases = {}
    for t in teams:
        kp = t["team"]
        kp_to_aliases[kp] = {k.lower() for k in (kp, t["warren_name"], t["espn_name"]) if k}

    url_map = {}
    try:
        resp = requests.get(NCAA_DIR_URL, headers=HEADERS, timeout=20)
        resp.raise_for_status()
        members = resp.json()
        matched_schools = 0

        for m in members:
            ath_url = _normalize_url(m.get("athleticWebUrl") or m.get("webSiteUrl") or "")
            if not ath_url:
                continue
            canon = None
            for cand in (m.get("nameOfficial"), m.get("nameShort"), m.get("schoolName")):
                if cand:
                    canon = match_team(cand)
                    if canon:
                        break
            if not canon:
                continue
            matched_schools += 1
            for alias in kp_to_aliases.get(canon, {canon.lower()}):
                url_map[alias] = ath_url

        os.makedirs(os.path.dirname(URLS_CACHE_PATH), exist_ok=True)
        with open(URLS_CACHE_PATH, "w", encoding="utf-8") as f:
            json.dump(dict(sorted(url_map.items())), f, indent=2)
        print(f"[Streams] Built athletics URL cache for {matched_schools}/{len(teams)} D1 schools -> {URLS_CACHE_PATH}")
    except Exception as exc:
        print(f"[Streams] Could not build athletics URL map ({exc}); skipping stream lookup.")

    return url_map


def _date_tokens(date_iso: str) -> list[str]:
    """Return common date formats used on college athletics schedule pages."""
    dt = datetime.strptime(date_iso, "%Y-%m-%d")
    m_num, d_num = dt.month, dt.day
    mon_short = dt.strftime("%b")  # Dec
    mon_full = dt.strftime("%B")   # December
    return [
        date_iso,                               # 2026-12-16
        f"{m_num}/{d_num}",                     # 12/16
        f"{m_num:02d}/{d_num:02d}",             # 12/16
        f"{mon_short} {d_num}",                 # Dec 16
        f"{mon_short}. {d_num}",                # Dec. 16
        f"{mon_short} {d_num:02d}",             # Dec 06
        f"{mon_full} {d_num}",                  # December 16
    ]


def _score_stream_url(href: str) -> int:
    """Prefer specific per-game deep links over generic network homepages."""
    low = href.lower()
    if not any(dom in low for dom in STREAM_DOMAINS):
        return 0
    path = urlparse(href).path.strip("/")
    score = 10
    if path:
        score += 10
    if re.search(r"(\d{4,}|/live/|/watch/|/game/|/event/|/video/)", low):
        score += 20
    # Slight preference for non-ESPN deep links (ESPN+ is already pulled client-side)
    if "espn.com" not in low:
        score += 5
    return score


def _extract_watch_url_from_html(html: str, date_iso: str) -> str:
    tokens = [t.lower() for t in _date_tokens(date_iso)]
    soup = BeautifulSoup(html, "html.parser")
    best_url, best_score = "", 0

    # Pass 1: Classic SIDEARM & Presto schedule rows / cards
    containers = soup.select(
        ".sidearm-schedule-game, li[data-game-id], .s-game-card, "
        ".schedule-game, .event-row, table tr"
    )
    for row in containers:
        row_str = str(row).lower()
        row_txt = row.get_text(" ", strip=True).lower()
        if not any(tok in row_txt or tok in row_str for tok in tokens):
            continue
        for a in row.find_all("a", href=True):
            href = a["href"].strip()
            sc = _score_stream_url(href)
            if sc > best_score:
                best_url, best_score = href, sc

    if best_url:
        return best_url

    # Pass 2: NextGen / Nuxt / inline JSON schedule payloads (e.g., newer SIDEARM sites)
    # Search in a window around `date_iso` inside <script> tags
    for script in soup.find_all("script"):
        body = script.string or ""
        if date_iso not in body:
            continue
        for m in re.finditer(re.escape(date_iso), body):
            window = body[max(0, m.start() - 400): m.end() + 1400].replace("\\/", "/")
            for url_m in re.finditer(r"https?://[^\s\"'<>\\]+", window):
                href = url_m.group(0).rstrip(".,);")
                sc = _score_stream_url(href)
                if sc > best_score:
                    best_url, best_score = href, sc

    return best_url


def fetch_school_watch_url(base_url: str, date_iso: str) -> str:
    """Fetch a school's MBB schedule page and extract the streaming URL for `date_iso`."""
    if not base_url:
        return ""
    for suffix in SCHEDULE_PATHS:
        try:
            r = requests.get(base_url + suffix, headers=HEADERS, timeout=8, allow_redirects=True)
            if r.status_code != 200 or len(r.text) < 500:
                continue
            hit = _extract_watch_url_from_html(r.text, date_iso)
            if hit:
                return hit
            # Valid schedule page reached with no stream link posted yet -> don't retry alternate slug
            return ""
        except requests.RequestException:
            continue
    return ""


def resolve_slate_streams(schedule, date_iso: str, skip_keys=None) -> dict:
    """
    Resolve direct stream URLs for today's slate.
    `schedule`: list of (t1_away, t2_home[, is_neutral]) tuples.
    Returns dict[(away_low, home_low)] -> watch_url.
    """
    if os.environ.get("SKIP_STREAM_RESOLVER") == "1":
        return {}

    url_map = load_or_build_athletics_map()
    if not url_map:
        return {}

    skip_keys = skip_keys or set()
    targets = []
    for game in schedule:
        t1 = str(game[0]).strip().lower()
        t2 = str(game[1]).strip().lower()
        is_neutral = bool(game[2]) if len(game) > 2 else False
        key = (t1, t2)
        if key in skip_keys:
            continue
        home_url = url_map.get(t2, "")
        away_url = url_map.get(t1, "")
        if home_url or away_url:
            targets.append((key, home_url, away_url, is_neutral))

    if not targets:
        return {}

    def _resolve_one(item):
        key, home_url, away_url, is_neutral = item
        if home_url:
            hit = fetch_school_watch_url(home_url, date_iso)
            if hit:
                return key, hit
        if away_url and (is_neutral or not home_url):
            hit = fetch_school_watch_url(away_url, date_iso)
            if hit:
                return key, hit
        return key, ""

    resolved = {}
    with ThreadPoolExecutor(max_workers=10) as pool:
        for key, url in pool.map(_resolve_one, targets):
            if url:
                resolved[key] = url

    print(f"[Streams] Resolved direct athletics watch links for {len(resolved)}/{len(targets)} games on {date_iso}.")
    return resolved


if __name__ == "__main__":
    from zoneinfo import ZoneInfo
    from game_extractor import extract_games

    d_str = sys.argv[1] if len(sys.argv) > 1 else datetime.now(ZoneInfo("America/New_York")).strftime("%Y-%m-%d")
    slate = extract_games(f"https://www.warrennolan.com/basketball/2027/scores-live?type=All%20Games&date={d_str}")
    links = resolve_slate_streams(slate, d_str)
    for (a, h), u in links.items():
        print(f"  {a} @ {h} -> {u}")