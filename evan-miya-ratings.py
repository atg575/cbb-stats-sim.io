import pandas as pd
import time
import os
import re
from playwright.sync_api import sync_playwright

def clean_dataframe(df):
    """Cleans sort arrows from headers and removes injury artifacts and W-L records from Team names."""
    if df.empty:
        return df

    # 1. Clean column headers (e.g., 'Net Rating\n▼' -> 'Net Rating')
    df.columns = [
        re.sub(r'\s+', ' ', re.sub(r'[▼▲]', '', str(c))).strip()
        for c in df.columns
    ]

    if 'Team' not in df.columns:
        return df

    # 2. Remove repeating header rows if any exist
    df = df[df['Team'].astype(str).str.strip().str.lower() != 'team'].reset_index(drop=True)

    # 3. Standardize dashes BEFORE removing non-ASCII characters (emojis like 🤕)
    team = (
        df['Team']
        .astype(str)
        .str.replace('—', '-', regex=False)
        .str.replace('–', '-', regex=False)
        .str.replace(r'[^\x00-\x7F]+', '', regex=True)
        .str.replace(r'\s+', ' ', regex=True)
        .str.strip()
    )

    # 4. Strip trailing W-L record appended to the team name (e.g., 'Illinois7-1', 'Miami (Fla.) 7-2')
    team = team.str.replace(r'\s*\(?\d{1,2}-\d{1,2}\)?$', '', regex=True).str.strip()

    df['Team'] = team
    return df

def force_numeric_columns(df):
    """Converts all stat columns from strings to true numbers."""
    if df.empty:
        return df

    # Columns that should remain text (Team name, Conference, Win-Loss record)
    text_cols = ['team', 'conf', 'conference', 'rec', 'record', 'w-l']

    for col in df.columns:
        if not any(t in str(col).lower() for t in text_cols):
            cleaned = (
                df[col]
                .astype(str)
                .str.replace('+', '', regex=False)
                .str.replace(',', '', regex=False)
                .str.strip()
            )
            df[col] = pd.to_numeric(cleaned, errors='coerce').fillna(0)

    return df

REG_CORE_COLS = [
    "Rank", "Team", "Conf", "O-Rate", "D-Rate", "Net Rating",
    "Opponent Tilt", "Pace Tilt", "Off Rank", "Def Rank", "True Tempo",
    "Tempo Rank", "Injury Rank", "Home Rank",
]

INJ_CORE_COLS = [
    "Rank", "Rank With Injuries", "Team", "Conf", "O-Rate", "D-Rate", "Net Rating",
    "Opponent Tilt", "Pace Tilt", "Off Rank", "Def Rank", "True Tempo",
    "Tempo Rank", "Home Rank",
]

def enforce_column_schema(df, core_cols, label):
    """Locks core EvanMiya columns into stable positions and pushes extra/new columns to the end."""
    if df.empty:
        return df

    missing = [c for c in core_cols if c not in df.columns]
    if missing:
        raise ValueError(
            f"[{label}] EvanMiya columns changed! Missing {missing}. Found: {list(df.columns)}"
        )

    extras = [c for c in df.columns if c not in core_cols]
    df = df[core_cols + extras]

    t_min, t_max = df["True Tempo"].min(), df["True Tempo"].max()
    if not (55 <= t_min <= 85 and 55 <= t_max <= 85):
        raise ValueError(
            f"[{label}] Unexpected True Tempo range ({t_min}..{t_max}) — check column mapping!"
        )
    return df

def extract_grid_data(page):
    script = """
    () => {
        let data = [];
        let rows = Array.from(document.querySelectorAll('[role="row"], .rt-tr, tr'));

        if (rows.length === 0) return [];

        rows.forEach(row => {
            let cols = Array.from(row.querySelectorAll('[role="columnheader"], [role="cell"], .rt-td, .rt-th, td, th'));
            if (cols.length > 0) {
                data.push(cols.map(col => col.innerText.trim()));
            }
        });
        return data;
    }
    """
    raw_data = page.evaluate(script)
    if not raw_data:
        return pd.DataFrame()

    headers = raw_data[0]
    rows = raw_data[1:]
    return pd.DataFrame(rows, columns=headers)

def get_evanmiya_data_persistent():
    with sync_playwright() as p:
        user_data_dir = os.path.join(os.getcwd(), "playwright_profile")

        browser = p.chromium.launch_persistent_context(
            user_data_dir=user_data_dir,
            headless=True
        )

        page = browser.pages[0]

        print("Loading EvanMiya Team Ratings...")
        page.goto("https://evanmiya.com/team-ratings")

        print("Waiting for data to render...")
        page.wait_for_selector("text=Rank", timeout=15000)

        print("Expanding table to show 1000 rows...")
        try:
            page.locator("select").filter(has_text="1000").select_option("1000")
            print("Waiting for 1000 rows to load...")
            time.sleep(3)
        except Exception:
            print("Could not auto-select 1000 rows. It may already be expanded or requires manual clicking.")

        print("Extracting Regular Ratings...")
        regular_df = extract_grid_data(page)
        regular_df = clean_dataframe(regular_df)
        regular_df = force_numeric_columns(regular_df)
        regular_df = enforce_column_schema(regular_df, REG_CORE_COLS, "regular")

        print("Switching to Injured Ratings...")
        try:
            dropdown_container = page.get_by_text("Include Current Injuries?").locator("xpath=..")
            dropdown_container.get_by_text("No").click()
            time.sleep(1)
            page.get_by_text("Yes", exact=True).click()

            print("Waiting for injured data to load...")
            time.sleep(5)

            injured_df = extract_grid_data(page)
            injured_df = clean_dataframe(injured_df)
            injured_df = force_numeric_columns(injured_df)
            injured_df = enforce_column_schema(injured_df, INJ_CORE_COLS, "injured")
        except Exception as e:
            print(f"Could not switch to injured ratings: {e}")
            injured_df = pd.DataFrame()

        browser.close()
        return regular_df, injured_df

if __name__ == "__main__":
    reg_df, inj_df = get_evanmiya_data_persistent()
    if reg_df.empty:
        print("Failed to extract data.")
    else:
        os.makedirs("data/raw", exist_ok=True)
        reg_df.to_csv("data/raw/evanmiya_reg.csv", index=False)
        if not inj_df.empty:
            inj_df.to_csv("data/raw/evanmiya_inj.csv", index=False)
        print(f"Extraction complete! Saved {len(reg_df)} regular rows and {len(inj_df)} injured rows to data/raw/.")