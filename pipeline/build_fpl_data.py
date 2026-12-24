"""Build-time 100% Live Fantasy Premier League data engine for FPL Spatial.

Fetches strictly from official public FPL API endpoints (stdlib urllib only):
  - https://fantasy.premierleague.com/api/bootstrap-static/
  - https://fantasy.premierleague.com/api/fixtures/?future=1
  - https://fantasy.premierleague.com/api/fixtures/?future=0
  - https://fantasy.premierleague.com/api/event/{gw}/live/ (last 6 finished GWs)

Outputs atomically to ``web/data/fpl_live.json``.
After a successful atomic write, cleans up legacy StatsBomb / Football Twin files.
Zero fabricated pitch coordinates or flank splits — 100% honest FPL telemetry.

Usage:
  python pipeline/build_fpl_data.py
  python pipeline/build_fpl_data.py --min-minutes 90
"""

from __future__ import annotations

import argparse
import json
import math
import re
import sys
import time
import urllib.error
import urllib.request
import warnings
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from sklearn.decomposition import PCA
from sklearn.neighbors import NearestNeighbors
from sklearn.preprocessing import StandardScaler

try:
    from pipeline.press_model import build_press_room
except ImportError:
    from press_model import build_press_room

warnings.filterwarnings("ignore", category=FutureWarning)
warnings.filterwarnings("ignore", category=UserWarning, module="umap")

ROOT = Path(__file__).resolve().parent.parent
OUT_PATH = ROOT / "web" / "data" / "fpl_live.json"

FPL_BASE = "https://fantasy.premierleague.com/api"
BOOTSTRAP_URL = f"{FPL_BASE}/bootstrap-static/"
FIXTURES_FUTURE_URL = f"{FPL_BASE}/fixtures/?future=1"
FIXTURES_PAST_URL = f"{FPL_BASE}/fixtures/?future=0"
USER_AGENT = "FPL-Spatial-Builder/1.0 (+https://github.com/omarabdelrahman19/football-twin)"

POS_MAP: dict[int, str] = {1: "GKP", 2: "DEF", 3: "MID", 4: "FWD"}
POS_ORDER: list[str] = ["GKP", "DEF", "MID", "FWD"]

FPL_METRICS: list[dict] = [
    {"key": "goals_p90", "label": "Goals/90", "short_label": "Goals", "category": "Attacking Threat", "decimals": 2, "invert": False},
    {"key": "xg_p90", "label": "xG/90", "short_label": "xG", "category": "Attacking Threat", "decimals": 2, "invert": False},
    {"key": "threat_p90", "label": "Threat/90", "short_label": "Threat", "category": "Attacking Threat", "decimals": 1, "invert": False},
    {"key": "assists_p90", "label": "Assists/90", "short_label": "Assists", "category": "Creativity", "decimals": 2, "invert": False},
    {"key": "xa_p90", "label": "xA/90", "short_label": "xA", "category": "Creativity", "decimals": 2, "invert": False},
    {"key": "creativity_p90", "label": "Creativity/90", "short_label": "Creativity", "category": "Creativity", "decimals": 1, "invert": False},
    {"key": "form", "label": "Form", "short_label": "Form", "category": "FPL Value & Form", "decimals": 1, "invert": False},
    {"key": "ppg", "label": "Points/Game", "short_label": "PPG", "category": "FPL Value & Form", "decimals": 1, "invert": False},
    {"key": "value_season", "label": "Pts / Price", "short_label": "Value", "category": "FPL Value & Form", "decimals": 1, "invert": False},
    {"key": "bps_p90", "label": "BPS/90", "short_label": "BPS", "category": "Fixture & Solidity", "decimals": 1, "invert": False},
    {"key": "clean_sheets_p90", "label": "Clean Sheets/90", "short_label": "CS/90", "category": "Fixture & Solidity", "decimals": 2, "invert": False},
    {"key": "xgc_p90", "label": "xGC/90 (lower better)", "short_label": "xGC", "category": "Fixture & Solidity", "decimals": 2, "invert": True},
]

METRIC_KEYS = [m["key"] for m in FPL_METRICS]
_CTRL_RE = re.compile(r"[\x00-\x1f\x7f]+")

# Legacy StatsBomb / Football Twin files to remove after successful write
LEGACY_FILES = [
    ROOT / "web" / "data" / "players_scouting.json",
    ROOT / "web" / "data" / "pl_live_scouting.json",
    ROOT / "web" / "tactical_search.js",
    ROOT / "pipeline" / "fetch_data.py",
    ROOT / "pipeline" / "build_profiles.py",
    ROOT / "pipeline" / "compute_twins.py",
    ROOT / "pipeline" / "enrich_pl.py",
    ROOT / "pipeline" / "build_pl_live.py",
]


def log(msg: str) -> None:
    print(f"[fpl_spatial] {msg}", flush=True)


def _sf(val: object, default: float = 0.0) -> float:
    try:
        n = float(val)  # type: ignore[arg-type]
        return n if math.isfinite(n) else default
    except (TypeError, ValueError):
        return default


def _si(val: object, default: int = 0) -> int:
    try:
        n = float(val)  # type: ignore[arg-type]
        return int(n) if math.isfinite(n) else default
    except (TypeError, ValueError):
        return default


def _clean_text(val: object, max_len: int = 240) -> str:
    txt = _CTRL_RE.sub(" ", str(val or "")).strip()
    return txt[:max_len]


def _extract_photo_code(val: object) -> str | None:
    code = _si(val, 0)
    return str(code) if code > 0 else None


def _opt_order(val: object) -> int | None:
    if val is None or val == "":
        return None
    n = _si(val, 0)
    return n if n > 0 else None


def _fetch_json(url: str, timeout: int = 10) -> object | None:
    req = urllib.request.Request(
        url,
        headers={"User-Agent": USER_AGENT, "Accept": "application/json"},
        method="GET",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
        return json.loads(raw)
    except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError, ValueError) as exc:
        log(f"WARNING: failed fetching {url} ({exc})")
        return None


def _percentile_0_99(ref: np.ndarray, val: float, invert: bool = False) -> int:
    n = len(ref)
    if n == 0:
        return 50
    if invert:
        lt = int(np.sum(ref > val))
        eq = int(np.sum(ref == val))
    else:
        lt = int(np.sum(ref < val))
        eq = int(np.sum(ref == val))
    return int(np.clip(np.floor(((lt + 0.5 * eq) / n) * 100.0), 0, 99))


def _compute_pillars(pos: str, pcts: dict[str, int], extra_pcts: dict[str, int]) -> dict[str, int]:
    if pos == "GKP":
        atk = int(np.clip(round(extra_pcts.get("saves_p90", 50) * 0.75 + pcts["bps_p90"] * 0.25), 0, 99))
        cre = int(np.clip(round(extra_pcts.get("saves_p90", 50) * 0.55 + pcts["clean_sheets_p90"] * 0.45), 0, 99))
        vf = int(np.clip(round((pcts["form"] + pcts["ppg"] + pcts["value_season"]) / 3.0), 0, 99))
        sol = int(np.clip(round((pcts["clean_sheets_p90"] + pcts["xgc_p90"] + pcts["bps_p90"] + extra_pcts.get("fdr_ease", 50)) / 4.0), 0, 99))
    else:
        atk = int(np.clip(round((pcts["goals_p90"] + pcts["xg_p90"] + pcts["threat_p90"]) / 3.0), 0, 99))
        cre = int(np.clip(round((pcts["assists_p90"] + pcts["xa_p90"] + pcts["creativity_p90"]) / 3.0), 0, 99))
        vf = int(np.clip(round((pcts["form"] + pcts["ppg"] + pcts["value_season"]) / 3.0), 0, 99))
        sol = int(np.clip(round((pcts["bps_p90"] + pcts["clean_sheets_p90"] + pcts["xgc_p90"] + extra_pcts.get("fdr_ease", 50)) / 4.0), 0, 99))
    return {
        "attacking_threat": atk,
        "creativity_index": cre,
        "value_form_index": vf,
        "fixture_solidity_index": sol,
    }


def _assign_role_tag(p: dict) -> str:
    pos = p["pos"]
    price = p["price"]
    tsb = p["tsb"]
    form = p["form"]
    pen = p["pen_order"]
    cor = p["corner_order"]
    fk = p["fk_order"]
    pcts = p["percentiles"]
    pil = p["pillars"]

    if pos == "GKP":
        if p["extra_pcts"].get("saves_p90", 0) >= 75:
            return "Save-Point Keeper"
        if pcts["clean_sheets_p90"] >= 75:
            return "Clean-Sheet Keeper"
        if price <= 4.5 and p["value_season"] >= 10:
            return "Budget Enabler GK"
        return "Shot-Stopper GK"

    if pen == 1 and price >= 7.5 and (pil["attacking_threat"] >= 72 or form >= 5.0):
        return "Premium Captaincy Pick"
    if tsb < 10.0 and form >= 4.5 and (pil["attacking_threat"] >= 65 or pil["creativity_index"] >= 65):
        return "Budget Differential" if price <= 7.0 else "Differential Gem"
    if (cor == 1 or fk == 1) and pil["creativity_index"] >= 65:
        return "Set-Piece Creator"
    if pcts["bps_p90"] >= 80 and pil["value_form_index"] >= 68:
        return "Bonus Magnet"
    if pos == "FWD":
        return "Clinical Striker" if pil["attacking_threat"] >= 70 else "Forward Target"
    if pos == "DEF":
        if pil["creativity_index"] >= 72:
            return "Attacking Fullback"
        if pil["fixture_solidity_index"] >= 72:
            return "Shutdown Defender"
        return "All-Round Defender"
    # MID
    if pil["attacking_threat"] >= 72:
        return "Goal-Threat Mid"
    if pil["creativity_index"] >= 72:
        return "Creative Talisman"
    return "Midfield Engine"


def _compute_umap(Z: np.ndarray) -> tuple[np.ndarray, str]:
    n = Z.shape[0]
    if n < 5:
        return np.zeros((n, 2), dtype=np.float64), "trivial"
    method = "umap"
    try:
        import umap  # noqa: PLC0415

        reducer = umap.UMAP(
            n_components=2,
            n_neighbors=min(15, max(3, n - 1)),
            min_dist=0.18,
            metric="cosine",
            random_state=42,
        )
        coords = np.asarray(reducer.fit_transform(Z), dtype=np.float64)
    except Exception as exc:
        log(f"WARNING: UMAP failed ({exc}); falling back to 2D PCA.")
        method = "pca"
        coords = np.asarray(PCA(n_components=2, random_state=42).fit_transform(Z), dtype=np.float64)

    shifted = coords - np.mean(coords, axis=0, keepdims=True)
    max_abs = float(np.max(np.abs(shifted))) if shifted.size else 1.0
    if max_abs > 1e-9:
        shifted = (shifted / max_abs) * 0.96
    return shifted, method


def _build_team_vulnerabilities(
    teams_by_id: dict[int, tuple[str, str]],
    elem_meta: dict[int, tuple[int, str]],
    past_fixtures: list[dict],
    live_by_gw: dict[int, dict[int, dict]],
    finished_gws: list[int],
) -> tuple[dict[str, dict], list[dict]]:
    """Aggregate opposing player goals, xG, xGI conceded by each club across finished GWs."""
    stats: dict[int, dict] = {
        tid: {
            "matches": 0,
            "total_xgc": 0.0,
            "total_gc": 0,
            "vs_fwd": {"xg": 0.0, "xgi": 0.0, "g": 0},
            "vs_mid": {"xg": 0.0, "xgi": 0.0, "g": 0},
            "vs_def": {"xg": 0.0, "xgi": 0.0, "g": 0},
        }
        for tid in teams_by_id
    }

    gw_set = set(finished_gws)
    for fx in past_fixtures:
        if not isinstance(fx, dict) or not fx.get("finished"):
            continue
        ev = _si(fx.get("event"), 0)
        if ev not in gw_set or ev not in live_by_gw:
            continue
        th = _si(fx.get("team_h"), -1)
        ta = _si(fx.get("team_a"), -1)
        if th not in stats or ta not in stats:
            continue

        stats[th]["matches"] += 1
        stats[ta]["matches"] += 1
        stats[th]["total_gc"] += _si(fx.get("team_a_score"), 0)
        stats[ta]["total_gc"] += _si(fx.get("team_h_score"), 0)

        gw_elems = live_by_gw[ev]
        for eid, st in gw_elems.items():
            em = elem_meta.get(eid)
            if not em:
                continue
            p_team, p_pos = em
            if p_pos not in ("FWD", "MID", "DEF"):
                continue
            if _si(st.get("minutes"), 0) <= 0:
                continue
            if p_team == th:
                opp_id = ta
            elif p_team == ta:
                opp_id = th
            else:
                continue
            xg = _sf(st.get("expected_goals"), 0.0)
            xgi = _sf(st.get("expected_goal_involvements"), 0.0)
            g = _si(st.get("goals_scored"), 0)
            bucket = f"vs_{p_pos.lower()}"
            stats[opp_id][bucket]["xg"] += xg
            stats[opp_id][bucket]["xgi"] += xgi
            stats[opp_id][bucket]["g"] += g
            stats[opp_id]["total_xgc"] += xg

    rows: list[dict] = []
    for tid, (tname, tshort) in teams_by_id.items():
        s = stats[tid]
        m = max(1, s["matches"])
        row = {
            "team_id": tid,
            "club": tname,
            "club_short": tshort,
            "matches": s["matches"],
            "overall_xgc_per_match": round(s["total_xgc"] / m, 2),
            "overall_gc_per_match": round(s["total_gc"] / m, 2),
            "vs_fwd": {
                "xg_pm": round(s["vs_fwd"]["xg"] / m, 2),
                "xgi_pm": round(s["vs_fwd"]["xgi"] / m, 2),
                "g_pm": round(s["vs_fwd"]["g"] / m, 2),
                "g_total": s["vs_fwd"]["g"],
            },
            "vs_mid": {
                "xg_pm": round(s["vs_mid"]["xg"] / m, 2),
                "xgi_pm": round(s["vs_mid"]["xgi"] / m, 2),
                "g_pm": round(s["vs_mid"]["g"] / m, 2),
                "g_total": s["vs_mid"]["g"],
            },
            "vs_def": {
                "xg_pm": round(s["vs_def"]["xg"] / m, 2),
                "xgi_pm": round(s["vs_def"]["xgi"] / m, 2),
                "g_pm": round(s["vs_def"]["g"] / m, 2),
                "g_total": s["vs_def"]["g"],
            },
        }
        rows.append(row)

    # Rank 1 = weakest (concedes most xGI per match), 20 = strongest
    for bkey, rkey in (("vs_fwd", "rank"), ("vs_mid", "rank"), ("vs_def", "rank")):
        ordered = sorted(rows, key=lambda r: (-r[bkey]["xgi_pm"], -r[bkey]["xg_pm"], -r[bkey]["g_pm"]))
        for idx, r in enumerate(ordered, start=1):
            r[bkey][rkey] = idx

    overall_ord = sorted(rows, key=lambda r: (-r["overall_xgc_per_match"], -r["overall_gc_per_match"]))
    for idx, r in enumerate(overall_ord, start=1):
        r["overall_rank"] = idx

    for r in rows:
        weak_opts = [
            ("vs FWD (Center)", r["vs_fwd"]["rank"]),
            ("vs MID (Wide/AM)", r["vs_mid"]["rank"]),
            ("vs DEF (Set-Pieces)", r["vs_def"]["rank"]),
        ]
        weak_opts.sort(key=lambda pair: pair[1])
        r["primary_weakness"] = weak_opts[0][0]

    by_short = {r["club_short"]: r for r in rows}
    weakest_sorted = sorted(rows, key=lambda r: r["overall_rank"])
    return by_short, weakest_sorted


def _build_captaincy(
    players: list[dict],
    current_gw: int,
    next_gw: int,
    vuln_by_short: dict[str, dict],
    future_by_team_gw: dict[int, dict[int, list[dict]]],
    team_id_by_short: dict[str, int],
    diag_raw: list[dict] | None = None,
) -> tuple[dict, list[dict], list[dict]]:
    """Multiplicative Projected Expected Points (xP) captaincy engine using official FPL scoring rules."""
    lt_gws = [next_gw + offset for offset in range(5)]
    empty_lt = {"gws": lt_gws, "top_5gw_holders": [], "gw_best_matrix": [], "best_rotation_pairs": []}
    empty_tm = {"vs_fwd": [], "vs_mid": [], "vs_set_piece": []}

    diag_entries: list[dict] = [dict(d) for d in (diag_raw or [])]
    diag_by_id: dict[int, dict] = {int(d["id"]): d for d in diag_entries}
    player_by_id: dict[int, dict] = {int(p["id"]): p for p in players}

    cands: list[tuple[dict, float]] = []
    cand_ids: set[int] = set()
    for p in players:
        pid = int(p["id"])
        pos = p["pos"]
        status = p["status"]
        cop = p["chance_of_playing"]
        l5_avg = float(p["l5_avg_min"])
        l2_avg = float(p.get("l2_avg_min", l5_avg))

        d_entry = diag_by_id.get(pid)
        if pos == "GKP":
            if d_entry is not None and not d_entry.get("excluded_reason"):
                d_entry["excluded_reason"] = "position GKP excluded"
            continue

        if status == "a":
            base_min = max(l5_avg, l2_avg)
        elif status == "d":
            cop_val = float(cop) if cop is not None else 75.0
            base_min = l5_avg * (cop_val / 100.0)
        else:
            base_min = 0.0
        xmin = round(float(np.clip(base_min, 0.0, 90.0)), 1)

        if d_entry is not None:
            d_entry["xmin"] = xmin

        if status not in ("a", "d"):
            if d_entry is not None and not d_entry.get("excluded_reason"):
                d_entry["excluded_reason"] = f"status={status} (unavailable)"
            continue
        if cop is not None and cop < 75:
            if d_entry is not None and not d_entry.get("excluded_reason"):
                d_entry["excluded_reason"] = f"chance_of_playing={cop}% (<75%)"
            continue
        if xmin < 35.0:
            if d_entry is not None and not d_entry.get("excluded_reason"):
                d_entry["excluded_reason"] = f"xMin {xmin:.1f} < 35.0"
            continue
        if p["minutes"] < 60 and float(p.get("ep_next", 0.0)) < 3.0:
            if d_entry is not None and not d_entry.get("excluded_reason"):
                d_entry["excluded_reason"] = f"minutes ({p['minutes']}) < 60 and ep_next < 3.0"
            continue

        cands.append((p, xmin))
        cand_ids.add(pid)

    for d in diag_entries:
        if d.get("excluded_reason"):
            continue
        did = int(d["id"])
        if did not in player_by_id:
            d["excluded_reason"] = f"minutes ({d['minutes']}) < min_minutes"
        elif did not in cand_ids:
            d["excluded_reason"] = "ineligible"

    if not cands:
        return {
            "gw": next_gw,
            "top_picks": [],
            "differential_picks": [],
            "target_matchups": empty_tm,
            "long_term": empty_lt,
        }, diag_entries, []

    PRIORS: dict[str, tuple[float, float]] = {
        "FWD": (0.28, 0.08),
        "MID": (0.14, 0.12),
        "DEF": (0.04, 0.06),
        "GKP": (0.0, 0.0),
    }
    GOAL_PTS: dict[str, float] = {"FWD": 4.0, "MID": 5.0, "DEF": 6.0, "GKP": 6.0}
    CS_PTS: dict[str, float] = {"FWD": 0.0, "MID": 1.0, "DEF": 4.0, "GKP": 4.0}

    vuln_vals = list(vuln_by_short.values())
    league_season_xgc = max(0.80, float(np.mean([v.get("season_xgc_p90", 1.4) for v in vuln_vals])) if vuln_vals else 1.4)
    league_l6_xgc = max(0.80, float(np.mean([v.get("overall_xgc_per_match", 1.4) for v in vuln_vals])) if vuln_vals else 1.4)
    league_att_xg = max(0.80, float(np.mean([v.get("season_att_xg_pm", 1.35) for v in vuln_vals])) if vuln_vals else 1.35)
    league_avg_pos = {
        k: max(0.25, float(np.mean([v[k]["xgi_pm"] for v in vuln_vals])) if vuln_vals else 0.6)
        for k in ("vs_fwd", "vs_mid", "vs_def")
    }

    def _project_for_gw(
        p: dict,
        xmin: float,
        smooth_xg_p90: float,
        smooth_xa_p90: float,
        gw: int,
    ) -> tuple[float, float, dict, int, int, bool, bool, float, float, float, float]:
        pos = p["pos"]
        tid = team_id_by_short.get(p["club_short"], -1)
        gw_fxs = future_by_team_gw.get(tid, {}).get(gw, [])
        if not gw_fxs:
            gw_fxs = [f for f in p["next_5"] if f["gw"] == gw]
        if not gw_fxs:
            return 0.0, 1.0, {"gw": gw, "opp": "BGW", "home": False, "fdr": 0, "is_dgw": False}, 10, 10, False, True, 0.0, 0.0, 0.0, 0.0

        pos_key = "vs_fwd" if pos == "FWD" else ("vs_mid" if pos == "MID" else ("vs_def" if pos == "DEF" else ""))

        total_match_xp = 0.0
        tot_x_app = 0.0
        tot_x_att = 0.0
        tot_x_cs = 0.0
        tot_x_bps = 0.0
        mults: list[float] = []
        primary_vr = 10
        primary_ovr = 10

        for idx, f_item in enumerate(gw_fxs):
            opp_v = vuln_by_short.get(f_item["opp"])
            if idx == 0:
                primary_ovr = int(opp_v.get("blended_xgc_rank", opp_v.get("overall_rank", 10))) if opp_v else 10
                primary_vr = int(opp_v[pos_key]["rank"]) if (opp_v and pos_key) else primary_ovr

            season_xgc_ratio = (opp_v.get("season_xgc_p90", league_season_xgc) / league_season_xgc) if opp_v else 1.0
            l6_xgc_ratio = (opp_v.get("overall_xgc_per_match", league_l6_xgc) / league_l6_xgc) if opp_v else 1.0
            xgc_mult = float(np.clip(0.65 * season_xgc_ratio + 0.35 * l6_xgc_ratio, 0.72, 1.38))
            venue_mult = 1.05 if f_item["home"] else 0.95

            if pos_key and opp_v:
                pos_ratio = opp_v[pos_key]["xgi_pm"] / league_avg_pos[pos_key]
                pos_adj = float(np.clip(1.0 + (pos_ratio - 1.0) * 0.20, 0.90, 1.12))
            else:
                pos_adj = 1.0

            opp_mult = float(np.clip(xgc_mult * venue_mult * pos_adj, 0.70, 1.50))
            if (not f_item["home"]) and int(f_item["fdr"]) >= 3:
                opp_mult = min(opp_mult, 1.20)
            mults.append(opp_mult)

            own_v = vuln_by_short.get(p["club_short"])
            team_xg_pm = float(own_v.get("season_att_xg_pm", league_att_xg)) if own_v else league_att_xg
            team_att_mult = float(np.clip((team_xg_pm / league_att_xg) ** 0.25, 0.92, 1.08))

            x_app = 2.0 * min(1.0, xmin / 65.0)
            x_attack = ((smooth_xg_p90 * GOAL_PTS[pos]) + (smooth_xa_p90 * 3.0)) * opp_mult * team_att_mult * (xmin / 90.0)
            x_pen_rel = (0.25 * (xmin / 90.0)) if p["pen_order"] == 1 else 0.0

            opp_xg_per_match = float(
                np.clip(opp_v.get("season_att_xg_pm", league_att_xg) if opp_v else league_att_xg, 0.80, 2.40)
            )
            opp_venue_factor = 0.92 if f_item["home"] else 1.08
            cs_prob = math.exp(-opp_xg_per_match * opp_venue_factor)
            x_cs = cs_prob * CS_PTS[pos] * min(1.0, xmin / 65.0)
            x_bps = min(1.6, 0.18 * x_attack + (cs_prob * 0.45 if pos in ("GKP", "DEF") else 0.0))

            match_xp = x_app + x_attack + x_pen_rel + x_cs + x_bps
            total_match_xp += match_xp
            tot_x_app += x_app
            tot_x_att += x_attack
            tot_x_cs += x_cs
            tot_x_bps += x_bps

        is_dgw = len(gw_fxs) >= 2
        total_match_xp = round(total_match_xp, 2)
        avg_mult = round(sum(mults) / len(mults), 2)
        if is_dgw:
            summary_fx = {
                "gw": gw,
                "opp": "/".join(f["opp"] for f in gw_fxs[:2]),
                "home": any(f["home"] for f in gw_fxs),
                "fdr": int(round(sum(int(f["fdr"]) for f in gw_fxs) / len(gw_fxs))),
                "is_dgw": True,
            }
        else:
            f0 = gw_fxs[0]
            summary_fx = {
                "gw": gw,
                "opp": f0["opp"],
                "home": bool(f0["home"]),
                "fdr": int(f0["fdr"]),
                "is_dgw": False,
            }
        return (
            total_match_xp, avg_mult, summary_fx, primary_ovr, primary_vr, is_dgw, False,
            round(tot_x_app, 2), round(tot_x_att, 2), round(tot_x_cs, 2), round(tot_x_bps, 2),
        )

    lt_entries: list[dict] = []
    all_scored: list[dict] = []
    attacker_scored: list[dict] = []
    breakdown_by_id: dict[int, dict] = {}

    for p, xmin in cands:
        pid = int(p["id"])
        pos = p["pos"]
        ep_next_val = float(p.get("ep_next", 0.0))

        # Non-linear small-sample shrinkage keeps >=900m starters at 1.00 while heavily shrinking outliers
        reliability = min(1.0, (p["minutes"] / 900.0) ** 1.4)
        prior_xg, prior_xa = PRIORS[pos]
        smooth_season_xg_p90 = reliability * (0.85 * p["stats"]["xg_p90"] + 0.15 * p["stats"]["goals_p90"]) + (1.0 - reliability) * prior_xg
        smooth_season_xa_p90 = reliability * (0.85 * p["stats"]["xa_p90"] + 0.15 * p["stats"]["assists_p90"]) + (1.0 - reliability) * prior_xa

        # Blend 25% Recent Underlying Form (L5 pure xG/xA per 90) / 75% Season Average
        l5_min_total = int(p.get("l5_min_total", 0))
        if l5_min_total >= 90:
            l5_xg_p90 = float(p.get("l5_xg_p90", 0.0))
            l5_xa_p90 = float(p.get("l5_xa_p90", 0.0))
            l5_reliability = min(1.0, l5_min_total / 270.0)
            l5_weight = 0.25 * l5_reliability
            l5_xgi90_val: float | None = round(l5_xg_p90 + l5_xa_p90, 2)
        else:
            l5_xg_p90 = 0.0
            l5_xa_p90 = 0.0
            l5_weight = 0.0
            l5_xgi90_val = None

        final_xg_p90 = (1.0 - l5_weight) * smooth_season_xg_p90 + l5_weight * l5_xg_p90
        final_xa_p90 = (1.0 - l5_weight) * smooth_season_xa_p90 + l5_weight * l5_xa_p90
        is_attacker_cap = (pos in ("FWD", "MID")) and ((final_xg_p90 + final_xa_p90) >= 0.25)

        gw_scores: list[dict] = []
        next_gw_data = None
        for gw in lt_gws:
            (
                raw_match_xp, gw_mult, s_fx, ovr_r, vr_r, is_dgw, is_bgw,
                tot_x_app, tot_x_att, tot_x_cs, tot_x_bps,
            ) = _project_for_gw(p, xmin, final_xg_p90, final_xa_p90, gw)
            if is_bgw:
                gw_xp = 0.0
            else:
                gw_xp = round(raw_match_xp, 2)
            gw_scores.append({
                "gw": gw,
                "opp": s_fx["opp"],
                "home": bool(s_fx["home"]),
                "fdr": int(s_fx["fdr"]),
                "xp": gw_xp,
                "score": round(min(99.0, gw_xp * 10.0), 1),
                "is_dgw": is_dgw,
                "is_bgw": is_bgw,
            })
            if gw == next_gw:
                next_gw_data = (
                    gw_xp, gw_mult, s_fx, ovr_r, vr_r, is_dgw, is_bgw,
                    tot_x_app, tot_x_att, tot_x_cs, tot_x_bps,
                )

        if is_attacker_cap:
            total_5gw_xp = round(sum(g["xp"] for g in gw_scores), 2)
            avg_xp = round(total_5gw_xp / max(1, len(gw_scores)), 2)
            lt_entries.append({
                "id": pid,
                "name": p["name"],
                "web_name": p["web_name"],
                "club": p["club"],
                "club_short": p["club_short"],
                "pos": pos,
                "photo_code": p["photo_code"],
                "price": p["price"],
                "tsb": p["tsb"],
                "form": p["form"],
                "xgi_p90": p["stats"]["xgi_p90"],
                "pen_order": p["pen_order"],
                "xmin": xmin,
                "total_5gw_xp": total_5gw_xp,
                "avg_xp": avg_xp,
                "avg_5gw": round(min(99.0, avg_xp * 10.0), 1),
                "gw_scores": gw_scores,
            })

        if not next_gw_data or next_gw_data[6]:
            d_entry = diag_by_id.get(pid)
            if d_entry and not d_entry.get("excluded_reason"):
                d_entry["excluded_reason"] = f"BGW in GW {next_gw}"
            continue

        (
            final_xp, opp_mult, fx, primary_ovr, primary_vr, is_dgw, _,
            x_app, x_att, x_cs, x_bps,
        ) = next_gw_data
        captain_rank_score = round(final_xp + 0.18 * x_att, 3)

        ha_char = "H" if fx["home"] else "A"
        opp_short = fx["opp"]
        primary_opp_v = vuln_by_short.get(opp_short.split("/")[0])
        pen_tail = " · PEN #1" if p["pen_order"] == 1 else ""

        reasons: list[str] = [
            f"{final_xp:.2f} xP · {opp_mult:.2f}x Matchup Mult vs {opp_short} ({ha_char})",
            f"{final_xg_p90:.2f} xG/90 · {final_xa_p90:.2f} xA/90{pen_tail} · xMin {xmin:.0f}",
        ]
        if is_dgw:
            reasons.append("Double Gameweek (summed across 2 fixtures)")
        elif primary_opp_v:
            pos_lbl = "FWD" if pos == "FWD" else ("MID" if pos == "MID" else "DEF")
            xgc_bl = primary_opp_v.get("blended_xgc_p90", primary_opp_v["overall_xgc_per_match"])
            reasons.append(f"{opp_short} #{primary_ovr} leaky ({xgc_bl:.2f} xGC/90) · #{primary_vr} vs {pos_lbl}")
        else:
            reasons.append(f"Fixture difficulty FDR {fx['fdr']} · L5 avg {p['l5_avg_min']:.0f}m")

        item = {
            "id": pid,
            "name": p["name"],
            "web_name": p["web_name"],
            "club": p["club"],
            "club_short": p["club_short"],
            "pos": pos,
            "photo_code": p["photo_code"],
            "price": p["price"],
            "tsb": p["tsb"],
            "form": p["form"],
            "xgi_p90": p["stats"]["xgi_p90"],
            "xg_p90": p["stats"]["xg_p90"],
            "pen_order": p["pen_order"],
            "corner_order": p["corner_order"],
            "fk_order": p["fk_order"],
            "l5_avg_min": p["l5_avg_min"],
            "nailed_status": p["nailed_status"],
            "xp": final_xp,
            "score": round(min(99.0, final_xp * 10.0), 1),
            "xmin": xmin,
            "opp_mult": opp_mult,
            "opp": opp_short,
            "home": bool(fx["home"]),
            "fdr": int(fx["fdr"]),
            "opp_xgc_rank": primary_ovr,
            "opp_pos_rank": primary_vr,
            "fixture": fx,
            "reasons": reasons[:3],
        }
        all_scored.append(item)

        breakdown_by_id[pid] = {
            "id": pid,
            "web_name": p["web_name"],
            "club_short": p["club_short"],
            "pos": pos,
            "status": p["status"],
            "minutes": p["minutes"],
            "xmin": xmin,
            "next_gw_opp": opp_short,
            "home": bool(fx["home"]),
            "fdr": int(fx["fdr"]),
            "opp_mult": opp_mult,
            "x_app": x_app,
            "x_att": x_att,
            "x_cs": x_cs,
            "x_bps": x_bps,
            "ep_next": ep_next_val,
            "xp": final_xp,
            "xg_p90": p["stats"]["xg_p90"],
            "xa_p90": p["stats"]["xa_p90"],
            "szn_xgi90": round(p["stats"]["xg_p90"] + p["stats"]["xa_p90"], 2),
            "l5_xgi90": l5_xgi90_val,
            "captain_rank_score": captain_rank_score,
            "smooth_xgi": round(final_xg_p90 + final_xa_p90, 2),
        }

        if is_attacker_cap:
            attacker_scored.append(item)
        else:
            d_entry = diag_by_id.get(pid)
            if d_entry is not None and not d_entry.get("excluded_reason"):
                if pos == "DEF":
                    d_entry["excluded_reason"] = "DEF excluded from top_picks (kept in target_matchups.vs_set_piece)"
                else:
                    d_entry["excluded_reason"] = f"blended xG+xA {final_xg_p90 + final_xa_p90:.2f} < 0.25"

    attacker_scored.sort(key=lambda x: (-breakdown_by_id[int(x["id"])]["captain_rank_score"], -x["xp"], -x["xmin"]))
    ovr_rank_map = {int(x["id"]): idx for idx, x in enumerate(attacker_scored, start=1)}

    for d in diag_entries:
        did = int(d["id"])
        bd = breakdown_by_id.get(did)
        if bd is not None:
            d.update({
                "xmin": bd["xmin"],
                "next_gw_opp": bd["next_gw_opp"],
                "home": bd["home"],
                "fdr": bd["fdr"],
                "opp_mult": bd["opp_mult"],
                "x_app": bd["x_app"],
                "x_att": bd["x_att"],
                "x_cs": bd["x_cs"],
                "x_bps": bd["x_bps"],
                "ep_next": bd["ep_next"],
                "xp": bd["xp"],
                "xg_p90": bd["xg_p90"],
                "xa_p90": bd["xa_p90"],
                "szn_xgi90": bd["szn_xgi90"],
                "l5_xgi90": bd["l5_xgi90"],
            })
            if did in ovr_rank_map:
                d["overall_rank"] = ovr_rank_map[did]
                d["excluded_reason"] = None

    top_picks = attacker_scored[:10]
    differential_picks = [x for x in attacker_scored if x["tsb"] < 15.0][:10]
    top10_breakdown = [
        dict(breakdown_by_id[int(x["id"])], overall_rank=idx)
        for idx, x in enumerate(top_picks, start=1)
    ]

    # Map which opposing clubs play each club in next_gw
    clubs_playing_next_gw: set[str] = set()
    for tid, gw_map in future_by_team_gw.items():
        if gw_map.get(next_gw):
            for short, c_tid in team_id_by_short.items():
                if c_tid == tid:
                    clubs_playing_next_gw.add(short)
                    break

    def _build_matchup_group(pos_bucket: str, matcher_fn) -> list[dict]:
        active_clubs = [v for k, v in vuln_by_short.items() if k in clubs_playing_next_gw]
        if not active_clubs:
            active_clubs = list(vuln_by_short.values())
        leakiest = sorted(
            active_clubs,
            key=lambda v: (int(v[pos_bucket]["rank"]), int(v.get("blended_xgc_rank", v.get("overall_rank", 20)))),
        )[:6]
        out_group: list[dict] = []
        for v in leakiest:
            c_short = v["club_short"]
            opp_attackers = [
                x for x in all_scored
                if c_short in x["opp"].split("/") and matcher_fn(x)
            ]
            opp_attackers.sort(key=lambda x: (-x["xp"], -x["xmin"]))
            c_tid = team_id_by_short.get(c_short, -1)
            c_fxs = future_by_team_gw.get(c_tid, {}).get(next_gw, [])
            opp_club_short = c_fxs[0]["opp"] if c_fxs else (opp_attackers[0]["club_short"] if opp_attackers else "")
            out_group.append({
                "club_short": c_short,
                "club": v["club"],
                "opp_club_short": opp_club_short,
                "season_xgc_p90": v.get("season_xgc_p90", v["overall_xgc_per_match"]),
                "l6_xgc_p90": v["overall_xgc_per_match"],
                "blended_xgc_p90": v.get("blended_xgc_p90", v["overall_xgc_per_match"]),
                "opp_xgc_rank": int(v.get("blended_xgc_rank", v.get("overall_rank", 20))),
                "pos_rank": int(v[pos_bucket]["rank"]),
                "pos_xgi_pm": v[pos_bucket]["xgi_pm"],
                "attackers": [
                    {
                        "id": a["id"],
                        "web_name": a["web_name"],
                        "club_short": a["club_short"],
                        "pos": a["pos"],
                        "price": a["price"],
                        "tsb": a["tsb"],
                        "photo_code": a["photo_code"],
                        "xp": a["xp"],
                        "xmin": a["xmin"],
                        "opp_mult": a["opp_mult"],
                        "home": a["home"],
                        "fdr": a["fdr"],
                        "pen_order": a["pen_order"],
                        "corner_order": a["corner_order"],
                        "fk_order": a["fk_order"],
                    }
                    for a in opp_attackers[:3]
                ],
            })
        return out_group

    target_matchups = {
        "vs_fwd": _build_matchup_group("vs_fwd", lambda x: x["pos"] == "FWD"),
        "vs_mid": _build_matchup_group("vs_mid", lambda x: x["pos"] == "MID"),
        "vs_set_piece": _build_matchup_group(
            "vs_def",
            lambda x: x["corner_order"] == 1 or x["fk_order"] == 1 or x["pos"] == "DEF",
        ),
    }

    lt_entries.sort(key=lambda x: (-x["total_5gw_xp"], -x["xmin"], -x["form"]))
    top_5gw_holders = lt_entries[:10]

    gw_best_matrix: list[dict] = []
    for gi, gw in enumerate(lt_gws):
        ranked_gw = sorted(lt_entries, key=lambda x: (-x["gw_scores"][gi]["xp"], -x["xmin"], -x["form"]))[:3]
        gw_best_matrix.append({
            "gw": gw,
            "picks": [
                {
                    "id": x["id"],
                    "web_name": x["web_name"],
                    "club_short": x["club_short"],
                    "pos": x["pos"],
                    "price": x["price"],
                    "photo_code": x["photo_code"],
                    "opp": x["gw_scores"][gi]["opp"],
                    "home": x["gw_scores"][gi]["home"],
                    "fdr": x["gw_scores"][gi]["fdr"],
                    "xp": x["gw_scores"][gi]["xp"],
                    "score": x["gw_scores"][gi]["score"],
                    "is_dgw": x["gw_scores"][gi]["is_dgw"],
                }
                for x in ranked_gw
            ],
        })

    pool_25 = lt_entries[:25]
    pair_rows: list[dict] = []
    for i in range(len(pool_25)):
        a = pool_25[i]
        for j in range(i + 1, len(pool_25)):
            b = pool_25[j]
            split: list[dict] = []
            tot_xp = 0.0
            a_used = 0
            b_used = 0
            for gi, gw in enumerate(lt_gws):
                ga = a["gw_scores"][gi]
                gb = b["gw_scores"][gi]
                if ga["xp"] >= gb["xp"]:
                    chosen_p, chosen_g = a, ga
                    a_used += 1
                else:
                    chosen_p, chosen_g = b, gb
                    b_used += 1
                tot_xp += chosen_g["xp"]
                split.append({
                    "gw": gw,
                    "captain_id": chosen_p["id"],
                    "captain_name": chosen_p["web_name"],
                    "opp": chosen_g["opp"],
                    "home": chosen_g["home"],
                    "fdr": chosen_g["fdr"],
                    "xp": chosen_g["xp"],
                    "score": chosen_g["score"],
                    "is_dgw": chosen_g["is_dgw"],
                })
            if a_used == 0 or b_used == 0:
                continue
            tot_xp = round(tot_xp, 2)
            avg_pair_xp = round(tot_xp / max(1, len(lt_gws)), 2)
            comb_price = round(a["price"] + b["price"], 1)
            pair_rows.append({
                "player_a": {k: a[k] for k in ("id", "web_name", "club_short", "pos", "price", "photo_code")},
                "player_b": {k: b[k] for k in ("id", "web_name", "club_short", "pos", "price", "photo_code")},
                "combined_price": comb_price,
                "total_5gw_xp": tot_xp,
                "avg_xp": avg_pair_xp,
                "combined_avg_5gw": round(min(99.0, avg_pair_xp * 10.0), 1),
                "gw_split": split,
            })

    pair_rows.sort(key=lambda x: (-x["total_5gw_xp"], x["combined_price"]))
    best_rotation_pairs = pair_rows[:5]

    return {
        "gw": next_gw,
        "top_picks": top_picks,
        "differential_picks": differential_picks,
        "target_matchups": target_matchups,
        "long_term": {
            "gws": lt_gws,
            "top_5gw_holders": top_5gw_holders,
            "gw_best_matrix": gw_best_matrix,
            "best_rotation_pairs": best_rotation_pairs,
        },
    }, diag_entries, top10_breakdown


def _build_fixture_ticker(
    teams_by_id: dict[int, tuple[str, str]],
    future_by_team_gw: dict[int, dict[int, list[dict]]],
    past_list: list[dict],
    vuln_by_short: dict[str, dict],
    next_gw: int,
) -> dict:
    """Build 20-club 6-GW fixture ticker with attack ease, swing delta, and DGW/BGW alerts."""
    tk_gws = [next_gw + offset for offset in range(6)]
    past_fdr_by_team: dict[int, list[int]] = {tid: [] for tid in teams_by_id}
    for fx in sorted(
        [f for f in past_list if isinstance(f, dict) and f.get("finished")],
        key=lambda x: (_si(x.get("event"), 0), str(x.get("kickoff_time") or "")),
    ):
        th = _si(fx.get("team_h"), -1)
        ta = _si(fx.get("team_a"), -1)
        if th in past_fdr_by_team:
            past_fdr_by_team[th].append(_si(fx.get("team_h_difficulty"), 3))
        if ta in past_fdr_by_team:
            past_fdr_by_team[ta].append(_si(fx.get("team_a_difficulty"), 3))

    clubs_out: list[dict] = []
    alerts: list[dict] = []

    for tid, (tname, tshort) in teams_by_id.items():
        slots: list[dict] = []
        fdr_vals: list[int] = []
        home_count = 0
        ease_sum = 0.0
        for gw in tk_gws:
            fxs = future_by_team_gw.get(tid, {}).get(gw, [])
            cnt = len(fxs)
            is_dgw = cnt >= 2
            is_bgw = cnt == 0
            if is_bgw:
                slots.append({"gw": gw, "opp": "BGW", "home": False, "fdr": 0, "is_dgw": False, "is_bgw": True, "count": 0})
                alerts.append({"gw": gw, "club_short": tshort, "club": tname, "type": "BGW", "opponents": []})
                continue
            if is_dgw:
                alerts.append({"gw": gw, "club_short": tshort, "club": tname, "type": "DGW", "opponents": [f["opp"] for f in fxs]})
            slot_fdr = int(round(sum(int(f["fdr"]) for f in fxs) / cnt))
            for f in fxs:
                fdr_vals.append(int(f["fdr"]))
                if f["home"]:
                    home_count += 1
                ov = vuln_by_short.get(f["opp"])
                ovr_rank = ov["overall_rank"] if ov else 10
                vuln_part = ((21 - ovr_rank) / 20.0) * 55.0
                fdr_part = max(0.0, (5 - int(f["fdr"])) / 4.0) * 35.0
                ha_part = 10.0 if f["home"] else 0.0
                ease_sum += vuln_part + fdr_part + ha_part
            slots.append({
                "gw": gw,
                "opp": "/".join(f["opp"] for f in fxs[:2]),
                "home": any(f["home"] for f in fxs),
                "fdr": slot_fdr,
                "is_dgw": is_dgw,
                "is_bgw": False,
                "count": cnt,
            })

        avg_fdr_6 = round(sum(fdr_vals) / len(fdr_vals), 2) if fdr_vals else 3.0
        attack_ease = int(np.clip(round(ease_sum / max(1, len(tk_gws))), 0, 100))
        recent_past = past_fdr_by_team.get(tid, [])[-3:]
        past_avg = (sum(recent_past) / len(recent_past)) if recent_past else 3.0
        swing_delta = round(past_avg - avg_fdr_6, 2)
        positive_swing = bool(swing_delta >= 0.35 and avg_fdr_6 <= 2.95)

        clubs_out.append({
            "club_short": tshort,
            "club": tname,
            "fixtures": slots,
            "avg_fdr_6": avg_fdr_6,
            "attack_ease_score": attack_ease,
            "home_count": home_count,
            "swing_delta": swing_delta,
            "positive_swing": positive_swing,
        })

    clubs_out.sort(key=lambda c: (c["avg_fdr_6"], -c["attack_ease_score"], -c["home_count"]))
    alerts.sort(key=lambda a: (a["gw"], a["type"], a["club_short"]))
    return {"gws": tk_gws, "clubs": clubs_out, "dgw_bgw_alerts": alerts}


def _compute_provisional_bonus_for_bps(bps_entries: list[tuple[int, int]]) -> dict[int, int]:
    """Compute official-rule FPL bonus (3, 2, 1) from (player_id, bps) pairs with exact tie handling."""
    positive = [(eid, bps) for eid, bps in bps_entries if bps > 0]
    if not positive:
        return {}
    by_bps: dict[int, list[int]] = {}
    for eid, bps in positive:
        by_bps.setdefault(bps, []).append(eid)

    awarded: dict[int, int] = {}
    rank_pos = 1
    for bps_val in sorted(by_bps.keys(), reverse=True):
        group = by_bps[bps_val]
        if rank_pos == 1:
            pts = 3
        elif rank_pos == 2:
            pts = 2
        elif rank_pos == 3:
            pts = 1
        else:
            break
        for eid in group:
            awarded[eid] = pts
        rank_pos += len(group)
    return awarded


def _build_live_gw(
    events: list[dict],
    current_gw: int,
    teams_by_id: dict[int, tuple[str, str]],
    elem_info: dict[int, tuple[int, str, str]],
    curr_live_elems: dict[int, dict],
    curr_fixtures: list[dict],
) -> tuple[dict, dict[int, dict]]:
    """Build current GW summary, match center with 3-2-1 provisional BPS, and per-player live_gw_stats."""
    curr_ev: dict = {}
    for ev in events:
        if isinstance(ev, dict) and (_si(ev.get("id"), 0) == current_gw or ev.get("is_current")):
            curr_ev = ev
            if _si(ev.get("id"), 0) == current_gw:
                break

    average_score = _si(curr_ev.get("average_entry_score"), 0)
    highest_score = _si(curr_ev.get("highest_score"), 0)
    gw_finished = bool(curr_ev.get("finished"))
    most_captained_id = _si(curr_ev.get("most_captained"), 0) or None
    most_transferred_in_id = _si(curr_ev.get("most_transferred_in"), 0) or None

    team_started: dict[int, bool] = {}
    team_finished: dict[int, bool] = {}
    team_has_fixture: dict[int, bool] = {}
    prov_bonus_by_eid: dict[int, int] = {}
    bonus_finalized_by_eid: dict[int, bool] = {}

    matches_out: list[dict] = []
    sorted_fx = sorted(
        [fx for fx in curr_fixtures if isinstance(fx, dict)],
        key=lambda x: (str(x.get("kickoff_time") or ""), _si(x.get("id"), 0)),
    )

    for fx in sorted_fx:
        fx_id = _si(fx.get("id"), 0)
        th = _si(fx.get("team_h"), -1)
        ta = _si(fx.get("team_a"), -1)
        if th not in teams_by_id or ta not in teams_by_id:
            continue
        started = bool(fx.get("started"))
        finished = bool(fx.get("finished")) or bool(fx.get("finished_provisional"))
        home_score = _si(fx.get("team_h_score"), 0) if fx.get("team_h_score") is not None else None
        away_score = _si(fx.get("team_a_score"), 0) if fx.get("team_a_score") is not None else None

        for tid in (th, ta):
            team_has_fixture[tid] = True
            team_started[tid] = team_started.get(tid, False) or started
            team_finished[tid] = team_finished.get(tid, True) and finished

        # Prefer per-fixture BPS / official bonus stats if present, fallback to event live stats
        fx_bps_map: dict[int, int] = {}
        fx_official_bonus: dict[int, int] = {}
        for stat_block in (fx.get("stats") or []):
            if not isinstance(stat_block, dict):
                continue
            ident = stat_block.get("identifier")
            if ident == "bps":
                for side in ("h", "a"):
                    for item in (stat_block.get(side) or []):
                        eid = _si(item.get("element"), -1)
                        val = _si(item.get("value"), 0)
                        if eid > 0:
                            fx_bps_map[eid] = val
            elif ident == "bonus":
                for side in ("h", "a"):
                    for item in (stat_block.get(side) or []):
                        eid = _si(item.get("element"), -1)
                        val = _si(item.get("value"), 0)
                        if eid > 0 and val > 0:
                            fx_official_bonus[eid] = val

        if not fx_bps_map and started:
            for eid, st in curr_live_elems.items():
                info = elem_info.get(eid)
                if not info or info[0] not in (th, ta):
                    continue
                b_val = _si(st.get("bps"), 0)
                if b_val > 0 or _si(st.get("minutes"), 0) > 0:
                    fx_bps_map[eid] = b_val
                ob = _si(st.get("bonus"), 0)
                if ob > 0:
                    fx_official_bonus[eid] = ob

        match_official_final = bool(fx_official_bonus)
        if match_official_final:
            match_bonus = fx_official_bonus
        elif started:
            match_bonus = _compute_provisional_bonus_for_bps(list(fx_bps_map.items()))
        else:
            match_bonus = {}

        for eid, b_pts in match_bonus.items():
            prov_bonus_by_eid[eid] = prov_bonus_by_eid.get(eid, 0) + b_pts
            if match_official_final:
                bonus_finalized_by_eid[eid] = True

        # Mark all players in this fixture if official bonus is finalized
        if match_official_final:
            for eid in fx_bps_map:
                bonus_finalized_by_eid[eid] = True

        leaders: list[dict] = []
        for eid, b_pts in match_bonus.items():
            if b_pts <= 0:
                continue
            info = elem_info.get(eid)
            web_name = info[1] if info else f"#{eid}"
            club_short = info[2] if info else ""
            leaders.append({
                "id": eid,
                "web_name": web_name,
                "club_short": club_short,
                "bps": fx_bps_map.get(eid, _si((curr_live_elems.get(eid) or {}).get("bps"), 0)),
                "prov_bonus": b_pts,
            })
        leaders.sort(key=lambda x: (-x["prov_bonus"], -x["bps"], x["web_name"]))

        matches_out.append({
            "id": fx_id,
            "home_short": teams_by_id[th][1],
            "away_short": teams_by_id[ta][1],
            "home_score": home_score,
            "away_score": away_score,
            "started": started,
            "finished": finished,
            "kickoff_time": _clean_text(fx.get("kickoff_time"), 40),
            "bonus_leaders": leaders[:6],
        })

    live_stats_by_eid: dict[int, dict] = {}
    for eid, (tid, _web, _short) in elem_info.items():
        st = curr_live_elems.get(eid) or {}
        l_pts = _si(st.get("total_points"), 0)
        l_min = _si(st.get("minutes"), 0)
        l_bps = _si(st.get("bps"), 0)
        l_off_b = _si(st.get("bonus"), 0)
        l_prov_b = l_off_b if l_off_b > 0 else prov_bonus_by_eid.get(eid, 0)
        is_finalized = l_off_b > 0 or bonus_finalized_by_eid.get(eid, False)
        has_fx = team_has_fixture.get(tid, False)
        played_or_started = (l_min > 0) or team_started.get(tid, False)
        match_fin = has_fx and team_finished.get(tid, False)
        live_stats_by_eid[eid] = {
            "pts": l_pts,
            "prov_bonus": l_prov_b,
            "bonus_finalized": is_finalized,
            "bps": l_bps,
            "min": l_min,
            "g": _si(st.get("goals_scored"), 0),
            "a": _si(st.get("assists"), 0),
            "cs": _si(st.get("clean_sheets"), 0),
            "played_or_started": played_or_started,
            "match_finished": match_fin,
        }

    live_gw = {
        "gw": current_gw,
        "average_score": average_score,
        "highest_score": highest_score,
        "finished": gw_finished,
        "most_captained_id": most_captained_id,
        "most_transferred_in_id": most_transferred_in_id,
        "matches": matches_out,
    }
    return live_gw, live_stats_by_eid


def _fetch_prefill_squad(entry_id: int | None, current_gw: int, timeout: int = 10) -> dict | None:
    """Optionally fetch a user's GW picks when --entry-id is explicitly passed locally."""
    if not entry_id or entry_id <= 0 or current_gw <= 0:
        return None
    log(f"Fetching optional local picks for entry {entry_id} (GW {current_gw})...")
    data = _fetch_json(f"{FPL_BASE}/entry/{entry_id}/event/{current_gw}/picks/", timeout=timeout)
    if not isinstance(data, dict) or not isinstance(data.get("picks"), list):
        return None
    picks_sorted = sorted(
        [p for p in data["picks"] if isinstance(p, dict) and _si(p.get("element"), 0) > 0],
        key=lambda p: _si(p.get("position"), 99),
    )
    if len(picks_sorted) < 11:
        return None
    picks = [_si(p["element"], 0) for p in picks_sorted[:15]]
    cap_id = next((_si(p["element"], 0) for p in picks_sorted if p.get("is_captain")), picks[0])
    vice_id = next((_si(p["element"], 0) for p in picks_sorted if p.get("is_vice_captain")), picks[1] if len(picks) > 1 else picks[0])
    return {"picks": picks, "captain_id": cap_id, "vice_id": vice_id}


def build_payload(min_minutes: float = 90.0, timeout: int = 10, entry_id: int | None = None) -> tuple[dict, dict] | tuple[None, None]:
    log("Fetching official FPL bootstrap-static...")
    boot = _fetch_json(BOOTSTRAP_URL, timeout=timeout)
    if not isinstance(boot, dict) or not isinstance(boot.get("elements"), list) or not isinstance(boot.get("teams"), list):
        log("ERROR: bootstrap-static unavailable or invalid schema.")
        return None, None

    log("Fetching upcoming and past FPL fixtures...")
    future_fx = _fetch_json(FIXTURES_FUTURE_URL, timeout=timeout)
    past_fx = _fetch_json(FIXTURES_PAST_URL, timeout=timeout)
    future_list = future_fx if isinstance(future_fx, list) else []
    past_list = past_fx if isinstance(past_fx, list) else []

    events = boot.get("events") if isinstance(boot.get("events"), list) else []
    current_gw = 1
    next_gw = 1
    finished_gws: list[int] = []
    for ev in events:
        if not isinstance(ev, dict):
            continue
        eid = _si(ev.get("id"), 0)
        if ev.get("is_current"):
            current_gw = eid
        if ev.get("is_next"):
            next_gw = eid
        if ev.get("finished"):
            finished_gws.append(eid)
    finished_gws = sorted(finished_gws)[-6:]
    if next_gw <= 0:
        next_gw = (current_gw + 1) if current_gw > 0 else 1

    # Fetch last 6 finished GWs live stats politely
    live_by_gw: dict[int, dict[int, dict]] = {}
    for gw in finished_gws:
        log(f"Fetching event/{gw}/live/...")
        ev_live = _fetch_json(f"{FPL_BASE}/event/{gw}/live/", timeout=timeout)
        if isinstance(ev_live, dict) and isinstance(ev_live.get("elements"), list):
            live_by_gw[gw] = {
                _si(item.get("id"), -1): (item.get("stats") or {})
                for item in ev_live["elements"]
                if isinstance(item, dict) and _si(item.get("id"), -1) >= 0
            }
        time.sleep(0.15)

    # Fetch current GW live stats (if not already in finished_gws) + current GW fixtures for Match Center & BPS
    if current_gw in live_by_gw:
        curr_live_elems = live_by_gw[current_gw]
    else:
        log(f"Fetching current GW event/{current_gw}/live/...")
        curr_ev_live = _fetch_json(f"{FPL_BASE}/event/{current_gw}/live/", timeout=timeout)
        if isinstance(curr_ev_live, dict) and isinstance(curr_ev_live.get("elements"), list):
            curr_live_elems = {
                _si(item.get("id"), -1): (item.get("stats") or {})
                for item in curr_ev_live["elements"]
                if isinstance(item, dict) and _si(item.get("id"), -1) >= 0
            }
        else:
            curr_live_elems = {}
        time.sleep(0.15)

    log(f"Fetching current GW fixtures (?event={current_gw})...")
    curr_fx_raw = _fetch_json(f"{FPL_BASE}/fixtures/?event={current_gw}", timeout=timeout)
    curr_fixtures = curr_fx_raw if isinstance(curr_fx_raw, list) else []

    teams_by_id: dict[int, tuple[str, str]] = {}
    for t in boot.get("teams", []):
        if isinstance(t, dict) and "id" in t:
            tid = _si(t["id"], -1)
            if tid >= 0:
                teams_by_id[tid] = (str(t.get("name") or "").strip(), str(t.get("short_name") or "").strip().upper())

    # Map upcoming next 5 fixtures per team AND exact per-GW future fixture slots
    upcoming_by_team: dict[int, list[dict]] = {tid: [] for tid in teams_by_id}
    future_by_team_gw: dict[int, dict[int, list[dict]]] = {tid: {} for tid in teams_by_id}
    team_id_by_short: dict[str, int] = {tshort: tid for tid, (_tname, tshort) in teams_by_id.items()}
    for fx in sorted(future_list, key=lambda x: (_si(x.get("event"), 999), str(x.get("kickoff_time") or ""))):
        if not isinstance(fx, dict):
            continue
        gw = _si(fx.get("event"), 0)
        if gw <= 0:
            continue
        th = _si(fx.get("team_h"), -1)
        ta = _si(fx.get("team_a"), -1)
        if th in teams_by_id and ta in teams_by_id:
            h_item = {"gw": gw, "opp": teams_by_id[ta][1], "home": True, "fdr": _si(fx.get("team_h_difficulty"), 3)}
            a_item = {"gw": gw, "opp": teams_by_id[th][1], "home": False, "fdr": _si(fx.get("team_a_difficulty"), 3)}
            future_by_team_gw[th].setdefault(gw, []).append(h_item)
            future_by_team_gw[ta].setdefault(gw, []).append(a_item)
            if len(upcoming_by_team[th]) < 5:
                upcoming_by_team[th].append(h_item)
            if len(upcoming_by_team[ta]) < 5:
                upcoming_by_team[ta].append(a_item)

    # Build elem_meta & elem_info across ALL players for accurate vulnerability & live BPS aggregation
    elem_meta: dict[int, tuple[int, str]] = {}
    elem_info: dict[int, tuple[int, str, str]] = {}
    for el in boot.get("elements", []):
        if not isinstance(el, dict):
            continue
        eid = _si(el.get("id"), -1)
        pos = POS_MAP.get(_si(el.get("element_type"), 0))
        tid = _si(el.get("team"), -1)
        if eid >= 0 and pos and tid in teams_by_id:
            elem_meta[eid] = (tid, pos)
            elem_info[eid] = (tid, _clean_text(el.get("web_name"), 60) or f"#{eid}", teams_by_id[tid][1])

    vuln_by_short, weakest_sorted = _build_team_vulnerabilities(teams_by_id, elem_meta, past_list, live_by_gw, finished_gws)

    # Derive season team xGC/90 (from goalkeepers) and season team attacking xG/match (zero extra API calls)
    team_gk_xgc: dict[int, float] = {tid: 0.0 for tid in teams_by_id}
    team_gk_min: dict[int, int] = {tid: 0 for tid in teams_by_id}
    team_total_xg: dict[int, float] = {tid: 0.0 for tid in teams_by_id}
    for el in boot.get("elements", []):
        if not isinstance(el, dict):
            continue
        tid = _si(el.get("team"), -1)
        if tid not in teams_by_id:
            continue
        team_total_xg[tid] += _sf(el.get("expected_goals"), 0.0)
        if _si(el.get("element_type"), 0) == 1:
            g_min = _si(el.get("minutes"), 0)
            if g_min > 0:
                team_gk_min[tid] += g_min
                team_gk_xgc[tid] += _sf(el.get("expected_goals_conceded"), 0.0)

    for tid, (_tname, tshort) in teams_by_id.items():
        row = vuln_by_short.get(tshort)
        if not row:
            continue
        if team_gk_min[tid] > 0:
            t_matches = team_gk_min[tid] / 90.0
            s_xgc = round(float(np.clip(team_gk_xgc[tid] / t_matches, 0.80, 2.30)), 2)
        else:
            t_matches = max(1.0, float(max(1, current_gw)))
            s_xgc = round(float(np.clip(float(row.get("overall_xgc_per_match", 1.4)), 0.80, 2.30)), 2)
        s_att = round(float(np.clip(team_total_xg[tid] / max(1.0, t_matches), 0.80, 2.40)), 2) if team_total_xg[tid] > 0 else 1.35
        row["season_xgc_p90"] = s_xgc
        row["blended_xgc_p90"] = round(0.65 * s_xgc + 0.35 * float(row.get("overall_xgc_per_match", s_xgc)), 2)
        row["season_att_xg_pm"] = s_att

    blended_ord = sorted(
        vuln_by_short.values(),
        key=lambda r: (-float(r.get("blended_xgc_p90", 0.0)), -float(r.get("overall_xgc_per_match", 0.0))),
    )
    for idx, r in enumerate(blended_ord, start=1):
        r["blended_xgc_rank"] = idx

    live_gw, live_stats_by_eid = _build_live_gw(events, current_gw, teams_by_id, elem_info, curr_live_elems, curr_fixtures)
    prefill_squad = _fetch_prefill_squad(entry_id, current_gw, timeout=timeout)
    l5_gws = finished_gws[-5:]

    # Extract active players (all 4 FPL positions including GKP)
    records: list[dict] = []
    diag_raw: list[dict] = []
    for el in boot.get("elements", []):
        if not isinstance(el, dict):
            continue
        eid = _si(el.get("id"), 0)
        tid = _si(el.get("team"), -1)
        team_info = teams_by_id.get(tid)
        pos = POS_MAP.get(_si(el.get("element_type"), 0))
        minutes = _si(el.get("minutes"), 0)

        first = _clean_text(el.get("first_name"), 60)
        second = _clean_text(el.get("second_name"), 60)
        web = _clean_text(el.get("web_name"), 60)
        full_name = f"{first} {second}".strip() or web
        display = web if len(web.split()) >= 2 else full_name

        form = round(_sf(el.get("form"), 0.0), 1)
        ep_next = round(_sf(el.get("ep_next"), 0.0), 1)
        status_val = _clean_text(el.get("status") or "a", 4).lower() or "a"
        chance_raw = el.get("chance_of_playing_next_round")
        chance = _si(chance_raw, 100) if chance_raw is not None else None

        l5_minutes = [_si((live_by_gw.get(gw, {}).get(eid) or {}).get("minutes"), 0) for gw in l5_gws]
        l5_min_total = sum(l5_minutes)
        l5_xg_total = sum(_sf((live_by_gw.get(gw, {}).get(eid) or {}).get("expected_goals"), 0.0) for gw in l5_gws)
        l5_xa_total = sum(_sf((live_by_gw.get(gw, {}).get(eid) or {}).get("expected_assists"), 0.0) for gw in l5_gws)
        if l5_min_total >= 90:
            l5_xg_p90 = l5_xg_total / (l5_min_total / 90.0)
            l5_xa_p90 = l5_xa_total / (l5_min_total / 90.0)
        else:
            l5_xg_p90 = 0.0
            l5_xa_p90 = 0.0
        l5_avg_min = round(l5_min_total / len(l5_minutes), 1) if l5_minutes else 0.0
        l2_slice = l5_minutes[-2:]
        l2_avg_min = round(sum(l2_slice) / len(l2_slice), 1) if l2_slice else 0.0

        diag_needle = (full_name + " " + web).lower()
        web_low = web.lower()
        is_diag = (
            any(k in diag_needle for k in ("thiago", "havertz", "haaland", "salah", "hinshelwood"))
            or ("pedro" in web_low and ("joao" in web_low or "joão" in web_low))
        ) and team_info is not None
        diag_item: dict | None = None
        if is_diag and team_info is not None:
            ngw_fxs = future_by_team_gw.get(tid, {}).get(next_gw, [])
            if not ngw_fxs:
                ngw_fxs = [f for f in upcoming_by_team.get(tid, []) if f["gw"] == next_gw]
            next_opp = "/".join(f["opp"] for f in ngw_fxs[:2]) if ngw_fxs else "BGW"
            next_home = bool(ngw_fxs[0]["home"]) if ngw_fxs else False
            next_fdr = int(round(sum(int(f["fdr"]) for f in ngw_fxs) / len(ngw_fxs))) if ngw_fxs else 0
            raw_xg_p90 = round(_sf(el.get("expected_goals"), 0.0) * (90.0 / float(minutes)), 2) if minutes > 0 else 0.0
            raw_xa_p90 = round(_sf(el.get("expected_assists"), 0.0) * (90.0 / float(minutes)), 2) if minutes > 0 else 0.0
            diag_item = {
                "id": eid,
                "web_name": web,
                "full_name": full_name,
                "club_short": team_info[1],
                "pos": pos or "?",
                "status": status_val,
                "chance_of_playing": chance,
                "minutes": minutes,
                "l5_avg_min": l5_avg_min,
                "l2_avg_min": l2_avg_min,
                "l5_min_total": l5_min_total,
                "xmin": 0.0,
                "xg_p90": raw_xg_p90,
                "xa_p90": raw_xa_p90,
                "szn_xgi90": round(raw_xg_p90 + raw_xa_p90, 2),
                "l5_xgi90": round(l5_xg_p90 + l5_xa_p90, 2) if l5_min_total >= 90 else None,
                "ep_next": ep_next,
                "form": form,
                "next_gw_opp": next_opp,
                "home": next_home,
                "fdr": next_fdr,
                "excluded_reason": None,
            }
            diag_raw.append(diag_item)

        if not pos:
            if diag_item is not None:
                diag_item["excluded_reason"] = "unknown position"
            continue
        if minutes < min_minutes:
            if diag_item is not None:
                diag_item["excluded_reason"] = f"minutes ({minutes}) < min_minutes ({int(min_minutes)})"
            continue
        if not team_info:
            continue

        price = round(_sf(el.get("now_cost"), 0.0) / 10.0, 1)
        total_pts = _si(el.get("total_points"), 0)
        ppg = round(_sf(el.get("points_per_game"), 0.0), 1)
        tsb = round(_sf(el.get("selected_by_percent"), 0.0), 1)
        val_season = round(total_pts / price, 1) if price > 0 else 0.0
        scale90 = 90.0 / float(minutes)

        goals = _si(el.get("goals_scored"), 0)
        assists = _si(el.get("assists"), 0)
        cs = _si(el.get("clean_sheets"), 0)
        saves = _si(el.get("saves"), 0)
        bonus = _si(el.get("bonus"), 0)
        bps = _si(el.get("bps"), 0)
        xg = round(_sf(el.get("expected_goals"), 0.0), 2)
        xa = round(_sf(el.get("expected_assists"), 0.0), 2)
        xgi = round(_sf(el.get("expected_goal_involvements"), 0.0), 2)
        xgc = round(_sf(el.get("expected_goals_conceded"), 0.0), 2)
        ict = round(_sf(el.get("ict_index"), 0.0), 1)
        threat = round(_sf(el.get("threat"), 0.0), 1)
        creativity = round(_sf(el.get("creativity"), 0.0), 1)
        influence = round(_sf(el.get("influence"), 0.0), 1)

        next_5 = upcoming_by_team.get(tid, [])
        fdr_avg = round(sum(f["fdr"] for f in next_5) / len(next_5), 2) if next_5 else 3.0

        stats = {
            "goals_p90": round(goals * scale90, 2),
            "xg_p90": round(xg * scale90, 2),
            "threat_p90": round(threat * scale90, 1),
            "assists_p90": round(assists * scale90, 2),
            "xa_p90": round(xa * scale90, 2),
            "creativity_p90": round(creativity * scale90, 1),
            "xgi_p90": round(xgi * scale90, 2),
            "form": form,
            "ppg": ppg,
            "value_season": val_season,
            "bps_p90": round(bps * scale90, 1),
            "clean_sheets_p90": round(cs * scale90, 2),
            "xgc_p90": round(xgc * scale90, 2),
            "saves_p90": round(saves * scale90, 2),
            "fdr_ease": round(max(0.0, 5.0 - fdr_avg), 2),
        }

        l5_starts = sum(1 for m in l5_minutes if m >= 60)
        if l5_avg_min >= 75.0 and l5_starts >= 4:
            nailed_status = "nailed"
        elif l5_avg_min < 40.0:
            nailed_status = "benched"
        else:
            nailed_status = "rotation"

        transfers_in_event = _si(el.get("transfers_in_event"), 0)
        transfers_out_event = _si(el.get("transfers_out_event"), 0)
        net_transfers_event = transfers_in_event - transfers_out_event
        cost_change_event = round(_sf(el.get("cost_change_event"), 0.0) / 10.0, 1)

        records.append({
            "id": eid,
            "name": display,
            "full_name": full_name,
            "web_name": web,
            "club": team_info[0],
            "club_short": team_info[1],
            "pos": pos,
            "photo_code": _extract_photo_code(el.get("code")),
            "price": price,
            "total_points": total_pts,
            "ppg": ppg,
            "form": form,
            "ep_next": ep_next,
            "tsb": tsb,
            "value_season": val_season,
            "minutes": minutes,
            "starts": _si(el.get("starts"), 0),
            "l5_minutes": l5_minutes,
            "l5_min_total": l5_min_total,
            "l5_xg_p90": round(l5_xg_p90, 3),
            "l5_xa_p90": round(l5_xa_p90, 3),
            "l5_avg_min": l5_avg_min,
            "l2_avg_min": l2_avg_min,
            "l5_starts": l5_starts,
            "nailed_status": nailed_status,
            "transfers_in_event": transfers_in_event,
            "transfers_out_event": transfers_out_event,
            "net_transfers_event": net_transfers_event,
            "cost_change_event": cost_change_event,
            "goals": goals,
            "assists": assists,
            "clean_sheets": cs,
            "saves": saves,
            "bonus": bonus,
            "bps": bps,
            "xg": xg,
            "xa": xa,
            "xgi": xgi,
            "xgc": xgc,
            "ict": ict,
            "threat": threat,
            "creativity": creativity,
            "influence": influence,
            "status": status_val,
            "chance_of_playing": chance,
            "news": _clean_text(el.get("news"), 180),
            "pen_order": _opt_order(el.get("penalties_order")),
            "corner_order": _opt_order(el.get("corners_and_indirect_freekicks_order")),
            "fk_order": _opt_order(el.get("direct_freekicks_order")),
            "next_5": next_5,
            "fdr_avg": fdr_avg,
            "stats": stats,
            "live_gw_stats": live_stats_by_eid.get(eid, {
                "pts": 0, "prov_bonus": 0, "bonus_finalized": False,
                "bps": 0, "min": 0, "g": 0, "a": 0, "cs": 0,
                "played_or_started": False, "match_finished": False,
            }),
        })

    records.sort(key=lambda r: (-r["total_points"], -r["form"], -r["minutes"]))
    n_players = len(records)
    if n_players == 0:
        log("ERROR: no active FPL players met min_minutes.")
        return None, None

    # Feature matrix X for within-position percentiles, cosine similarity & UMAP
    X = np.array([[r["stats"][k] for k in METRIC_KEYS] for r in records], dtype=np.float64)
    saves_arr = np.array([r["stats"]["saves_p90"] for r in records], dtype=np.float64)
    ease_arr = np.array([r["stats"]["fdr_ease"] for r in records], dtype=np.float64)

    for pos in POS_ORDER:
        idxs = [i for i, r in enumerate(records) if r["pos"] == pos]
        if not idxs:
            continue
        pmat = X[idxs]
        psaves = saves_arr[idxs]
        pease = ease_arr[idxs]
        for col, m in enumerate(FPL_METRICS):
            ref = pmat[:, col]
            inv = bool(m["invert"])
            for i in idxs:
                records[i].setdefault("percentiles", {})[m["key"]] = _percentile_0_99(ref, float(X[i, col]), invert=inv)
        for i in idxs:
            records[i]["extra_pcts"] = {
                "saves_p90": _percentile_0_99(psaves, float(saves_arr[i]), invert=False),
                "fdr_ease": _percentile_0_99(pease, float(ease_arr[i]), invert=False),
            }

    for r in records:
        r["pillars"] = _compute_pillars(r["pos"], r["percentiles"], r["extra_pcts"])
        r["role_tag"] = _assign_role_tag(r)

    # StandardScaler + Cosine NearestNeighbors (same position)
    scaler = StandardScaler()
    Z = scaler.fit_transform(X)
    umap_coords, embed_method = _compute_umap(Z)

    repl_by_idx: dict[int, list[dict]] = {i: [] for i in range(n_players)}
    cheaper_by_idx: dict[int, list[dict]] = {i: [] for i in range(n_players)}

    for pos in POS_ORDER:
        pidxs = [i for i, r in enumerate(records) if r["pos"] == pos]
        if len(pidxs) <= 1:
            continue
        Z_pos = Z[pidxs]
        k = min(6, len(pidxs))
        nn = NearestNeighbors(n_neighbors=k, metric="cosine").fit(Z_pos)
        dists, neigh = nn.kneighbors(Z_pos)

        for row_i, ti in enumerate(pidxs):
            target = records[ti]
            sim_list: list[dict] = []
            for dval, rel in zip(dists[row_i], neigh[row_i]):
                ci = pidxs[int(rel)]
                if ci == ti:
                    continue
                c = records[ci]
                sim = round(float(np.clip((1.0 - float(dval)) * 100.0, 0.0, 100.0)), 1)
                sim_list.append({
                    "id": c["id"],
                    "score": sim,
                    "price_delta": round(c["price"] - target["price"], 1),
                })
                if len(sim_list) == 5:
                    break
            repl_by_idx[ti] = sim_list

            # Cheaper / Same Price ranked by Form + xGI/90 + easy FDR
            budget_cands = [ci for ci in pidxs if ci != ti and records[ci]["price"] <= target["price"]]
            budget_cands.sort(
                key=lambda ci: (
                    -(records[ci]["form"] * 1.3 + records[ci]["stats"]["xgi_p90"] * 8.0 + (5.0 - records[ci]["fdr_avg"]) * 1.4),
                    -records[ci]["total_points"],
                )
            )
            cheaper_list: list[dict] = []
            for ci in budget_cands[:5]:
                c = records[ci]
                val_score = float(np.clip(round(55.0 + c["form"] * 4.5 + c["stats"]["xgi_p90"] * 14.0 + (3.5 - c["fdr_avg"]) * 6.0, 1), 30.0, 99.0))
                cheaper_list.append({
                    "id": c["id"],
                    "score": val_score,
                    "price_delta": round(c["price"] - target["price"], 1),
                })
            cheaper_by_idx[ti] = cheaper_list

    # Live Price Rise / Fall Radar (with safe fallback thresholds early in a GW)
    pos_nets = sorted([r["net_transfers_event"] for r in records if r["net_transfers_event"] > 0], reverse=True)
    neg_nets = sorted([r["net_transfers_event"] for r in records if r["net_transfers_event"] < 0])
    rise_thr = 25000
    if sum(1 for v in pos_nets if v >= rise_thr) < 8 and pos_nets:
        rise_thr = max(1000, pos_nets[min(7, len(pos_nets) - 1)])
    fall_thr = -25000
    if sum(1 for v in neg_nets if v <= fall_thr) < 8 and neg_nets:
        fall_thr = min(-1000, neg_nets[min(7, len(neg_nets) - 1)])

    rise_scale = max(60000.0, float(pos_nets[0]) * 0.65) if pos_nets else 60000.0
    fall_scale = max(60000.0, float(abs(neg_nets[0])) * 0.65) if neg_nets else 60000.0

    for r in records:
        net = r["net_transfers_event"]
        if net > 0 and net >= rise_thr:
            r["price_trend"] = "rising"
        elif net < 0 and net <= fall_thr:
            r["price_trend"] = "falling"
        else:
            r["price_trend"] = "stable"

        # Price velocity (-100 to +100) weighted gently by ownership base
        own_factor = 1.0 + (r["tsb"] / 60.0)
        if net > 0:
            vel = int(np.clip(round((net / (rise_scale * own_factor)) * 100.0), 1, 100))
        elif net < 0:
            vel = -int(np.clip(round((abs(net) / (fall_scale * own_factor)) * 100.0), 1, 100))
        else:
            vel = 0
        r["price_velocity_pct"] = vel
        if vel >= 55 or (r["cost_change_event"] > 0 and net > 0):
            r["price_alert_level"] = "rise_soon"
        elif vel <= -55 or (r["cost_change_event"] < 0 and net < 0):
            r["price_alert_level"] = "drop_risk"
        else:
            r["price_alert_level"] = "stable"

    def _market_item(r: dict) -> dict:
        return {
            "id": r["id"],
            "name": r["name"],
            "web_name": r["web_name"],
            "club_short": r["club_short"],
            "pos": r["pos"],
            "price": r["price"],
            "net_transfers_event": r["net_transfers_event"],
            "transfers_in_event": r["transfers_in_event"],
            "transfers_out_event": r["transfers_out_event"],
            "cost_change_event": r["cost_change_event"],
            "price_velocity_pct": r["price_velocity_pct"],
            "price_alert_level": r["price_alert_level"],
            "form": r["form"],
            "tsb": r["tsb"],
            "photo_code": r["photo_code"],
            "nailed_status": r["nailed_status"],
            "l5_avg_min": r["l5_avg_min"],
        }

    risers = [_market_item(r) for r in sorted(records, key=lambda x: -x["net_transfers_event"])[:8]]
    fallers = [_market_item(r) for r in sorted(records, key=lambda x: x["net_transfers_event"])[:8]]
    price_radar = {"risers": risers, "fallers": fallers}

    nailed_counts = {
        "nailed": sum(1 for r in records if r["nailed_status"] == "nailed"),
        "rotation": sum(1 for r in records if r["nailed_status"] == "rotation"),
        "benched": sum(1 for r in records if r["nailed_status"] == "benched"),
    }

    captaincy, diag_entries, top10_breakdown = _build_captaincy(
        records, current_gw, next_gw, vuln_by_short, future_by_team_gw, team_id_by_short, diag_raw=diag_raw
    )
    fixture_ticker = _build_fixture_ticker(teams_by_id, future_by_team_gw, past_list, vuln_by_short, next_gw)
    press_room = build_press_room(
        boot=boot,
        teams_by_id=teams_by_id,
        live_by_gw=live_by_gw,
        finished_gws=finished_gws,
        current_gw=current_gw,
        next_gw=next_gw,
        history_path=ROOT / "web" / "data" / "press_history.json",
    )

    internal_keys = {"extra_pcts", "l5_min_total", "l5_xg_p90", "l5_xa_p90"}
    exported_players: list[dict] = []
    for i, r in enumerate(records):
        clean_r = {k: v for k, v in r.items() if k not in internal_keys}
        clean_r["umap"] = {"x": round(float(umap_coords[i, 0]), 4), "y": round(float(umap_coords[i, 1]), 4)}
        clean_r["replacements"] = repl_by_idx[i]
        clean_r["cheaper_replacements"] = cheaper_by_idx[i]
        exported_players.append(clean_r)

    counts_by_pos = {pos: sum(1 for r in records if r["pos"] == pos) for pos in POS_ORDER}
    clubs_sorted = sorted({r["club"] for r in records})

    payload = {
        "meta": {
            "app": "FPL Touchline",
            "source": "Official FPL API (bootstrap-static, fixtures, event live)",
            "updated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "current_gw": current_gw,
            "next_gw": next_gw,
            "finished_gws_aggregated": finished_gws,
            "l5_gws": l5_gws,
            "nailed_counts": nailed_counts,
            "player_count": n_players,
            "counts_by_pos": counts_by_pos,
            "clubs": clubs_sorted,
            "photo_count": sum(1 for r in records if r["photo_code"]),
            "embedding_method": embed_method,
            "min_minutes": int(min_minutes),
            "metrics": FPL_METRICS,
        },
        "team_vulnerabilities": vuln_by_short,
        "weakest_defenses": weakest_sorted,
        "price_radar": price_radar,
        "captaincy": captaincy,
        "fixture_ticker": fixture_ticker,
        "live_gw": live_gw,
        "prefill_squad": prefill_squad,
        "press_room": press_room,
        "players": exported_players,
    }

    summary = {
        "current_gw": current_gw,
        "next_gw": next_gw,
        "finished_gws": finished_gws,
        "l5_gws": l5_gws,
        "nailed_counts": nailed_counts,
        "player_count": n_players,
        "counts_by_pos": counts_by_pos,
        "photo_count": payload["meta"]["photo_count"],
        "embedding_method": embed_method,
        "captaincy_diagnostics": diag_entries,
        "top10_breakdown": top10_breakdown,
    }
    return payload, summary


def cleanup_legacy_files() -> list[str]:
    removed: list[str] = []
    for path in LEGACY_FILES:
        if path.exists():
            try:
                path.unlink()
                removed.append(str(path.relative_to(ROOT)))
            except OSError as exc:
                log(f"WARNING: could not remove {path.name} ({exc})")
    return removed


def print_summary(payload: dict, summary: dict, removed: list[str]) -> None:
    print(f"\n{'=' * 78}")
    print(f"FPL SPATIAL LIVE DATASET BUILT ({summary['embedding_method'].upper()})")
    print(f"Current GW: {summary['current_gw']} | Next GW: {summary['next_gw']} | Vulnerability GWs: {summary['finished_gws']}")
    print(f"Players: {summary['player_count']} ({summary['counts_by_pos']}) | Photos: {summary['photo_count']}/{summary['player_count']}")
    nc = summary["nailed_counts"]
    print(f"Nailedness (L5 GWs {summary['l5_gws']}): nailed={nc['nailed']} | rotation={nc['rotation']} | benched={nc['benched']}")
    pr_room = payload.get("press_room") or {}
    print(f"Press Room: {len(pr_room.get('items') or [])} items | {int(pr_room.get('verified_samples', 0))} verified GW outcomes")
    print(f"{'=' * 78}")

    pr = payload["price_radar"]
    print("\nTOP 3 PRICE RISERS (NET TRANSFERS IN):")
    for idx, m in enumerate(pr["risers"][:3], start=1):
        print(f"  #{idx} {m['name']} ({m['club_short']}, {m['pos']}, £{m['price']}m) — +{m['net_transfers_event']:,} net | GW Δ {m['cost_change_event']:+.1f}m | {m['nailed_status']} ({m['l5_avg_min']}m)")
    print("\nTOP 3 PRICE FALLERS (NET TRANSFERS OUT):")
    for idx, m in enumerate(pr["fallers"][:3], start=1):
        print(f"  #{idx} {m['name']} ({m['club_short']}, {m['pos']}, £{m['price']}m) — {m['net_transfers_event']:,} net | GW Δ {m['cost_change_event']:+.1f}m | {m['nailed_status']} ({m['l5_avg_min']}m)")

    cap = payload["captaincy"]
    print(f"\nTOP 5 PROJECTED xP CAPTAINCY PICKS (GW {cap['gw']}):")
    for idx, p in enumerate(cap["top_picks"][:5], start=1):
        ha = "H" if p["home"] else "A"
        print(
            f"  #{idx} {p['web_name']} ({p['club_short']}, {p['pos']}, £{p['price']}m, {p['tsb']}% TSB, xMin {p['xmin']:.1f}) "
            f"vs {p['opp']} ({ha}, FDR {p['fdr']}) — {p['xp']:.2f} xP | Mult {p['opp_mult']:.2f}x | {' ; '.join(p['reasons'])}"
        )

    if cap["differential_picks"]:
        print(f"\nTOP 3 DIFFERENTIAL CAPTAINS (<15% TSB):")
        for idx, d in enumerate(cap["differential_picks"][:3], start=1):
            ha = "H" if d["home"] else "A"
            print(
                f"  #{idx} {d['web_name']} ({d['club_short']}, {d['pos']}, £{d['price']}m, {d['tsb']}% TSB, xMin {d['xmin']:.1f}) "
                f"vs {d['opp']} ({ha}, FDR {d['fdr']}) — {d['xp']:.2f} xP | Mult {d['opp_mult']:.2f}x"
            )

    lt = cap.get("long_term") or {}
    lt_holders = lt.get("top_5gw_holders") or []
    if lt_holders:
        print(f"\nTOP 3 LONG-TERM 5-GW HOLDS ({lt.get('gws')}):")
        for idx, h in enumerate(lt_holders[:3], start=1):
            runs = " | ".join(f"GW{g['gw']} {g['opp']}({g['xp']:.1f})" for g in h["gw_scores"])
            print(f"  #{idx} {h['web_name']} ({h['club_short']}, {h['pos']}, £{h['price']}m) — Total {h['total_5gw_xp']:.2f} xP (Avg {h['avg_xp']:.2f}) | {runs}")
    lt_pairs = lt.get("best_rotation_pairs") or []
    if lt_pairs:
        p1 = lt_pairs[0]
        split_s = " | ".join(f"GW{s['gw']}:{s['captain_name']}({s['xp']:.1f})" for s in p1["gw_split"])
        print(f"\n#1 5-GW ROTATION PAIR: {p1['player_a']['web_name']} + {p1['player_b']['web_name']} (£{p1['combined_price']}m) — Total {p1['total_5gw_xp']:.2f} xP (Avg {p1['avg_xp']:.2f})")
        print(f"  Split: {split_s}")

    ft = payload.get("fixture_ticker") or {}
    ft_clubs = ft.get("clubs") or []
    if ft_clubs:
        print(f"\nTOP 3 EASIEST 6-GW CLUBS ({ft.get('gws')}):")
        for idx, c in enumerate(ft_clubs[:3], start=1):
            print(f"  #{idx} {c['club']} ({c['club_short']}) — Avg FDR {c['avg_fdr_6']} | Attack Ease {c['attack_ease_score']} | Home {c['home_count']} | Swing {c['swing_delta']:+.2f}")
    ft_alerts = ft.get("dgw_bgw_alerts") or []
    print(f"\nDGW / BGW ALERTS (NEXT 6 GWs): {len(ft_alerts)}")
    for a in ft_alerts[:8]:
        print(f"  GW{a['gw']} {a['club_short']} {a['type']} ({', '.join(a['opponents']) if a['opponents'] else 'Blank'})")

    lgw = payload.get("live_gw") or {}
    lmatches = lgw.get("matches") or []
    print(f"\nLIVE GW {lgw.get('gw')} SUMMARY: Safety Score (Avg)={lgw.get('average_score')} | Highest={lgw.get('highest_score')} | Finished={lgw.get('finished')} | Matches={len(lmatches)}")
    sample_count = 0
    for m in lmatches:
        bl = m.get("bonus_leaders") or []
        if bl and sample_count < 2:
            sample_count += 1
            sc = f"{m['home_score']}-{m['away_score']}" if m["home_score"] is not None else "v"
            st_lbl = "FT" if m["finished"] else ("LIVE" if m["started"] else "UPCOMING")
            bps_str = ", ".join(f"{b['web_name']} ({b['club_short']}): {b['bps']} BPS -> +{b['prov_bonus']}B" for b in bl[:4])
            print(f"  Match #{sample_count}: {m['home_short']} {sc} {m['away_short']} [{st_lbl}] | {bps_str}")

    header = (
        f"{'Name':<16} | {'Club':<4} | {'Pos':<3} | {'Min':>4} | {'Szn_xGI90':>9} | {'L5_xGI90':>8} | "
        f"{'Opp (H/A, FDR)':<14} | {'Mult':>5} | {'xP':>5} | {'Rank':>5}"
    )
    sep = "-" * len(header)

    def _fmt_diag_row(r: dict) -> str:
        name = str(r.get("web_name", "?"))[:16]
        club = str(r.get("club_short", "?"))[:4]
        pos = str(r.get("pos", "?"))[:3]
        mins = int(r.get("minutes", 0))
        szn_xgi = float(r.get("szn_xgi90", float(r.get("xg_p90", 0.0)) + float(r.get("xa_p90", 0.0))))
        l5_val = r.get("l5_xgi90")
        l5_s = f"{float(l5_val):.2f}" if l5_val is not None else "<90m"
        ha = "H" if r.get("home") else "A"
        opp_s = f"{r.get('next_gw_opp', '?')} ({ha}, {int(r.get('fdr', 0))})"[:14]
        if r.get("excluded_reason") and r.get("x_att") is None:
            return (
                f"{name:<16} | {club:<4} | {pos:<3} | {mins:>4} | {szn_xgi:>9.2f} | {l5_s:>8} | "
                f"{opp_s:<14} | EXCLUDED: {r['excluded_reason']}"
            )
        rank_s = f"#{r['overall_rank']}" if r.get("overall_rank") is not None else "EX"
        tail = f"  [{r['excluded_reason']}]" if r.get("excluded_reason") else ""
        return (
            f"{name:<16} | {club:<4} | {pos:<3} | {mins:>4} | {szn_xgi:>9.2f} | {l5_s:>8} | "
            f"{opp_s:<14} | {float(r.get('opp_mult', 1.0)):>4.2f}x | {float(r.get('xp', 0.0)):>5.2f} | {rank_s:>5}{tail}"
        )

    top10_bd = summary.get("top10_breakdown") or []
    print(f"\nTOP 10 PROJECTED xP (GW {cap['gw']}):")
    print(header)
    print(sep)
    for r in top10_bd:
        print(_fmt_diag_row(r))

    diag = summary.get("captaincy_diagnostics") or []
    print(f"\nWATCHLIST CHECK (THIAGO / HAVERTZ / JOAO PEDRO / HAALAND / SALAH / HINSHELWOOD):")
    print(header)
    print(sep)
    if not diag:
        print("  (No matching players found in bootstrap-static)")
    for d in diag:
        print(_fmt_diag_row(d))

    if removed:
        print(f"\nLEGACY FILES REMOVED ({len(removed)}): {', '.join(removed)}")
    print(f"\n{'=' * 78}\n")


def main() -> int:
    parser = argparse.ArgumentParser(description="Build 100% live FPL Spatial dataset.")
    parser.add_argument("--min-minutes", type=float, default=90.0, help="Minimum minutes (default: 90).")
    parser.add_argument("--timeout", type=int, default=10, help="HTTP timeout in seconds (default: 10).")
    parser.add_argument("--entry-id", type=int, default=None, help="Optional local-only FPL Entry ID to prefill squad.")
    args = parser.parse_args()

    payload, summary = build_payload(min_minutes=args.min_minutes, timeout=args.timeout, entry_id=args.entry_id)
    if payload is None or summary is None:
        return 1

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = OUT_PATH.with_suffix(".json.tmp")
    tmp_path.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp_path.replace(OUT_PATH)

    removed = cleanup_legacy_files()
    log(f"wrote {OUT_PATH} ({OUT_PATH.stat().st_size / 1024.0:.1f} KB)")
    print_summary(payload, summary, removed)
    return 0


if __name__ == "__main__":
    sys.exit(main())
