"""Offline Press Room & Club Press Reliability ML Engine for FPL Tracker.

Consumes strictly the already-fetched official FPL ``bootstrap-static`` JSON
passed in memory from ``build_fpl_data.py`` — zero external network calls,
zero XML parsing, zero new dependencies (stdlib + numpy + scikit-learn only).

Models:
  1. NLP Claim Classifier: TF-IDF (1–2 grams) + Logistic Regression trained on
     a balanced FPL press-news corpus to classify sanitized team-news strings
     into ``ruled_out``, ``late_fitness_test``, ``minor_knock``, or
     ``fit_returning`` and estimate ``implied_prob``.
  2. Bayesian Beta-Binomial + Brier Score Calibration: A neutral, transparent
     Bayesian prior (``alpha=3.0, beta=2.0``; weight 5.0 pseudo-observations)
     applied uniformly to every current Premier League club returned by
     ``bootstrap-static["teams"]``, updated automatically from verified
     gameweek outcomes stored in ``web/data/press_history.json`` (capped at
     512 KB and 400 records, written atomically via ``os.replace``).
"""

from __future__ import annotations

import json
import math
import os
import re
import unicodedata
from pathlib import Path

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression

MAX_NEWS_LEN = 180
MAX_PLAYER_NAME_LEN = 60
MAX_TEAM_SHORT_LEN = 4
MAX_HISTORY_BYTES = 512 * 1024
MAX_HISTORY_RECORDS = 400
MAX_PRESS_ITEMS = 60
MODEL_LABEL = "Bayesian-Calibrated NLP · Brier Score"

CLAIM_CLASSES: tuple[str, ...] = (
    "ruled_out",
    "late_fitness_test",
    "minor_knock",
    "fit_returning",
)

CLASS_ANCHOR_PROB: dict[str, float] = {
    "ruled_out": 0.04,
    "late_fitness_test": 0.48,
    "minor_knock": 0.74,
    "fit_returning": 0.91,
}

DOUBT_SCALE: dict[str, float] = {
    "ruled_out": 0.25,
    "late_fitness_test": 1.00,
    "minor_knock": 0.75,
    "fit_returning": 0.55,
}

# Neutral, transparent Bayesian Beta-Binomial prior applied uniformly to every club
# returned by bootstrap-static["teams"] (total weight = 5.0, baseline = 60% Mixed).
PRIOR_ALPHA = 3.0
PRIOR_BETA = 2.0
PRIOR_BIAS = 0.0

_HTML_TAG_RE = re.compile(r"<[^>]*>")
_CTRL_BIDI_RE = re.compile(r"[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]+")
_WHITESPACE_RE = re.compile(r"\s+")
_DATE_RE = re.compile(r"^(\d{4}-\d{2}-\d{2})")

_HARD_OUT_RE = re.compile(
    r"\b(ruled out|out for|sidelined|suspended|suspension|ineligible|surgery|"
    r"cruciate|acl|fracture|broken|red card|five yellow|5 yellow|ten yellow|10 yellow|"
    r"season[- ]ending|expected back|unknown return date)\b",
    re.IGNORECASE,
)

_DEPARTURE_RE = re.compile(
    r"\b(has joined|joined .* on loan|loaned to|loan spell|permanently joined|"
    r"transfer completed|transferred to|departed the club|left the club|contract terminated)\b",
    re.IGNORECASE,
)

# Balanced labeled FPL team-news corpus (16 examples per class = 64 total).
_TRAINING_CORPUS: list[tuple[str, str]] = [
    # ruled_out
    ("Ruled out for several weeks with a hamstring injury", "ruled_out"),
    ("Suspended until next gameweek after receiving a red card", "ruled_out"),
    ("Out for the rest of the season following knee surgery", "ruled_out"),
    ("Ineligible to face parent club", "ruled_out"),
    ("Expected back next month after ankle ligament damage", "ruled_out"),
    ("Sidelined with a calf strain, unknown return date", "ruled_out"),
    ("Thigh injury, expected back in late January", "ruled_out"),
    ("Suspended after collecting five yellow cards", "ruled_out"),
    ("Out for three weeks with a groin tear", "ruled_out"),
    ("Broken metatarsal, ruled out until February", "ruled_out"),
    ("Cruciate ligament injury, long term absence", "ruled_out"),
    ("Concussion protocol, unavailable for this match", "ruled_out"),
    ("Hamstring surgery, expected back in March", "ruled_out"),
    ("Not in contention for the weekend fixture, still recovering", "ruled_out"),
    ("Shoulder dislocation, ruled out of upcoming gameweek", "ruled_out"),
    ("Suspended for violent conduct, 3 match ban", "ruled_out"),
    # late_fitness_test
    ("50% chance of playing due to a hamstring tightness", "late_fitness_test"),
    ("Will be assessed before kickoff after missing training", "late_fitness_test"),
    ("Late fitness test required ahead of the weekend match", "late_fitness_test"),
    ("Doubtful with illness, decision to be made tomorrow", "late_fitness_test"),
    ("50% chance of playing, ankle injury touch and go", "late_fitness_test"),
    ("Need to assess him after the final training session", "late_fitness_test"),
    ("50% chance of playing, calf issue still being monitored", "late_fitness_test"),
    ("Major doubt with muscle fatigue ahead of deadline", "late_fitness_test"),
    ("Undergoing assessment following a knock in midweek", "late_fitness_test"),
    ("Touch and go for Saturday, club awaiting medical update", "late_fitness_test"),
    ("50% chance of playing with a groin strain", "late_fitness_test"),
    ("Doubtful for the game, has not trained fully yet", "late_fitness_test"),
    ("Questionable availability due to a virus this week", "late_fitness_test"),
    ("We will see how he reacts tomorrow before making a call", "late_fitness_test"),
    ("50% chance of playing, back stiffness", "late_fitness_test"),
    ("Late check needed on knee swelling before selection", "late_fitness_test"),
    # minor_knock
    ("75% chance of playing with a minor knock", "minor_knock"),
    ("Slight knock in training, expected to be involved", "minor_knock"),
    ("75% chance of playing, illness easing ahead of match", "minor_knock"),
    ("Picked up a small bruise, should be fine for the weekend", "minor_knock"),
    ("Minor calf tightness, back on the grass today", "minor_knock"),
    ("75% chance of playing, dead leg precautionary", "minor_knock"),
    ("Slight hamstring fatigue but likely available", "minor_knock"),
    ("Recovered from minor illness, partial training completed", "minor_knock"),
    ("75% chance of playing, minor knee issue", "minor_knock"),
    ("Nursing a minor ankle knock, hopeful to play some part", "minor_knock"),
    ("Minor back spasm, expected to travel with the squad", "minor_knock"),
    ("Small knock late in the previous match, nothing serious", "minor_knock"),
    ("75% chance of playing, knock expected to clear", "minor_knock"),
    ("Slight thigh issue, monitored closely but positive signs", "minor_knock"),
    ("Minor foot soreness, anticipated to make matchday squad", "minor_knock"),
    ("Managed minutes this week due to a minor knock", "minor_knock"),
    # fit_returning
    ("Back in full training and available for selection", "fit_returning"),
    ("Cleared to play after recovering from injury", "fit_returning"),
    ("Available again following suspension", "fit_returning"),
    ("Returned to team training and in contention to start", "fit_returning"),
    ("100% fit and ready for the weekend fixture", "fit_returning"),
    ("Passed fitness check, fully recovered from hamstring issue", "fit_returning"),
    ("Back on the pitch and expected to be in the squad", "fit_returning"),
    ("Recovered completely and trained all week without issue", "fit_returning"),
    ("Returning to the squad after overcoming illness", "fit_returning"),
    ("Available for selection, declared fit by the club", "fit_returning"),
    ("Full training completed, positive return ahead of gameweek", "fit_returning"),
    ("Green light from medical staff, ready to feature", "fit_returning"),
    ("Suspension served, back in contention immediately", "fit_returning"),
    ("Fit again and pushing for a starting place", "fit_returning"),
    ("Returned from international duty with no injury concerns", "fit_returning"),
    ("Rejoined main group training and feeling sharp", "fit_returning"),
]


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


def sanitize_news_text(raw: object, max_len: int = MAX_NEWS_LEN) -> str:
    """Strip HTML tags, control/bidi/zero-width chars, collapse whitespace, cap length."""
    if raw is None:
        return ""
    s = str(raw)
    s = _HTML_TAG_RE.sub(" ", s)
    s = _CTRL_BIDI_RE.sub("", s)
    s = "".join(ch for ch in s if unicodedata.category(ch) not in ("Cc", "Cf"))
    s = _WHITESPACE_RE.sub(" ", s).strip()
    if len(s) > max_len:
        s = s[:max_len].rstrip()
    return s


def sanitize_date(raw: object) -> str:
    """Extract leading YYYY-MM-DD date string or return empty string."""
    if raw is None:
        return ""
    s = sanitize_news_text(raw, max_len=32)
    m = _DATE_RE.match(s)
    return m.group(1) if m else ""


def _extract_clubs(
    boot: dict,
    teams_by_id: dict[int, tuple[str, str]],
) -> dict[int, tuple[str, str]]:
    """Derive current Premier League clubs strictly from bootstrap-static['teams']."""
    clubs: dict[int, tuple[str, str]] = {}
    raw_teams = boot.get("teams") if isinstance(boot.get("teams"), list) else []
    for t in raw_teams:
        if not isinstance(t, dict):
            continue
        tid = _si(t.get("id"), -1)
        if tid < 1:
            continue
        short_name = sanitize_news_text(t.get("short_name"), max_len=MAX_TEAM_SHORT_LEN).upper()
        club_name = sanitize_news_text(t.get("name"), max_len=MAX_PLAYER_NAME_LEN) or short_name
        if short_name:
            clubs[tid] = (club_name, short_name)

    if clubs:
        return clubs

    for tid, (club_name, short_name) in teams_by_id.items():
        if tid < 1:
            continue
        s_short = sanitize_news_text(short_name, max_len=MAX_TEAM_SHORT_LEN).upper()
        s_name = sanitize_news_text(club_name, max_len=MAX_PLAYER_NAME_LEN) or s_short
        if s_short:
            clubs[tid] = (s_name, s_short)
    return clubs


class _PressClaimClassifier:
    """Deterministic TF-IDF (1-2 gram) + Logistic Regression FPL claim classifier."""

    def __init__(self) -> None:
        texts = [t for t, _ in _TRAINING_CORPUS]
        labels = [lbl for _, lbl in _TRAINING_CORPUS]
        self._vectorizer = TfidfVectorizer(
            ngram_range=(1, 2),
            lowercase=True,
            sublinear_tf=True,
            token_pattern=r"(?u)\b[a-z0-9%]{2,}\b",
        )
        X = self._vectorizer.fit_transform(texts)
        self._clf = LogisticRegression(C=3.0, max_iter=500, random_state=42)
        self._clf.fit(X, labels)
        self._classes: list[str] = [str(c) for c in self._clf.classes_]

    def classify(
        self,
        news_text: str,
        official_chance: int | None,
        status: str,
    ) -> tuple[str, float]:
        doc = news_text
        if official_chance is not None and len(doc.split()) < 4:
            doc = f"{doc} {official_chance}% chance"

        probs = self._clf.predict_proba(self._vectorizer.transform([doc]))[0]
        class_probs = {cls: float(p) for cls, p in zip(self._classes, probs)}

        best_class = max(CLAIM_CLASSES, key=lambda c: class_probs.get(c, 0.0))
        nlp_prob = sum(class_probs.get(c, 0.0) * CLASS_ANCHOR_PROB[c] for c in CLAIM_CLASSES)

        if official_chance is not None and 0 <= official_chance <= 100:
            implied_prob = 0.65 * nlp_prob + 0.35 * (float(official_chance) / 100.0)
        else:
            implied_prob = nlp_prob

        # Deterministic hard-out guard for unambiguous official 0% flags.
        if official_chance == 0 and (status in ("i", "s", "n") or _HARD_OUT_RE.search(news_text)):
            best_class = "ruled_out"
            implied_prob = min(implied_prob, 0.08)

        implied_prob = max(0.02, min(0.96, implied_prob))
        return best_class, round(implied_prob, 4)


def _validate_history_record(item: object) -> dict | None:
    if not isinstance(item, dict):
        return None
    gw = _si(item.get("gw"), 0)
    player_id = _si(item.get("player_id"), 0)
    team_id = _si(item.get("team_id"), 0)
    team_short = sanitize_news_text(item.get("team_short"), max_len=MAX_TEAM_SHORT_LEN).upper()
    club_name = sanitize_news_text(item.get("club_name") or team_short, max_len=MAX_PLAYER_NAME_LEN)
    claim_class = str(item.get("claim_class") or "")
    implied_prob = _sf(item.get("implied_prob"), -1.0)
    actual_raw = item.get("actual_played")

    if gw < 1 or gw > 38 or player_id < 1 or team_id < 1 or not team_short or not club_name:
        return None
    if claim_class not in CLAIM_CLASSES:
        return None
    if implied_prob < 0.0 or implied_prob > 1.0:
        return None
    if actual_raw is None:
        actual_played: int | None = None
    elif actual_raw in (0, 1) and not isinstance(actual_raw, bool):
        actual_played = int(actual_raw)
    else:
        return None

    return {
        "gw": gw,
        "player_id": player_id,
        "team_id": team_id,
        "team_short": team_short,
        "club_name": club_name,
        "claim_class": claim_class,
        "implied_prob": round(implied_prob, 4),
        "actual_played": actual_played,
    }


def load_press_history(path: Path) -> list[dict]:
    """Defensively load bounded press history; reset to [] on any corruption/oversize."""
    try:
        if not path.exists() or path.is_symlink() or not path.is_file():
            return []
        if path.stat().st_size > MAX_HISTORY_BYTES:
            return []
        raw_text = path.read_text(encoding="utf-8")
        data = json.loads(raw_text)
    except (OSError, UnicodeDecodeError, json.JSONDecodeError, ValueError):
        return []

    if not isinstance(data, list):
        return []

    valid: list[dict] = []
    for item in data:
        rec = _validate_history_record(item)
        if rec is not None:
            valid.append(rec)
    return valid[-MAX_HISTORY_RECORDS:]


def save_press_history(path: Path, records: list[dict]) -> None:
    """Persist bounded press history atomically via temp file + os.replace.

    Prefers keeping resolved outcomes over older pending records when trimming
    to MAX_HISTORY_RECORDS / MAX_HISTORY_BYTES so calibration data is not lost.
    """
    if len(records) > MAX_HISTORY_RECORDS:
        resolved = [r for r in records if r.get("actual_played") in (0, 1)]
        pending = [r for r in records if r.get("actual_played") not in (0, 1)]
        keep_resolved = resolved[-MAX_HISTORY_RECORDS:]
        remaining = MAX_HISTORY_RECORDS - len(keep_resolved)
        keep_pending = pending[-remaining:] if remaining > 0 else []
        trimmed = sorted(keep_resolved + keep_pending, key=lambda r: (r["gw"], r["player_id"]))
    else:
        trimmed = list(records)
    serialized = json.dumps(trimmed, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    while len(serialized) > MAX_HISTORY_BYTES and trimmed:
        drop_idx = next(
            (idx for idx, r in enumerate(trimmed) if r.get("actual_played") not in (0, 1)),
            0,
        )
        trimmed.pop(drop_idx)
        serialized = json.dumps(trimmed, ensure_ascii=False, separators=(",", ":")).encode("utf-8")

    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_name(f".{path.name}.tmp")
    tmp_path.write_bytes(serialized)
    os.replace(tmp_path, path)


def build_press_room(
    boot: dict,
    teams_by_id: dict[int, tuple[str, str]],
    live_by_gw: dict[int, dict[int, dict]],
    finished_gws: list[int],
    current_gw: int,
    next_gw: int,
    history_path: Path,
) -> dict:
    """Run offline NLP claim classification + Bayesian Brier calibration and update history."""
    clf = _PressClaimClassifier()
    clubs_by_id = _extract_clubs(boot, teams_by_id)
    history = load_press_history(history_path)
    finished_set = {int(gw) for gw in finished_gws if isinstance(gw, int) or str(gw).isdigit()}

    # Refresh club names from live bootstrap-static["teams"] and backfill finished GWs.
    for rec in history:
        live_club = clubs_by_id.get(rec["team_id"])
        if live_club is not None:
            rec["club_name"] = live_club[0]
            rec["team_short"] = live_club[1]
        if rec["actual_played"] is not None:
            continue
        gw = rec["gw"]
        if gw in finished_set and gw in live_by_gw and live_by_gw[gw]:
            stats = live_by_gw[gw].get(rec["player_id"])
            if isinstance(stats, dict):
                minutes = _si(stats.get("minutes"), 0)
                rec["actual_played"] = 1 if minutes > 0 else 0
            else:
                # Player absent from finished GW live feed did not feature.
                rec["actual_played"] = 0

    # 2. Extract and classify active player press/team-news items from bootstrap-static.
    target_gw = next_gw if 1 <= next_gw <= 38 else (current_gw if 1 <= current_gw <= 38 else 1)
    history_index: dict[tuple[int, int], int] = {
        (rec["gw"], rec["player_id"]): idx for idx, rec in enumerate(history)
    }

    raw_items: list[tuple[tuple[str, float, int], dict]] = []
    elements = boot.get("elements") if isinstance(boot.get("elements"), list) else []

    for el in elements:
        if not isinstance(el, dict):
            continue
        status = sanitize_news_text(el.get("status") or "a", max_len=4).lower() or "a"
        if status == "u":
            continue

        news_text = sanitize_news_text(el.get("news"), max_len=MAX_NEWS_LEN)
        if not news_text:
            continue
        if _DEPARTURE_RE.search(news_text):
            continue

        player_id = _si(el.get("id"), 0)
        team_id = _si(el.get("team"), -1)
        team_info = clubs_by_id.get(team_id)
        if player_id < 1 or team_info is None:
            continue

        club_name, team_short = team_info
        if not team_short:
            continue

        player_name = sanitize_news_text(el.get("web_name"), max_len=MAX_PLAYER_NAME_LEN)
        if not player_name:
            player_name = sanitize_news_text(el.get("second_name"), max_len=MAX_PLAYER_NAME_LEN) or f"Player #{player_id}"

        chance_raw = el.get("chance_of_playing_next_round")
        official_chance: int | None
        if chance_raw is None or chance_raw == "":
            official_chance = None
        else:
            official_chance = max(0, min(100, _si(chance_raw, 0)))

        news_date = sanitize_date(el.get("news_added"))
        claim_class, implied_prob = clf.classify(news_text, official_chance, status)

        # Record pre-deadline claim for self-supervised verification in future GWs.
        key = (target_gw, player_id)
        claim_rec = {
            "gw": target_gw,
            "player_id": player_id,
            "team_id": team_id,
            "team_short": team_short,
            "club_name": club_name,
            "claim_class": claim_class,
            "implied_prob": implied_prob,
            "actual_played": None,
        }
        if key in history_index:
            existing = history[history_index[key]]
            if existing["actual_played"] is None:
                history[history_index[key]] = claim_rec
        else:
            history_index[key] = len(history)
            history.append(claim_rec)

        tsb = _sf(el.get("selected_by_percent"), 0.0)
        total_pts = _si(el.get("total_points"), 0)
        sort_key = (news_date, tsb, total_pts)

        raw_items.append((
            sort_key,
            {
                "player_id": player_id,
                "player_name": player_name,
                "team_short": team_short,
                "club_name": club_name,
                "news_text": news_text,
                "news_date": news_date,
                "claim_class": claim_class,
                "official_chance": official_chance,
                "implied_prob": implied_prob,
            },
        ))

    # Persist bounded history atomically (defensive: never fail full pipeline if read-only).
    try:
        save_press_history(history_path, history)
    except OSError:
        pass

    # 3. Bayesian Beta-Binomial + Brier Score calibration per club (neutral prior).
    verified_by_team: dict[str, list[dict]] = {}
    total_verified = 0
    for rec in history:
        if rec["actual_played"] in (0, 1):
            verified_by_team.setdefault(rec["team_short"], []).append(rec)
            total_verified += 1

    club_stats: dict[str, dict] = {}
    clubs_out: list[dict] = []

    for team_id, (club_name, team_short) in clubs_by_id.items():
        if not team_short:
            continue
        verified = verified_by_team.get(team_short, [])
        n_ver = len(verified)

        sum_se = 0.0
        sum_acc = 0.0
        sum_diff = 0.0
        for rec in verified:
            p = float(rec["implied_prob"])
            y = float(rec["actual_played"])
            se = (p - y) ** 2
            sum_se += se
            sum_acc += (1.0 - se)
            sum_diff += (y - p)

        post_alpha = PRIOR_ALPHA + sum_acc
        post_beta = PRIOR_BETA + sum_se
        brier_score = post_beta / (post_alpha + post_beta)
        reliability_pct = int(max(15, min(98, round(100.0 * (1.0 - brier_score)))))

        if reliability_pct >= 72:
            tier = "High"
        elif reliability_pct >= 52:
            tier = "Mixed"
        else:
            tier = "Low"

        prior_n = PRIOR_ALPHA + PRIOR_BETA
        post_bias = (prior_n * PRIOR_BIAS + sum_diff) / (prior_n + float(n_ver))

        stat = {
            "team_short": team_short,
            "club_name": club_name,
            "reliability_pct": reliability_pct,
            "honesty_pct": reliability_pct,
            "reliability_tier": tier,
            "verified_samples": n_ver,
            "post_bias": post_bias,
        }
        club_stats[team_short] = stat
        clubs_out.append({
            "team_short": team_short,
            "club_name": club_name,
            "reliability_pct": reliability_pct,
            "honesty_pct": reliability_pct,
            "reliability_tier": tier,
            "verified_samples": n_ver,
        })

    clubs_out.sort(key=lambda c: (-c["reliability_pct"], c["club_name"]))

    # 4. Compute calibrated ml_play_prob for each press item.
    raw_items.sort(key=lambda pair: pair[0], reverse=True)
    items_out: list[dict] = []
    for _, item in raw_items[:MAX_PRESS_ITEMS]:
        tshort = item["team_short"]
        cstat = club_stats.get(tshort)
        if cstat is None:
            continue

        claim_class = item["claim_class"]
        implied_prob = float(item["implied_prob"])
        reliability_pct = int(cstat["reliability_pct"])
        post_bias = float(cstat["post_bias"])
        scale = DOUBT_SCALE.get(claim_class, 0.75)
        uncertainty_lift = 0.08 * scale * (1.0 - reliability_pct / 100.0) if post_bias > 0.0 else 0.0
        adj = implied_prob + scale * post_bias + uncertainty_lift
        ml_play_prob = int(round(max(0.01, min(0.98, adj)) * 100.0))

        official_chance = item["official_chance"]
        if claim_class == "ruled_out" and official_chance == 0:
            low_txt = item["news_text"].lower()
            if "suspend" in low_txt or "ineligible" in low_txt:
                ml_play_prob = min(ml_play_prob, 2)
            else:
                ml_play_prob = min(ml_play_prob, 10)

        items_out.append({
            "player_id": item["player_id"],
            "player_name": item["player_name"],
            "team_short": tshort,
            "club_name": item["club_name"],
            "news_text": item["news_text"],
            "news_date": item["news_date"],
            "claim_class": claim_class,
            "official_chance": official_chance,
            "ml_play_prob": ml_play_prob,
            "reliability_pct": reliability_pct,
            "honesty_pct": reliability_pct,
            "reliability_tier": cstat["reliability_tier"],
            "verified_samples": int(cstat["verified_samples"]),
        })

    return {
        "model_label": MODEL_LABEL,
        "verified_samples": total_verified,
        "model_summary": (
            "TF-IDF + Logistic Regression NLP claim classifier with neutral Bayesian "
            f"Beta-Binomial Brier Score calibration across {len(clubs_out)} live clubs "
            f"({total_verified} verified GW outcomes)."
        ),
        "clubs": clubs_out,
        "items": items_out,
    }
