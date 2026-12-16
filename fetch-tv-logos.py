"""
fetch_tv_logos.py — One-time fetcher for D1 college basketball TV/streaming SVG logos.
Saves verified dark/full-color SVGs into docs/tv-logos/ matching window.CbbTv's TV_LOGO_MAP.

Usage:
    python3 fetch_tv_logos.py          # download missing logos only
    python3 fetch_tv_logos.py --force  # re-download all logos
"""
import os
import sys
import time
import requests

OUT_DIR = os.path.join("docs", "tv-logos")

API_URLS = {
    "commons": "https://commons.wikimedia.org/w/api.php",
    "enwiki": "https://en.wikipedia.org/w/api.php",
}

# Wikimedia blocks default python-requests User-Agents; identify the project politely.
SESSION = requests.Session()
SESSION.headers.update({
    "User-Agent": "TheConsensusCBB/1.0 (https://theconsensuscbb.com) python-requests"
})

# Output filename -> ordered list of (wiki, File:Title) candidates (first valid SVG wins)
# Prefer print/dark/full-color variants so logos stay crisp on #f3ede0 broadsheet newsprint.
LOGO_SOURCES = {
    "espn.svg":           [("commons", "File:ESPN wordmark.svg")],
    "espn2.svg":          [("commons", "File:ESPN2 logo.svg")],
    "espnu.svg":          [("commons", "File:ESPN U logo.svg")],
    "espnews.svg":        [("commons", "File:ESPNews.svg")],
    "espn-plus.svg":      [("commons", "File:ESPN Plus.svg")],
    "accn.svg":           [("commons", "File:ACC Network logo 1c black.svg")],
    "secn.svg":           [("commons", "File:SEC Network (2024).svg")],
    "abc.svg":            [("commons", "File:ABC-2021-LOGO.svg")],
    "fox.svg":            [("commons", "File:Fox Broadcasting Company logo (2019).svg")],
    "fs1.svg":            [("commons", "File:2015 Fox Sports 1 logo.svg"), ("commons", "File:Fox Sports 1 logo.svg")],
    "fs2.svg":            [("commons", "File:Fox sports 2 logo.svg")],
    "btn.svg":            [("enwiki",  "File:Big Ten Network Logo.svg"), ("commons", "File:Big Ten Network.svg")],
    "cbs.svg":            [("commons", "File:CBS logo.svg")],
    "cbssn.svg":          [("commons", "File:CBS Sports Network 2021 (Blue).svg"), ("commons", "File:CBS Sports Network 2021.svg")],
    "paramount-plus.svg": [("commons", "File:Paramount+ logo.svg"), ("commons", "File:Paramount Plus.svg")],
    "nbc.svg":            [("commons", "File:NBC Peacock (2022).svg")],
    "peacock.svg":        [("commons", "File:NBCUniversal Peacock Logo (2026).svg"), ("commons", "File:NBCUniversal Peacock Logo (2026; icon).svg")],
    "usa.svg":            [("commons", "File:USA Network 2025 logo.svg")],
    "tnt.svg":            [("commons", "File:TNT Logo 2016.svg")],
    "tbs.svg":            [("commons", "File:TBS logo 2016.svg")],
    "trutv.svg":          [("commons", "File:TruTV 2014.svg"), ("commons", "File:TruTV logo.svg")],
    "cw.svg":             [("commons", "File:The CW 2024 (Print).svg"), ("commons", "File:The CW 2024.svg")],
}


def resolve_wikimedia_url(wiki: str, title: str) -> str | None:
    params = {
        "action": "query",
        "titles": title,
        "prop": "imageinfo",
        "iiprop": "url|mime",
        "format": "json",
    }
    resp = SESSION.get(API_URLS[wiki], params=params, timeout=15)
    resp.raise_for_status()
    pages = resp.json().get("query", {}).get("pages", {})
    for page in pages.values():
        infos = page.get("imageinfo") or []
        if infos and infos[0].get("url"):
            return infos[0]["url"]
    return None


def download_svg(filename: str, candidates: list[tuple[str, str]], force: bool = False) -> bool:
    dest = os.path.join(OUT_DIR, filename)
    if os.path.exists(dest) and not force:
        print(f"  [SKIP] {filename} (already exists)")
        return True

    for wiki, title in candidates:
        try:
            url = resolve_wikimedia_url(wiki, title)
            if not url:
                continue
            r = SESSION.get(url, timeout=20)
            r.raise_for_status()
            text = r.text
            if "<svg" not in text.lower():
                continue
            with open(dest, "wb") as f:
                f.write(r.content)
            size_kb = len(r.content) / 1024.0
            print(f"  [OK]   {filename:20s} <- {wiki}:{title} ({size_kb:.1f} KB)")
            return True
        except requests.RequestException as exc:
            print(f"  [WARN] {filename} failed on {wiki}:{title} ({exc})")
        finally:
            time.sleep(0.25)

    print(f"  [MISS] {filename} — will fall back to text pill via window.CbbTv")
    return False


def main():
    force = "--force" in sys.argv
    os.makedirs(OUT_DIR, exist_ok=True)
    print(f"Fetching {len(LOGO_SOURCES)} TV network SVGs into {OUT_DIR}/ ...\n")

    ok = 0
    for filename, candidates in LOGO_SOURCES.items():
        if download_svg(filename, candidates, force=force):
            ok += 1

    print(f"\nDone: {ok}/{len(LOGO_SOURCES)} SVGs ready in {OUT_DIR}/.")


if __name__ == "__main__":
    main()