#!/usr/bin/env python3
"""
One-time collector & local cacher for D1 script/wordmark, mascot, and alternate logos.
Usage:
  python3 pull_team_marks.py --crawl --top 50     # Crawl Top 50 AV Poll teams first to test
  python3 pull_team_marks.py --crawl              # Crawl all 365 D1 teams
  python3 pull_team_marks.py --download           # Resolve full-res & cache into docs/assets/marks/
"""
import argparse
import json
import re
import time
from pathlib import Path
from playwright.sync_api import sync_playwright
import difflib

LEAGUE_URLS = [
    "https://www.sportslogos.net/teams/list_by_league/30/NCAA-Division-I-a-c-Logos/NCAA-a-c-Logos/",
    "https://www.sportslogos.net/teams/list_by_league/31/NCAA-Division-I-d-h-Logos/NCAA-d-h-Logos/",
    "https://www.sportslogos.net/teams/list_by_league/32/NCAA-Division-I-i-m-Logos/NCAA-i-m-Logos/",
    "https://www.sportslogos.net/teams/list_by_league/33/NCAA-Division-I-n-r-Logos/NCAA-n-r-Logos/",
    "https://www.sportslogos.net/teams/list_by_league/34/NCAA-Division-I-s-t-Logos/NCAA-s-t-Logos/",
    "https://www.sportslogos.net/teams/list_by_league/35/NCAA-Division-I-u-z-Logos/NCAA-u-z-Logos/",
]

# Explicit overrides where KenPom/ESPN canonical names differ from SportsLogos.net titles
ALIASES = {
    "uc irvine": ["california irvine anteaters", "uc irvine anteaters"],
    "uc davis": ["california davis aggies", "uc davis aggies"],
    "charleston": ["college of charleston cougars"],
    "william mary": ["william and mary tribe"],
    "texas am corpus chris": ["texas am corpus christi islanders", "am corpus christi islanders", "texas am cc islanders"],
    "cal st bakersfield": ["csu bakersfield roadrunners", "cal state bakersfield roadrunners"],
    "east tennessee state": ["etsu buccaneers", "east tennessee state buccaneers"],
    "ut rio grande valley": ["utrgv vaqueros", "texas pan american broncs"],
    "ut arlington": ["texas arlington mavericks", "ut arlington mavericks"],
    "tarleton state": ["tarleton texans", "tarleton state texans"],
    "charleston southern": ["charleston southern buccaneers", "csu buccaneers"],
    "green bay": ["wisconsin green bay phoenix", "green bay phoenix"],
    "milwaukee": ["wisconsin milwaukee panthers", "milwaukee panthers"],
    "unc greensboro": ["nc greensboro spartans", "north carolina greensboro spartans", "uncg spartans"],
    "unc asheville": ["north carolina asheville bulldogs", "nc asheville bulldogs", "unca bulldogs"],    "iu indy": ["iupui jaguars", "iu indy jaguars"],
    "southeast missouri": ["se missouri state redhawks", "southeast missouri state redhawks"],
    "east texas am": ["am commerce lions", "texas am commerce lions", "east texas am lions"],
    "lsu new orleans": ["new orleans privateers"],
    "utsa": ["texas sa roadrunners", "texas san antonio roadrunners", "ut san antonio roadrunners", "utsa roadrunners"],
    "north carolina central": ["nccu eagles", "nc central eagles", "north carolina central eagles"],
    "arkansas pine bluff": ["arkansas pb golden lions", "uapb golden lions", "arkansas pine bluff golden lions"],    "west georgia": ["west georgia wolves"],
    "new haven": ["new haven chargers"],
    "west florida": ["west florida argonauts"],
    "connecticut": ["uconn huskies", "uconn"],
    "miami fl": ["miami hurricanes", "miami fl hurricanes"],
    "miami oh": ["miami redhawks", "miami ohio redhawks"],
    "mississippi": ["ole miss rebels", "ole miss"],
    "nc state": ["nc state wolfpack", "north carolina state wolfpack"],
    "n c state": ["nc state wolfpack", "north carolina state wolfpack"],
    "st johns": ["st johns red storm"],
    "byu": ["byu cougars", "brigham young cougars"],
    "ucf": ["ucf knights", "central florida knights"],
    "smu": ["smu mustangs", "southern methodist mustangs"],
    "vcu": ["vcu rams"],
    "lsu": ["lsu tigers"],
    "tcu": ["tcu horned frogs"],
    "usc": ["usc trojans"],
    "ucla": ["ucla bruins"],
    "unlv": ["unlv rebels"],
    "uab": ["uab blazers"],
    "utep": ["utep miners"],
    "umass": ["umass minutemen", "massachusetts minutemen"],
    "pittsburgh": ["pitt panthers", "pittsburgh panthers"],
    "penn": ["penn quakers", "pennsylvania quakers"],
    "loyola chicago": ["loyola chicago ramblers", "loyola ramblers"],
    "texas a m": ["texas am aggies", "texas a m aggies"],
    "texas am": ["texas am aggies", "texas a m aggies"],
    "texas a m corpus christi": ["texas am cc islanders"],
    "fau": ["fau owls", "florida atlantic owls"],
    "fiu": ["fiu panthers", "florida international panthers"],
    "unc wilmington": ["uncw seahawks", "unc wilmington seahawks"],
    "uc santa barbara": ["ucsb gauchos", "uc santa barbara gauchos"],
    "uc san diego": ["uc san diego tritons"],
    "uc riverside": ["uc riverside highlanders"],
    "appalachian state": ["app state mountaineers", "appalachian state mountaineers"],
    "middle tennessee": ["mtsu blue raiders", "middle tennessee blue raiders"],
    "mississippi valley state": ["mvsu delta devils", "mississippi valley state delta devils"],
    "north florida": ["unf ospreys", "north florida ospreys"],
    "siu edwardsville": ["siue cougars", "siu edwardsville cougars"],
    "ut martin": ["ut martin skyhawks"],
    "liu": ["liu sharks", "long island sharks"],
    "st marys": ["saint marys gaels", "st marys gaels"],
}

BAD_MARK_RE = re.compile(
    r"\b(?:lady|women'?s?|wbb|softball|football|baseball|hockey|soccer|lacrosse|"
    r"volleyball|tennis|golf|swimming|rowing|track|wrestling|gymnastics|"
    r"champ(?:ion(?:s|ship)?)?|final\s*four|sweet\s*16|elite\s*8|tournament|"
    r"bowl|anniversary|centennial|years?|memorial|stadium|arena|classic|"
    r"invitational|patch|commemorative|throwback|retro|vintage|helmet|jersey|court)\b",
    re.I,
)

DATA_JSON = Path("docs/data.json")
CANDIDATES_OUT = Path("data/team_marks_candidates.json")
MARKS_OUT = Path("data/team_marks.json")
LOCAL_OUT = Path("data/team_marks_local.json")
ASSETS_DIR = Path("docs/assets/marks")


def norm(s: str) -> str:
    s = str(s or "").lower().strip()
    # Strip trailing year ranges like "1924–Pres" or "1933 – 2018"
    s = re.sub(r"\b\d{4}\s*[–\-]\s*(?:pres(?:ent)?|\d{4})\b", "", s)
    # Remove apostrophes without inserting spaces ("Mary's" -> "marys")
    s = re.sub(r"['’]", "", s)
    # Keep "a&m" compact as "am" so "Texas A&M" matches consistently
    s = s.replace("a&m", "am")
    # Convert trailing "St." / "St" to "state" (e.g., "Utah St." -> "utah state")
    s = re.sub(r"\bst\.?$", "state", s)
    # Convert "Saint" to "st" (e.g., "Saint Marys" -> "st marys")
    s = re.sub(r"\bsaint\b", "st", s)
    # Collapse punctuated initials like "N.C." -> "nc"
    s = re.sub(r"\b([a-z])\.([a-z])\.", r"\1\2", s)
    s = re.sub(r"[^a-z0-9]+", " ", s).strip()
    return s


def slugify(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", str(s or "").lower()).strip("_")


def load_canonical_teams(top_n: int | None = None):
    payload = json.loads(DATA_JSON.read_text(encoding="utf-8"))
    teams = payload.get("teams", [])
    teams.sort(key=lambda t: t.get("av_rk", 999))
    return teams[:top_n] if top_n else teams


def match_sportslogos_team(canon_team: dict, sl_index: list[dict]) -> dict | None:
    base = norm(canon_team.get("team", ""))
    espn = norm(canon_team.get("espn_name", ""))

    # Build ordered lookup keys (explicit aliases first, then espn_name, then team)
    exact_keys = []
    for k in (base, espn):
        if k in ALIASES:
            exact_keys.extend(norm(a) for a in ALIASES[k])
    if espn:
        exact_keys.append(espn)
    if base:
        exact_keys.append(base)

    # 1. Exact match
    for k in exact_keys:
        for item in sl_index:
            if item["norm"] == k:
                return item

    # 2. Prefix match (preferring shortest full name so "florida" -> "florida gators", not "florida state seminoles")
    prefix_keys = []
    if base in ALIASES:
        prefix_keys.extend(norm(a) for a in ALIASES[base])
    if base:
        prefix_keys.append(base)

    for k in prefix_keys:
        hits = [it for it in sl_index if it["norm"].startswith(k + " ")]
        # Exclude "state" / "tech" / "a m" / "international" / "atlantic" false positives when base doesn't have them
        if "state" not in k.split():
            filtered = [
                it for it in hits
                if not it["norm"].startswith(k + " state ")
                and not it["norm"].startswith(k + " tech ")
                and not it["norm"].startswith(k + " am ")
                and not it["norm"].startswith(k + " international ")
                and not it["norm"].startswith(k + " atlantic ")
                and not it["norm"].startswith(k + " gulf ")
                and not it["norm"].startswith(k + " southern ")
            ]
            if filtered:
                hits = filtered
        if hits:
            hits.sort(key=lambda x: len(x["norm"]))
            return hits[0]

    return None


def extract_team_page_marks(page, url: str) -> tuple[dict, dict]:
    page.goto(url, wait_until="domcontentloaded", timeout=30000)
    try:
        page.wait_for_selector('img[src*="sportslogos.net/logos/"]', timeout=5000)
    except Exception:
        page.wait_for_timeout(800)

    res = page.evaluate("""() => {
      const out = { wordmark: [], mascot: [], alternate: [], secondary: [], primary: [] };
      const nodes = Array.from(document.querySelectorAll('h1, h2, h3, h4, img'));
      let bucket = null;
      let logoImgCount = 0;

      for (const el of nodes) {
        const tag = el.tagName;
        if (tag === 'H1' || tag === 'H2' || tag === 'H3' || tag === 'H4') {
          const txt = (el.textContent || '').replace(/\\s+/g, ' ').trim().toLowerCase();
          if (!txt) continue;
          if (txt.includes('wordmark') || txt.includes('script')) bucket = 'wordmark';
          else if (txt.includes('mascot')) bucket = 'mascot';
          else if (txt.includes('alt on dark') || txt.includes('dark logos')) bucket = null;
          else if (txt.includes('alternate')) bucket = 'alternate';
          else if (txt.includes('secondary')) bucket = 'secondary';
          else if (txt.includes('primary')) bucket = 'primary';
          else if (
            txt.includes('helmet') || txt.includes('anniversary') ||
            txt.includes('misc') || txt.includes('gear') ||
            txt.includes('uniform') || txt.includes('court') ||
            txt.includes('jersey') || txt.includes('news') ||
            txt.includes('timeline') || txt.includes('logo history')
          ) {
            bucket = null;
          }
          continue;
        }

        // IMG node
        const src = el.getAttribute('data-src') || el.getAttribute('data-lazy-src') || el.currentSrc || el.src || '';
        if (!src || !src.includes('sportslogos.net/logos/')) continue;
        logoImgCount++;
        if (!bucket) continue;

        const link = el.closest('a');
        const viewUrl = (link && link.href && link.href.includes('/logos/view/')) ? link.href : '';
        const card = el.closest('li, figure, a') || el.parentElement;
        const meta = (card?.textContent || '').replace(/\\s+/g, ' ').trim();
        const isCurrent = /pres|present|202[4-7]\\s*$/i.test(meta);
        const alt = (el.alt || '').trim();

        out[bucket].push({ url: src, view_url: viewUrl, meta, alt, is_current: isCurrent });
      }

      return {
        buckets: out,
        diag: { title: document.title, logoImgCount }
      };
    }""")

    raw = res["buckets"]
    for k in list(raw.keys()):
        seen = set()
        cleaned = []
        for item in raw[k]:
            u = item["url"]
            if u in seen:
                continue
            seen.add(u)
            cleaned.append(item)
        # Keep active ("Pres") items in original page order (main mark first)
        active = [x for x in cleaned if x["is_current"]]
        hist = [x for x in cleaned if not x["is_current"]]
        raw[k] = active + list(reversed(hist))
    return raw, res["diag"]


def _is_clean_mark(item: dict) -> bool:
    blob = " ".join([
        str(item.get("alt") or ""),
        str(item.get("meta") or ""),
        str(item.get("url") or ""),
    ])
    return not BAD_MARK_RE.search(blob)


def auto_pick_marks(buckets: dict) -> dict:
    def clean_pool(arr):
        cur = [x for x in arr if x.get("is_current") and _is_clean_mark(x)]
        if cur:
            return cur
        return [x for x in arr if _is_clean_mark(x)]

    def pick_wordmark(arr):
        pool = clean_pool(arr)
        if not pool:
            return None
        def score(x):
            txt = f"{x.get('alt', '')} {x.get('meta', '')}".lower()
            s = 0
            if x.get("is_current"):
                s += 10
            if "script" in txt:
                s += 6
            if "basketball" in txt:
                s += 5
            if "university" in txt or "institutional" in txt:
                s -= 5
            return s
        return max(pool, key=score)

    def pick_first(arr):
        pool = clean_pool(arr)
        return pool[0] if pool else None

    w_pick = pick_wordmark(buckets.get("wordmark", []))
    m_pick = pick_first(buckets.get("mascot", []))
    a_pick = pick_first(buckets.get("alternate", [])) or pick_first(buckets.get("secondary", []))

    return {
        "script_logo": w_pick["url"] if w_pick else "",
        "script_view": w_pick["view_url"] if w_pick else "",
        "mascot_logo": m_pick["url"] if m_pick else "",
        "mascot_view": m_pick["view_url"] if m_pick else "",
        "alt_logo": a_pick["url"] if a_pick else "",
        "alt_view": a_pick["view_url"] if a_pick else "",
    }


def run_crawl(top_n: int | None, missing_only: bool = False):
    teams = load_canonical_teams(top_n)
    existing_picks = json.loads(MARKS_OUT.read_text()) if MARKS_OUT.exists() else {}
    candidates = json.loads(CANDIDATES_OUT.read_text()) if CANDIDATES_OUT.exists() else {}
    if missing_only:
        teams = [t for t in teams if t["team"] not in candidates]
        print(f"[Crawl] --missing-only active: {len(teams)} teams to check.")

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        ctx = browser.new_context(
            user_agent="Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
        )
        page = ctx.new_page()

        sl_index = []
        seen_urls = set()
        for l_url in LEAGUE_URLS:
            print(f"[Index] {l_url}")
            page.goto(l_url, wait_until="domcontentloaded", timeout=30000)
            page.wait_for_timeout(300)
            links = page.evaluate("""() => {
              const out = [];
              let inPast = false;
              const nodes = Array.from(document.querySelectorAll('h1, h2, h3, h4, a[href*="/logos/list_by_team/"]'));
              for (const el of nodes) {
                if (el.tagName !== 'A') {
                  const t = (el.textContent || '').toLowerCase();
                  if (t.includes('teams of the past') || t.includes('defunct') || t.includes('former')) {
                    inPast = true;
                  } else if (t.includes('current')) {
                    inPast = false;
                  }
                  continue;
                }
                if (inPast) continue;
                const name = (el.textContent || '').replace(/\\s+/g, ' ').trim();
                if (!name) continue;
                // Skip historical entries with closed year ranges (e.g. "1933 – 2018") that do not say "Pres"
                if (/\\b(18|19|20)\\d{2}\\s*[–\\-]\\s*(18|19|20)\\d{2}\\b/.test(name) && !/pres/i.test(name)) continue;
                out.push({ name, url: el.href });
              }
              return out;
            }""")
            for lk in links:
                if lk["url"] in seen_urls:
                    continue
                seen_urls.add(lk["url"])
                sl_index.append({**lk, "norm": norm(lk["name"])})

        print(f"[Index] Discovered {len(sl_index)} active team pages.")
        
        

        matched = 0
        printed_diag = False
        for idx, t in enumerate(teams, 1):
            name = t["team"]
            hit = match_sportslogos_team(t, sl_index)
            if not hit:
                close = difflib.get_close_matches(norm(name), [x["norm"] for x in sl_index], n=3, cutoff=0.55)
                print(f"  [{idx}/{len(teams)}] UNMATCHED: {name} (norm='{norm(name)}') closest={close}")
                continue
            matched += 1
            try:
                buckets, diag = extract_team_page_marks(page, hit["url"])
                candidates[name] = {"source_url": hit["url"], "buckets": buckets}
                # Overwrite empty prior entries so re-runs populate cleanly
                prev = existing_picks.get(name, {})
                if not any(prev.get(k) for k in ("script_logo", "mascot_logo", "alt_logo")):
                    existing_picks[name] = auto_pick_marks(buckets)

                total_found = len(buckets["wordmark"]) + len(buckets["mascot"]) + len(buckets["alternate"]) + len(buckets["secondary"])
                print(
                    f"  [{idx}/{len(teams)}] {name}: "
                    f"{len(buckets['wordmark'])} wordmark, "
                    f"{len(buckets['mascot'])} mascot, "
                    f"{len(buckets['alternate'])} alt, "
                    f"{len(buckets['secondary'])} sec"
                )
                if total_found == 0 and not printed_diag:
                    print(f"    [Diag] title={diag['title']!r} total_logo_imgs={diag['logoImgCount']} url={hit['url']}")
                    printed_diag = True
            except Exception as exc:
                print(f"  [{idx}/{len(teams)}] ERROR {name}: {exc}")
            time.sleep(0.25)

        browser.close()

    CANDIDATES_OUT.parent.mkdir(parents=True, exist_ok=True)
    CANDIDATES_OUT.write_text(json.dumps(candidates, indent=2), encoding="utf-8")
    MARKS_OUT.write_text(json.dumps(existing_picks, indent=2), encoding="utf-8")
    print(f"[Done] Matched {matched}/{len(teams)} teams -> {MARKS_OUT}")


def resolve_full_res_url(page, thumb_url: str, view_url: str) -> str:
    if not view_url or "/full/" in thumb_url:
        return thumb_url
    try:
        page.goto(view_url, wait_until="domcontentloaded", timeout=20000)
        full = page.evaluate("""() => {
          const imgs = Array.from(document.querySelectorAll('img[src*="/full/"]'));
          const hit = imgs.find(i => i.src.includes('sportslogos.net/logos/'));
          return hit ? hit.src : '';
        }""")
        return full or thumb_url
    except Exception:
        return thumb_url


def run_download():
    if not MARKS_OUT.exists():
        raise SystemExit(f"Missing {MARKS_OUT}. Run --crawl first.")
    picks = json.loads(MARKS_OUT.read_text(encoding="utf-8"))
    ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    local_map = json.loads(LOCAL_OUT.read_text(encoding="utf-8")) if LOCAL_OUT.exists() else {}

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        ctx = browser.new_context(
            user_agent="Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            extra_http_headers={"Referer": "https://www.sportslogos.net/"}
        )
        page = ctx.new_page()
        req = ctx.request

        for team_name, entry in picks.items():
            slug = slugify(team_name)
            local_entry = dict(local_map.get(team_name, {}))
            for field, view_field, suffix in (
                ("script_logo", "script_view", "script"),
                ("mascot_logo", "mascot_view", "mascot"),
                ("alt_logo", "alt_view", "alt"),
            ):
                url = entry.get(field, "")
                if not url:
                    continue
                if not url.startswith("http"):
                    local_entry[field] = url
                    continue

                # Skip if already cached locally with any extension
                existing = list(ASSETS_DIR.glob(f"{slug}_{suffix}.*"))
                if existing:
                    local_entry[field] = f"assets/marks/{existing[0].name}"
                    continue

                dl_url = resolve_full_res_url(page, url, entry.get(view_field, ""))
                ext = ".png"
                m = re.search(r"\.(png|svg|webp|gif|jpg|jpeg)(?:\?|$)", dl_url, re.I)
                if m:
                    ext = "." + m.group(1).lower()
                dest = ASSETS_DIR / f"{slug}_{suffix}{ext}"
                try:
                    resp = req.get(dl_url, timeout=20000)
                    if resp.ok:
                        dest.write_bytes(resp.body())
                        local_entry[field] = f"assets/marks/{dest.name}"
                        print(f"  [Saved] {team_name} {suffix} -> {dest.name}")
                    else:
                        print(f"  [Skip {resp.status}] {team_name} {suffix}")
                except Exception as exc:
                    print(f"  [Err] {team_name} {suffix}: {exc}")
                time.sleep(0.15)

            if local_entry:
                local_map[team_name] = local_entry

        browser.close()

    LOCAL_OUT.write_text(json.dumps(local_map, indent=2), encoding="utf-8")
    print(f"[Done] Cached marks for {len(local_map)} teams -> {LOCAL_OUT}")

def run_reselect():
    if not CANDIDATES_OUT.exists():
        raise SystemExit(f"Missing {CANDIDATES_OUT}. Run --crawl first.")
    candidates = json.loads(CANDIDATES_OUT.read_text(encoding="utf-8"))
    old_picks = json.loads(MARKS_OUT.read_text(encoding="utf-8")) if MARKS_OUT.exists() else {}
    local_map = json.loads(LOCAL_OUT.read_text(encoding="utf-8")) if LOCAL_OUT.exists() else {}

    new_picks = {}
    changed = 0
    for team_name, data in candidates.items():
        buckets = data.get("buckets", {})
        # Restore active order if previously reversed by older crawl
        pick = auto_pick_marks(buckets)
        new_picks[team_name] = pick
        prev = old_picks.get(team_name, {})
        slug = slugify(team_name)

        for field, suffix in (("script_logo", "script"), ("mascot_logo", "mascot"), ("alt_logo", "alt")):
            if prev.get(field) != pick.get(field):
                changed += 1
                for stale in ASSETS_DIR.glob(f"{slug}_{suffix}.*"):
                    stale.unlink(missing_ok=True)
                if team_name in local_map:
                    local_map[team_name].pop(field, None)

    MARKS_OUT.write_text(json.dumps(new_picks, indent=2), encoding="utf-8")
    if LOCAL_OUT.exists():
        LOCAL_OUT.write_text(json.dumps(local_map, indent=2), encoding="utf-8")
    print(f"[Reselect] Updated {len(new_picks)} teams ({changed} slot changes cleared for re-download).")

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--crawl", action="store_true")
    ap.add_argument("--reselect", action="store_true")
    ap.add_argument("--download", action="store_true")
    ap.add_argument("--missing-only", action="store_true", help="Only crawl teams absent from team_marks_candidates.json")
    ap.add_argument("--top", type=int, default=None, help="Limit crawl to Top N AV Poll teams")
    args = ap.parse_args()
    if args.crawl:
        run_crawl(args.top, missing_only=args.missing_only)
    if args.reselect:
        run_reselect()
    if args.download:
        run_download()