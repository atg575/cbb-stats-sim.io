#!/usr/bin/env python3
"""
check_freshness.py
Two-stage freshness gate for morning_pipeline.yml:
  --pre-pull  (default): Verifies CBBRef updated today before running scrapers.
  --post-pull          : Compares newly scraped KenPom, EvanMiya, ESPN BPI, and
                         Warren ELO CSVs against git HEAD (ignoring date columns)
                         and alerts/aborts before batch_sim.py if any are stale.
"""

import argparse
from datetime import datetime, timedelta
from email.utils import parsedate_to_datetime
import hashlib
from io import StringIO
import json
import os
import re
import subprocess
import sys
import time
from zoneinfo import ZoneInfo

import pandas as pd
import requests
from bs4 import BeautifulSoup

ET = ZoneInfo("America/New_York")

CBBREF_TARGETS = [
    {
        "label": "CBBRef School Stats",
        "url": "https://www.sports-reference.com/cbb/seasons/men/2027-school-stats.html",
        "table_id": "basic_school_stats",
        "csv_path": os.path.join("data", "raw", "cbbref_school.csv"),
    },
    {
        "label": "CBBRef Opponent Stats",
        "url": "https://www.sports-reference.com/cbb/seasons/men/2027-opponent-stats.html",
        "table_id": "basic_opp_stats",
        "csv_path": os.path.join("data", "raw", "cbbref_opp.csv"),
    },
]

# Post-pull sources compared against git HEAD (height.csv intentionally excluded)
POST_PULL_TARGETS = [
    ("KenPom",           os.path.join("data", "raw", "kenpom.csv")),
    ("EvanMiya Regular", os.path.join("data", "raw", "evanmiya_reg.csv")),
    ("EvanMiya Injured", os.path.join("data", "raw", "evanmiya_inj.csv")),
    ("ESPN BPI",         os.path.join("data", "raw", "espn_bpi.csv")),
    ("Warren ELO",       os.path.join("data", "raw", "warren_elo.csv")),
]

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36",
    "Referer": "https://www.sports-reference.com",
    "Accept-Language": "en-US,en;q=0.9",
}

UPDATED_RE = re.compile(
    r"Site\s+Last\s+Updated\s*:?\s*(?:[A-Za-z]+,?\s+)?([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{1,2}:\d{2}\s*[AP]M)",
    re.IGNORECASE,
)

DATE_COL_RE = re.compile(
    r"^(date|date_|date_pulled|pulled_at|scraped_at|timestamp|updated_at)$",
    re.IGNORECASE,
)


def set_gh_output(key, value):
    out_path = os.environ.get("GITHUB_OUTPUT")
    if out_path:
        with open(out_path, "a", encoding="utf-8") as f:
            f.write(f"{key}={value}\n")


def send_alert(title, message):
    print(f"\n[ALERT] {title}\n{message}\n", file=sys.stderr)
    topic = os.environ.get("NTFY_TOPIC", "").strip()
    if topic:
        try:
            requests.post(
                f"https://ntfy.sh/{topic}",
                data=message.encode("utf-8"),
                headers={"Title": title, "Priority": "high", "Tags": "basketball,warning"},
                timeout=10,
            )
            print(f"[Alert] Sent push notification to ntfy.sh/{topic}")
        except Exception as exc:
            print(f"[Alert] ntfy push failed: {exc}", file=sys.stderr)


def parse_cbbref_updated_date(html, ref_year):
    uncommented = html.replace("<!--", " ").replace("-->", " ")
    plain = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", uncommented))
    m = UPDATED_RE.search(plain)
    if not m:
        return None, None
    month_str, day_str, time_str = m.groups()
    for fmt in ("%B %d %Y", "%b %d %Y"):
        try:
            parsed_date = datetime.strptime(f"{month_str} {day_str} {ref_year}", fmt).date()
            if parsed_date.month == 12 and datetime.now(ET).month == 1:
                parsed_date = parsed_date.replace(year=ref_year - 1)
            return parsed_date, f"{month_str} {day_str}, {time_str}"
        except ValueError:
            continue
    return None, None


def parse_last_modified(resp):
    lm = resp.headers.get("Last-Modified")
    if not lm:
        return None, None
    try:
        dt = parsedate_to_datetime(lm).astimezone(ET)
        return dt.date(), dt.strftime("%b %d, %I:%M %p ET")
    except Exception:
        return None, None


def sum_games_from_csv(csv_path):
    if not os.path.isfile(csv_path):
        return None, None
    df = pd.read_csv(csv_path)
    g_cols = [c for c in df.columns if c.endswith("_G") or c == "G"]
    if not g_cols:
        return None, None
    g_sum = int(pd.to_numeric(df[g_cols[0]], errors="coerce").dropna().sum())
    date_cols = [c for c in df.columns if c.startswith("Date")]
    csv_date = str(df[date_cols[0]].dropna().iloc[0])[:10] if date_cols and not df[date_cols[0]].dropna().empty else None
    return g_sum, csv_date


def sum_games_from_html(html, table_id):
    soup = BeautifulSoup(html, "html.parser")
    tbl = soup.find("table", {"id": table_id})
    if not tbl:
        return None
    df = pd.read_html(StringIO(str(tbl)))[0]
    if isinstance(df.columns, pd.MultiIndex):
        df.columns = ["_".join(col).strip() for col in df.columns.values]
    g_cols = [c for c in df.columns if c.endswith("_G") or c == "G"]
    if not g_cols:
        return None
    return int(pd.to_numeric(df[g_cols[0]], errors="coerce").dropna().sum())


def yesterday_had_games(today_et):
    yest_iso = (today_et - timedelta(days=1)).isoformat()
    sim_path = os.path.join("data", "sims", f"{yest_iso}.json")
    if not os.path.isfile(sim_path):
        return True
    try:
        with open(sim_path, "r", encoding="utf-8") as f:
            slate = json.load(f)
        return len(slate.get("games", [])) > 0
    except Exception:
        return True


def read_git_head_file(rel_path):
    """Return contents of rel_path from git HEAD, or None if not tracked yet."""
    git_path = rel_path.replace("\\", "/")
    try:
        return subprocess.check_output(
            ["git", "show", f"HEAD:{git_path}"],
            stderr=subprocess.DEVNULL,
            text=True,
        )
    except Exception:
        return None


def normalize_csv_for_diff(csv_text):
    df = pd.read_csv(StringIO(csv_text), dtype=str).fillna("")
    keep_cols = [c for c in df.columns if not DATE_COL_RE.match(str(c).strip())]
    df = df[keep_cols].copy()
    for c in df.columns:
        df[c] = df[c].str.strip()
    return df


def diff_csv_texts(old_text, new_text):
    """Return (changed_row_count, total_new_rows) ignoring date/timestamp columns."""
    df_old = normalize_csv_for_diff(old_text)
    df_new = normalize_csv_for_diff(new_text)
    h_old = hashlib.sha256(df_old.to_csv(index=False).encode("utf-8")).hexdigest()
    h_new = hashlib.sha256(df_new.to_csv(index=False).encode("utf-8")).hexdigest()
    if h_old == h_new:
        return 0, len(df_new)
    old_rows = set(map(tuple, df_old.to_numpy()))
    new_rows = set(map(tuple, df_new.to_numpy()))
    changed = len(new_rows - old_rows)
    return max(changed, 1), len(df_new)


def run_pre_pull_check(today_et, args):
    today_iso = today_et.isoformat()
    today_sim_path = os.path.join("data", "sims", f"{today_iso}.json")

    if args.skip_if_done and not args.force and os.path.isfile(today_sim_path):
        print(f"[Freshness] {today_sim_path} already exists — skipping duplicate run.")
        set_gh_output("ready", "false")
        return

    if args.force:
        print("[Freshness] --force enabled; bypassing CBBRef pre-pull check.")
        set_gh_output("ready", "true")
        return

    had_yest_games = yesterday_had_games(today_et)
    stale_details = []

    for idx, target in enumerate(CBBREF_TARGETS):
        if idx > 0:
            time.sleep(3)
        label = target["label"]
        try:
            resp = requests.get(target["url"], headers=HEADERS, timeout=20)
            resp.raise_for_status()
        except Exception as exc:
            stale_details.append(f"- {label}: fetch error ({exc})")
            continue

        upd_date, raw_ts = parse_cbbref_updated_date(resp.text, today_et.year)
        if upd_date is not None:
            if upd_date >= today_et:
                print(f"[Freshness] OK — {label} footer updated today ({raw_ts})")
                continue
            stale_details.append(f"- {label}: footer still on {raw_ts} (expected {today_iso})")
            continue

        lm_date, lm_str = parse_last_modified(resp)
        if lm_date is not None:
            if lm_date >= today_et:
                print(f"[Freshness] OK — {label} Last-Modified today ({lm_str})")
                continue
            stale_details.append(f"- {label}: Last-Modified still {lm_str} (expected {today_iso})")
            continue

        live_g = sum_games_from_html(resp.text, target["table_id"])
        local_g, csv_date = sum_games_from_csv(target["csv_path"])

        if live_g is None:
            stale_details.append(f"- {label}: table #{target['table_id']} missing (possible block/rate-limit)")
        elif local_g is None or csv_date == today_iso:
            print(f"[Freshness] OK — {label} table present (live sum(G)={live_g}, csv_date={csv_date})")
        elif live_g > local_g:
            print(f"[Freshness] OK — {label} updated (total games increased {local_g} → {live_g})")
        elif not had_yest_games:
            print(f"[Freshness] OK — {label} unchanged (sum(G)={live_g}), no games scheduled yesterday")
        else:
            stale_details.append(
                f"- {label}: table unchanged after yesterday's games (sum(G) still {live_g} vs {csv_date} CSV)"
            )

    if stale_details:
        msg = (
            f"Morning CBB pull paused on {today_iso} — CBBRef has not updated yet:\n"
            + "\n".join(stale_details)
        )
        set_gh_output("ready", "false")
        if args.quiet_stale:
            print(f"[Freshness] Not updated yet (quiet retry slot):\n{msg}")
            return
        send_alert(f"CBB Pull Delayed ({today_iso})", msg)
        sys.exit(1)

    print(f"[Freshness] Pre-pull check passed for {today_iso}.")
    set_gh_output("ready", "true")


def run_post_pull_check(today_et, args):
    today_iso = today_et.isoformat()

    if args.force:
        print("[Post-Pull] --force enabled; bypassing KenPom/EvanMiya/BPI/ELO staleness gate.")
        set_gh_output("ready", "true")
        return

    had_yest_games = yesterday_had_games(today_et)
    stale_details = []

    for label, rel_path in POST_PULL_TARGETS:
        if not os.path.isfile(rel_path):
            stale_details.append(f"- {label}: missing file {rel_path}")
            continue

        with open(rel_path, "r", encoding="utf-8") as f:
            new_text = f.read()

        old_text = read_git_head_file(rel_path)
        if old_text is None:
            row_cnt = max(0, len(new_text.splitlines()) - 1)
            print(f"[Post-Pull] BASELINE — {label} ({row_cnt} rows) not in git HEAD yet; will compare starting tomorrow.")
            continue

        try:
            changed, total = diff_csv_texts(old_text, new_text)
        except Exception as exc:
            stale_details.append(f"- {label}: could not parse CSV ({exc})")
            continue

        if total < 300:
            stale_details.append(f"- {label}: suspiciously small scrape ({total} rows)")
        elif changed > 0:
            print(f"[Post-Pull] OK — {label}: {changed}/{total} rows updated vs HEAD")
        elif not had_yest_games:
            print(f"[Post-Pull] OK — {label}: 0 rows changed (no games scheduled yesterday)")
        else:
            stale_details.append(f"- {label}: 0/{total} rows changed vs HEAD after yesterday's games")

    if stale_details:
        msg = (
            f"Morning CBB sim paused on {today_iso} — one or more rating sources did not update:\n"
            + "\n".join(stale_details)
        )
        set_gh_output("ready", "false")
        if args.quiet_stale:
            print(f"[Post-Pull] Stale sources detected (quiet retry slot):\n{msg}")
            return
        send_alert(f"CBB Sources Stale ({today_iso})", msg)
        sys.exit(1)

    print(f"[Post-Pull] All rating sources (KenPom, EvanMiya, BPI, ELO) updated for {today_iso}.")
    set_gh_output("ready", "true")


def main():
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--pre-pull", action="store_true", help="Check CBBRef before pulling (default)")
    mode.add_argument("--post-pull", action="store_true", help="Check KenPom, EvanMiya, BPI, ELO after pulling")
    parser.add_argument("--force", action="store_true", help="Bypass staleness check and proceed anyway")
    parser.add_argument("--skip-if-done", action="store_true", help="Skip cleanly if today's sim already exists")
    parser.add_argument("--quiet-stale", action="store_true", help="Do not fail/alert on stale (early retry slot)")
    args = parser.parse_args()

    today_et = datetime.now(ET).date()
    if args.post_pull:
        run_post_pull_check(today_et, args)
    else:
        run_pre_pull_check(today_et, args)


if __name__ == "__main__":
    main()