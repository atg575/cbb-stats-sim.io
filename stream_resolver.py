"""
stream_resolver.py — Strategy A: Home-Team Athletics Schedule ("Watch") Stream Resolver.

1. Auto-builds & caches data/school_athletics_urls.json from open NCAA school directories
   (with an optional Playwright fallback to web3.ncaa.org).
2. Fetches each playing home team's MBB schedule page concurrently and extracts the
   direct per-game streaming URL for `date_iso` (YYYY-MM-DD).

Test standalone:
    python3 stream_resolver.py 2026-12-16
"""
from concurrent.futures import ThreadPoolExecutor
import csv
from datetime import datetime
import io
import json
import os
import re
import subprocess
import sys
from urllib.parse import urlparse

from bs4 import BeautifulSoup
import requests

URLS_CACHE_PATH = os.path.join("data", "school_athletics_urls.json")
NCAA_DIR_URL = "https://web3.ncaa.org/directory/api/directory/memberList?type=12&division=I"

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36"
    ),
    "Accept-Language": "en-US,en;q=0.9",
}

# Maintained open NCAA school-URL datasets (raw GitHub — no WAF blocks)
GITHUB_SCHOOL_SOURCES = (
    ("csv",  "https://raw.githubusercontent.com/Sports-Roster-Data/womens-college-basketball/main/teams.csv"),
    ("csv",  "https://raw.githubusercontent.com/fakhar-ud-din/ncaapyscraper/main/ncaapyscraper/schools.csv"),
    ("json", "https://raw.githubusercontent.com/Sports-Roster-Data/womens-volleyball/main/data/teams.json"),
)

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
    "bet.com",
    "bet.plus",
    "youtube.com/watch",
    "youtube.com/live",
    "youtu.be/",
    "tv.youtube.com",
)

SCHEDULE_PATHS = (
    "/sports/mens-basketball/schedule",
    "/sports/mbball/schedule",
    "/sports/m-baskbl/schedule",
    "/sports/mens-basketball/schedule/2026-27",
)


def _normalize_origin(raw_url: str) -> str:
    """Normalize any school or sport URL down to its base athletics origin (https://domain)."""
    u = str(raw_url or "").strip()
    if not u:
        return ""
    if not u.startswith(("http://", "https://")):
        u = "https://" + u.lstrip("/")
    p = urlparse(u)
    if not p.netloc or "." not in p.netloc:
        return ""
    return f"{p.scheme}://{p.netloc}".rstrip("/")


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


def _iter_source_records(kind: str, url: str):
    """Yield (name_candidates, raw_url) pairs from a CSV or JSON school directory."""
    resp = requests.get(url, headers=HEADERS, timeout=20)
    resp.raise_for_status()

    if kind == "csv":
        rows = list(csv.DictReader(io.StringIO(resp.text)))
    else:
        payload = resp.json()
        rows = payload if isinstance(payload, list) else payload.get("teams", [])

    name_keys = ("nameOfficial", "nameShort", "schoolName", "team", "school", "name", "ncaa_name", "short_name")
    url_keys = ("athleticWebUrl", "athletics_url", "base_url", "url", "website", "webSiteUrl", "domain", "roster_url")

    for r in rows:
        if not isinstance(r, dict):
            continue
        low_map = {str(k).strip().lower(): v for k, v in r.items() if k}
        raw_u = ""
        for uk in url_keys:
            val = low_map.get(uk.lower())
            if val and "." in str(val):
                raw_u = str(val)
                break
        if not raw_u:
            continue
        cands = [str(low_map[nk.lower()]).strip() for nk in name_keys if low_map.get(nk.lower())]
        if cands:
            yield cands, raw_u


def _fetch_ncaa_dir_playwright():
    """Optional Playwright fallback for web3.ncaa.org if GitHub sources leave gaps."""
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        return []
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        try:
            page = browser.new_page(user_agent=HEADERS["User-Agent"])
            page.goto("https://web3.ncaa.org/directory/", wait_until="domcontentloaded", timeout=20000)
            resp = page.request.get(NCAA_DIR_URL, headers={"Referer": "https://web3.ncaa.org/directory/"})
            if resp.ok:
                return resp.json()
        finally:
            browser.close()
    return []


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

    from build_pages_site import build_team_matcher
    match_team = build_team_matcher(teams)
    kp_to_aliases = {
        t["team"]: {k.lower() for k in (t["team"], t["warren_name"], t["espn_name"]) if k}
        for t in teams
    }

    matched_by_kp = {}

    def _ingest(cands, raw_u):
        origin = _normalize_origin(raw_u)
        if not origin:
            return
        for cand in cands:
            canon = match_team(cand)
            if canon and canon not in matched_by_kp:
                matched_by_kp[canon] = origin
                break

    for kind, src_url in GITHUB_SCHOOL_SOURCES:
        try:
            for cands, raw_u in _iter_source_records(kind, src_url):
                _ingest(cands, raw_u)
        except Exception as exc:
            print(f"[Streams] Source skipped ({src_url.split('/')[-1]}: {exc})")

    # If still under ~340 D1 schools, top off with web3.ncaa.org via Playwright
    if len(matched_by_kp) < 340:
        try:
            for m in _fetch_ncaa_dir_playwright():
                raw_u = m.get("athleticWebUrl") or m.get("webSiteUrl") or ""
                cands = [m.get(k) for k in ("nameOfficial", "nameShort", "schoolName") if m.get(k)]
                if cands and raw_u:
                    _ingest(cands, raw_u)
        except Exception as exc:
            print(f"[Streams] Playwright NCAA fallback skipped ({exc})")

    url_map = {}
    for canon, origin in matched_by_kp.items():
        for alias in kp_to_aliases.get(canon, {canon.lower()}):
            url_map[alias] = origin

    if url_map:
        os.makedirs(os.path.dirname(URLS_CACHE_PATH), exist_ok=True)
        with open(URLS_CACHE_PATH, "w", encoding="utf-8") as f:
            json.dump(dict(sorted(url_map.items())), f, indent=2)
        print(f"[Streams] Built athletics URL cache for {len(matched_by_kp)}/{len(teams)} D1 schools -> {URLS_CACHE_PATH}")
    else:
        print("[Streams] Could not build athletics URL map from any source; skipping stream lookup.")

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

# Generic hubs that are less specific than broadsheet.js's per-channel NETWORK_HUB_URLS
GENERIC_HUB_PATHS = {
    ("foxsports.com", "/live"),
    ("foxsports.com", ""),
    ("espn.com", "/watch"),
    ("espn.com", ""),
    ("peacocktv.com", ""),
    ("paramountplus.com", ""),
    ("bigtenplus.com", ""),
    ("flocollege.com", ""),
    ("cbssports.com", ""),
    ("tv.swac.org", ""),
    ("necfrontrow.com", ""),
    ("watch.themw.com", ""),
    ("sports.midco.com", ""),
    ("midcosportsplus.com", ""),
    ("bet.com", ""),
    ("cwtv.com", ""),
    ("tntdrama.com", ""),
    ("tbs.com", ""),
    ("trutv.com", ""),
    ("usanetwork.com", ""),
}


def _clean_stream_url(href: str) -> str:
    """Repair scheme-less CMS typos and reject generic hubs that broadsheet.js already beats."""
    u = str(href or "").strip()
    if not u:
        return ""
    if u.startswith("//"):
        u = "https:" + u
    elif not u.startswith(("http://", "https://")):
        # Recover SID typos like "/sports/mens-basketball/foxsports.com/live"
        low = u.lower()
        recovered = ""
        for dom in STREAM_DOMAINS:
            idx = low.find(dom)
            if idx != -1:
                recovered = "https://" + u[idx:].lstrip("/")
                break
        if not recovered:
            return ""
        u = recovered

    p = urlparse(u)
    host = p.netloc.lower().removeprefix("www.")
    path = p.path.rstrip("/").lower()
    if not p.query and (host, path) in GENERIC_HUB_PATHS:
        return ""
    return u

GAME_ITEM_CLASS_RE = re.compile(r"^(?:sidearm-schedule-game|s-game-card|schedule-game|event-row)$")
OTHER_DATE_RE = re.compile(r'(?<=["\'\s,:])(?:202\d-\d{2}-\d{2}|\d{1,2}/\d{1,2}/202\d)(?=["\'\s,T])')


def _score_stream_url(href: str) -> int:
    """Strongly prefer per-game player URLs over generic school/league landing pages."""
    low = href.lower()
    if not any(dom in low for dom in STREAM_DOMAINS):
        return 0
    path = urlparse(href).path.strip("/")
    score = 10
    if path:
        score += 10
    # True per-game player/event deep links (UUIDs, event IDs, /player/, /livestream/, watch.html?e=)
    if re.search(
        r"(/player/|/livestream/|eventcalendarid|gameid=|watch\.html\?|watch\?v=|youtu\.be/|[0-9a-f]{8}-[0-9a-f]{4}-|/\d{5,})",
        low,
    ):
        score += 40
    elif re.search(r"(/live/|/watch/|/game/|/event/|/video/)", low):
        score += 20
    if "espn.com" not in low:
        score += 5
    
    return score


def _extract_watch_url_from_html(html: str, date_iso: str) -> str:
    tokens = [t.lower() for t in _date_tokens(date_iso)]
    soup = BeautifulSoup(html, "html.parser")
    best_url, best_score = "", 0

    # Pass 1: Individual game cards/rows only (exact-token class check avoids skipping real cards)
    containers = soup.select(
        ".sidearm-schedule-game, li[data-game-id], .s-game-card, "
        ".schedule-game, .event-row, [data-date], table tr"
    )
    for row in containers:
        if row.find(class_=GAME_ITEM_CLASS_RE):
            continue
        row_txt = row.get_text(" ", strip=True).lower()
        if len(row_txt) > 1500:
            continue
        row_str = str(row).lower()
        if not any(tok in row_txt or tok in row_str for tok in tokens):
            continue
        for a in row.find_all("a", href=True):
            href = _clean_stream_url(a["href"])
            if not href:
                continue
            sc = _score_stream_url(href)
            if sc > best_score:
                best_url, best_score = href, sc

    if best_url:
        return best_url

    # Pass 2: Inline JSON payloads, clipped cleanly at adjacent game dates without chopping URLs
    dt = datetime.strptime(date_iso, "%Y-%m-%d")
    json_date_pats = {date_iso, f"{dt.month:02d}/{dt.day:02d}/{dt.year}", f"{dt.month}/{dt.day}/{dt.year}"}

    for script in soup.find_all("script"):
        body = script.string or ""
        hit_pats = [p for p in json_date_pats if p in body]
        if not hit_pats:
            continue
        for pat in hit_pats:
            for m in re.finditer(re.escape(pat), body):
                left_start = max(0, m.start() - 1000)
                right_end = min(len(body), m.end() + 2000)
                while right_end < len(body) and body[right_end] not in '"\'<>{}[] \t\r\n':
                    right_end += 1

                left = body[left_start: m.start()]
                right = body[m.end(): right_end]

                prev_other = [dm.end() for dm in OTHER_DATE_RE.finditer(left) if dm.group(0) not in json_date_pats]
                if prev_other:
                    left = left[prev_other[-1]:]
                next_other = [dm.start() for dm in OTHER_DATE_RE.finditer(right) if dm.group(0) not in json_date_pats]
                if next_other:
                    right = right[:next_other[0]]

                window = (left + pat + right).replace("\\/", "/")
                for url_m in re.finditer(r"https?://[^\s\"'<>\\]+", window):
                    href = _clean_stream_url(url_m.group(0).rstrip(".,);"))
                    if not href:
                        continue
                    sc = _score_stream_url(href)
                    if sc > best_score:
                        best_url, best_score = href, sc

    return best_url


def _http_get_text(url: str) -> str:
    try:
        r = requests.get(url, headers=HEADERS, timeout=8, allow_redirects=True)
        if r.status_code == 200 and len(r.text) >= 500:
            return r.text
        if r.status_code not in (403, 406):
            return ""
    except requests.RequestException:
        return ""

    # Fallback to system curl when a school site blocks Python requests' TLS fingerprint
    try:
        res = subprocess.run(
            ["curl", "-sL", "--max-time", "8", "-A", HEADERS["User-Agent"], url],
            capture_output=True, text=True, check=False,
        )
        return res.stdout if res.returncode == 0 and len(res.stdout) >= 500 else ""
    except Exception:
        return ""


def fetch_school_watch_url(base_url: str, date_iso: str) -> str:
    """Fetch a school's MBB schedule page and extract the streaming URL for `date_iso`."""
    if not base_url:
        return ""
    for suffix in SCHEDULE_PATHS:
        html = _http_get_text(base_url + suffix)
        if not html:
            continue
        hit = _extract_watch_url_from_html(html, date_iso)
        if hit:
            return hit
        return ""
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
        key, home_url, away_url, _is_neutral = item
        if home_url:
            hit = fetch_school_watch_url(home_url, date_iso)
            if hit:
                return key, hit
        if away_url:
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