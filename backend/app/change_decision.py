"""Pure decision rules for two consecutive walk checkpoints.

The API must supply immutable checkpoint values and the v5.2 usual_3days rows.
Approved 2026-12-14 (FR-AD-502): while fewer than three usual days exist, only
left-right difference and rhythm CV are judged against their thresholds alone;
the other metrics show comparisons but never raise automatic notices.
Heel strike SD is the binomial standard error of the compared proportion.
"""
from dataclasses import dataclass
from math import isfinite, sqrt
from typing import Literal, Mapping

from .config import settings

MetricKey = tuple[str, str]
Direction = Literal["up", "down"]

PRIORITY: tuple[MetricKey, ...] = (
    ("stance_asym_pct", "B"), ("cycle_cv", "B"), ("cadence", "B"),
    ("stance_ms", "L"), ("stance_ms", "R"), ("heel_strike_pct", "B"),
)
RULES = {
    "stance_asym_pct": ("change", "contact_asymmetry_percent", "day"),
    "cycle_cv": ("change", "step_interval_variation_percent", "day"),
    "cadence": ("change", "steps_per_minute", "step"),
    "heel_strike_pct": ("change", "heel_strike_percent", "binomial"),
}
# FR-AD-502 temporary usual: these two metrics only, threshold without SD.
TEMPORARY_KEYS: tuple[MetricKey, ...] = (("stance_asym_pct", "B"), ("cycle_cv", "B"))


@dataclass(frozen=True)
class Usual:
    mean: float | None
    sd: float | None
    days: int
    unit: Literal["day", "step", "block", "binomial"]


@dataclass(frozen=True)
class Candidate:
    key: MetricKey
    direction: Direction
    threshold: float


def threshold(key: MetricKey, usual: Usual) -> float | None:
    metric, side = key
    if metric == "stance_ms":
        rule = settings.rules["usual_trend_min"][{"L":"stance_left_sec","R":"stance_right_sec"}[side]]
        unit = "step"
    else:
        section, name, unit = RULES[metric]
        rule = settings.rules[section]["thresholds"][name]
    mean, sd = usual.mean, usual.sd
    if usual.days != 3 or usual.unit != unit or mean is None or sd is None:
        return None
    if not isfinite(mean) or not isfinite(sd) or sd < 0:
        return None
    configured = rule["abs"] if "abs" in rule else abs(mean) * rule["pct"] / 100
    # A percentage of zero provides no meaningful absolute threshold.
    if sd == 0 and configured == 0:
        return None
    return max(configured, 2 * sd)


def candidates(
    previous: Mapping[MetricKey, float | None],
    current: Mapping[MetricKey, float | None],
    usual: Mapping[MetricKey, Usual],
    *,
    shown: frozenset[MetricKey] = frozenset(),
    remaining: int = 2,
) -> list[Candidate]:
    eligible = []
    for key in PRIORITY:
        if key in shown or key not in usual:
            continue
        old, new, baseline = previous.get(key), current.get(key), usual[key]
        boundary = threshold(key, baseline)
        if boundary is None or old is None or new is None or not isfinite(old) or not isfinite(new):
            continue
        assert baseline.mean is not None
        prior_delta, delta = old - baseline.mean, new - baseline.mean
        if abs(prior_delta) >= boundary and abs(delta) >= boundary and prior_delta * delta > 0:
            eligible.append(Candidate(key, "up" if delta > 0 else "down", boundary))
    return eligible[:max(0, min(remaining, 2))]


def binomial_usual(usual: Usual, strikes: int) -> Usual:
    """Heel strike usual SD = 100*sqrt(p(1-p)/n) for the n strikes being compared."""
    if usual.mean is None or not isfinite(usual.mean) or strikes <= 0:
        return Usual(usual.mean, None, usual.days, "binomial")
    p = min(max(usual.mean / 100, 0.0), 1.0)
    return Usual(usual.mean, 100 * sqrt(p * (1 - p) / strikes), usual.days, "binomial")


def temporary_candidates(
    previous: Mapping[MetricKey, float | None],
    current: Mapping[MetricKey, float | None],
    baseline: Mapping[MetricKey, float | None],
    *,
    shown: frozenset[MetricKey] = frozenset(),
    remaining: int = 2,
) -> list[Candidate]:
    eligible = []
    for key in TEMPORARY_KEYS:
        if key in shown:
            continue
        old, new, mean = previous.get(key), current.get(key), baseline.get(key)
        if None in (old, new, mean) or not all(isfinite(v) for v in (old, new, mean)):
            continue
        boundary = settings.rules["change"]["thresholds"][RULES[key[0]][1]]["abs"]
        prior_delta, delta = old - mean, new - mean
        if abs(prior_delta) >= boundary and abs(delta) >= boundary and prior_delta * delta > 0:
            eligible.append(Candidate(key, "up" if delta > 0 else "down", boundary))
    return eligible[:max(0, min(remaining, 2))]
