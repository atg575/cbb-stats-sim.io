import os
import subprocess
import sys

def sync_remote_before_pull():
    print("Syncing overnight GitHub Actions commits (git pull --rebase)...")
    res = subprocess.run(["git", "pull", "--rebase", "origin", "main"])
    if res.returncode != 0:
        print("ERROR: git pull --rebase failed. Commit or stash local changes first.")
        sys.exit(1)

def run_master_scraper():
    sync_remote_before_pull()
    scripts = [
        "kenpom_puller.py",
        "height_puller.py",
        "evan-miya-ratings.py",
        "espn_bpi_puller.py",
        "elo_ratings.py",
        "cbbref_stat_puller.py",
        "compute_stats.py",
        "player_stats_puller.py"
    ]
    if os.environ.get("SKIP_SITE_BUILD") != "1":
        scripts.append("build_pages_site.py")

    failed = []
    print("Starting Master CBB Scraper...\n")

    for script in scripts:
        print(f"{'='*40}")
        print(f"Running {script}...")
        print(f"{'='*40}")
        try:
            subprocess.run([sys.executable, script], check=True)
            print(f"Successfully finished {script}.\n")
        except subprocess.CalledProcessError as e:
            print(f"ERROR: {script} failed with exit code {e.returncode}.\n")
            failed.append(script)
        except FileNotFoundError:
            print(f"ERROR: Could not find '{script}'. Check the spelling and folder location.\n")
            failed.append(script)

    if failed:
        print(f"CRITICAL: The following scripts failed: {', '.join(failed)}")
        sys.exit(1)

    print("All scraping scripts have finished executing!")
    print("Master stats recomputed in data/stats_master.json — no Excel recalculation needed!")

if __name__ == "__main__":
    run_master_scraper()