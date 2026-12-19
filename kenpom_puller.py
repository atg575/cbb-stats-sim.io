import os
import requests
import pandas as pd
from io import StringIO
import re
from bs4 import BeautifulSoup

# Create a session with enhanced headers
session = requests.Session()
session.headers.update({
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/92.0.4515.107 Safari/537.36",
    "Referer": "https://kenpom.com",
    "Accept-Language": "en-US,en;q=0.9",
    "Connection": "keep-alive"
})

# Your active KenPom login cookie is required to access the download link
session.cookies.set("PHPSESSID", os.environ.get("KENPOM_PHPSESSID", "ae7f710eff40f888146979b5b3c56989"))

def clean_string_columns(df):
    """Standardizes string columns to prevent em/en-dashes from causing encoding issues."""
    for col in df.select_dtypes(include=['object', 'str']).columns:
        df[col] = df[col].apply(
            lambda x: str(x).replace('\xa0', ' ').replace('—', '-').replace('–', '-').strip() if pd.notnull(x) else x
        )
    return df

def force_numeric_columns(df):
    """Forces all stat and rank columns into true numbers while keeping Team, Conf, etc as text."""
    text_cols = ['team', 'conf', 'w-l', 'record']
    for col in df.columns:
        if not any(t in str(col).lower() for t in text_cols):
            cleaned = df[col].astype(str).str.replace('+', '', regex=False).str.replace(',', '', regex=False).str.strip()
            df[col] = pd.to_numeric(cleaned, errors='coerce').fillna(0)
    return df

def scrape_and_save_to_csv(out_path="data/raw/kenpom.csv"):
    # Target the direct CSV download link
    url = "https://kenpom.com/getdata.php?file=summary27"

    try:
        response = session.get(url, timeout=10)
        response.raise_for_status()
    except requests.exceptions.RequestException as e:
        print(f"Error fetching data: {e}")
        return

    # Check if the response is actually the CSV data or a redirect to the login page
    if "Subscribe Now" in response.text or "<html" in response.text.lower():
         print("Error: Received a webpage instead of CSV data. Your PHPSESSID cookie may be expired.")
         return

    try:
        # Read the raw CSV text directly into Pandas
        df = pd.read_csv(StringIO(response.text))
    except ValueError:
        print("Error parsing CSV data. It might be empty or malformed.")
        return

    # Clean and format the data
    df = clean_string_columns(df)
    df = force_numeric_columns(df)

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    df.to_csv(out_path, index=False)
    print(f"Saved {len(df)} rows to {out_path}")

def scrape_hca_to_csv(out_path="data/raw/kenpom_hca.csv"):
    """Scrape KenPom's multi-year Home Court Advantage table (hca.php) using the active session."""
    url = "https://kenpom.com/hca.php"
    try:
        response = session.get(url, timeout=15)
        response.raise_for_status()
    except requests.exceptions.RequestException as e:
        print(f"[HCA] Error fetching hca.php: {e}")
        return

    if "Subscribe Now" in response.text or "login.php" in response.url.lower():
        print("[HCA] Login wall detected — keeping existing kenpom_hca.csv (refresh KENPOM_PHPSESSID).")
        return

    soup = BeautifulSoup(response.text, "html.parser")
    table = soup.find("table", id="ratings-table") or soup.find("table")
    if not table:
        print("[HCA] Could not locate HCA table on hca.php.")
        return

    rows = []
    for tr in table.select("tbody tr"):
        tds = [td.get_text(" ", strip=True) for td in tr.find_all("td")]
        # Columns on hca.php: Team, Conf, HCA, HCA_Rk, PF, PF_Rk, Pts, Pts_Rk, NST, NST_Rk, Blk, Blk_Rk, Elev, Elev_Rk
        if len(tds) < 4:
            continue
        team = re.sub(r"\s+\d+$", "", tds[0]).strip()  # strip trailing NCAA seed digits in March
        if not team or team.lower() == "team":
            continue
        try:
            hca_val = float(tds[2].replace("+", "").strip())
        except ValueError:
            continue
        row = {
            "Team": team,
            "Conf": tds[1],
            "HCA": hca_val,
            "HCA_Rk": pd.to_numeric(tds[3], errors="coerce"),
        }
        if len(tds) >= 13:
            row["Elev"] = pd.to_numeric(tds[12].replace(",", ""), errors="coerce")
        rows.append(row)

    if len(rows) < 300:
        print(f"[HCA] Only parsed {len(rows)} rows; keeping existing {out_path}.")
        return

    df_hca = clean_string_columns(pd.DataFrame(rows))
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    df_hca.to_csv(out_path, index=False)
    print(f"[HCA] Saved {len(df_hca)} rows to {out_path} (D1 avg HCA: {df_hca['HCA'].mean():.2f} pts)")


if __name__ == "__main__":
    scrape_and_save_to_csv()
    scrape_hca_to_csv()