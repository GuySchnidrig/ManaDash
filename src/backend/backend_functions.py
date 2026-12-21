import pandas as pd
import os
import seaborn as sns
import matplotlib.colors as mcolors

# This file lives at src/backend/backend_functions.py, so go up three levels to reach repo root
ROOT_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATA_DIR = os.path.join(ROOT_DIR, 'data')

# Global variable to store loaded data
_loaded_data = {}


def load_all_csv_data():
    """Load all CSV files from the data directory into memory at startup"""
    global _loaded_data

    if not os.path.exists(DATA_DIR):
        print(f"Data directory not found: {DATA_DIR}")
        return

    csv_files = [f for f in os.listdir(DATA_DIR) if f.endswith('.csv')]

    if not csv_files:
        print(f"No CSV files found in {DATA_DIR}")
        return

    print(f"Found {len(csv_files)} CSV files in {DATA_DIR}")

    for csv_file in csv_files:
        file_path = os.path.join(DATA_DIR, csv_file)
        key = csv_file.replace('.csv', '')
        try:
            _loaded_data[key] = pd.read_csv(file_path)
            print(f"Loaded {csv_file} ({len(_loaded_data[key])} rows)")
        except Exception as e:
            print(f"Error loading {csv_file}: {e}")
            _loaded_data[key] = pd.DataFrame()


def get_data(table_name):
    """Get data for a specific table"""
    return _loaded_data.get(table_name, pd.DataFrame())


# Vintage


def get_vintage_standings():
    """Get standings data"""
    return get_data('standings')


def get_season_ranking():
    """Ranking of the current season (season_ranking.csv from ManaCore)"""
    return get_data('season_ranking')


def get_vintage_decks():
    """Drafted decks, one row per (deck, card)"""
    return get_data('drafted_decks')


def get_vs_player_game_and_match_winrate():
    """Head-to-head win rate data"""
    return get_data('vs_player_game_and_match_winrate')


def get_power_pieces_by_player():
    """Power pieces drafted per player, per season plus a Season-All roll-up"""
    return get_data('power_pieces_by_player')


def get_player_archetype_winrates():
    """Player win rates by archetype"""
    return get_data('player_archetype_winrates')


def get_player_decktype_winrates():
    """Player win rates by decktype"""
    return get_data('player_decktype_winrates')


def get_combined_winrates_per_season():
    """Combined card win rates per season"""
    return get_data('combined_winrates_per_season')


def get_vintage_players():
    """Get unique players from standings"""
    decks_df = get_data('standings')
    if decks_df.empty:
        return pd.DataFrame()

    players = decks_df[['player', 'player_id']].drop_duplicates().reset_index(drop=True)
    return players


def get_decks_with_standings():
    """Get decks merged with standings and draft info"""
    decks_df = get_data('drafted_decks')
    standings_df = get_data('standings')
    drafts_df = get_data('drafts')

    if decks_df.empty or standings_df.empty or drafts_df.empty:
        return pd.DataFrame()

    merged = decks_df.merge(
        standings_df,
        on=['draft_id', 'player', 'player_id', 'season_id'],
        how='inner'
    ).merge(
        drafts_df[['draft_id', 'timestamp']],  # dropped season_id — already present from standings merge
        on='draft_id',
        how='left'
    )

    if 'timestamp' in merged.columns:
        merged = merged.rename(columns={'timestamp': 'date'})

    return merged


def get_player_elo():
    """ELO data"""
    return get_data('elo_development')


def card_image_src(names, ids=None):
    """Image URL per card for the card previews.

    Uses data/card_metadata.csv (written by src.backend.card_images; prefers a
    locally mirrored image) when it exists. Cards it does not cover fall back to
    Scryfall's image redirect for the card's Scryfall id, if one is given.
    Returns a list aligned with `names`; None where no image is known.
    """
    names = pd.Series(list(names), dtype=object)
    src = pd.Series([None] * len(names), dtype=object)
    path = os.path.join(DATA_DIR, "card_metadata.csv")
    if os.path.exists(path):
        meta = pd.read_csv(path)
        url = meta["image_url"]
        if "local_path" in meta.columns:
            # Use the mirrored copy only if the file is really there, so a
            # checkout without downloaded images still falls back to the CDN.
            local = meta["local_path"].astype(object).fillna("").astype(str).str.strip()
            present = local.map(
                lambda p: p != "" and os.path.exists(os.path.join(ROOT_DIR, "website", p))
            )
            url = url.where(~present, local)
        lookup = dict(zip(meta["card_name"], url))
        src = names.map(lookup).astype(object)
    if ids is not None:
        ids = pd.Series(list(ids), dtype=object)
        api = ids.map(lambda i: f"https://api.scryfall.com/cards/{i}?format=image&version=normal"
                      if isinstance(i, str) and i else None)
        src = src.where(src.notna(), api)
    return [None if pd.isna(x) else x for x in src]


def initialize_data():
    """Call this once at build time (e.g. top of a shared Quarto setup chunk)"""
    load_all_csv_data()


def _make_color_map(series):
    """Build a {value: hex_color} map from a pandas Series using an HLS palette."""
    unique_vals = series.dropna().unique()
    palette = sns.color_palette("hls", len(unique_vals), desat=0.85)
    hex_colors = [mcolors.to_hex(c) for c in palette]
    return dict(zip(unique_vals, hex_colors))


def get_color_maps():
    """
    Build player/archetype/decktype color maps from the loaded data.
    Call this AFTER initialize_data(), so vintage_players_df/vintage_decks_df
    are populated. Returns a tuple: (player_color_map, archetype_color_map, decktype_color_map)

    Usage in a .qmd setup chunk:
        initialize_data()
        player_color_map, archetype_color_map, decktype_color_map = get_color_maps()
    """
    vintage_players_df = get_vintage_players()
    vintage_decks_df = get_vintage_decks()

    player_color_map = _make_color_map(vintage_players_df['player'])
    archetype_color_map = _make_color_map(vintage_decks_df['archetype'])
    decktype_color_map = _make_color_map(vintage_decks_df['decktype'])

    return player_color_map, archetype_color_map, decktype_color_map


def add_season_draft_labels(df, season_col='season_id', draft_col='draft_id'):
    """
    Adds numeric season, draft count within season, and season-draft labels to a dataframe.
    """
    df = df.copy()

    df['season_num'] = df[season_col].astype(str).str.extract(r'(\d+)').astype(int)

    unique_drafts = (
        df[['season_num', draft_col]]
        .drop_duplicates()
        .sort_values(['season_num', draft_col])
        .reset_index(drop=True)
    )

    unique_drafts['d_in_season'] = unique_drafts.groupby('season_num').cumcount() + 1

    df = df.merge(
        unique_drafts[['season_num', draft_col, 'd_in_season']],
        on=['season_num', draft_col],
        how='left'
    )

    df['season_draft_label'] = df.apply(
        lambda row: f"S{row['season_num']}D{row['d_in_season']}", axis=1
    )

    return df
