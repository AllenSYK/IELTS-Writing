"""Enumerative target oracle, decayed ability, rank formula and calendar invariants."""
from datetime import timedelta
from itertools import product
import math
from zoneinfo import ZoneInfo

WEIGHTS = (1 / 12,) * 4 + (1 / 6,) * 4
TOLERANCE = 1e-10


def ability(samples, now, zone="Asia/Shanghai"):
    zone = ZoneInfo(zone)
    today = now.astimezone(zone).date()
    result = []
    for task in ("task1", "task2"):
        weighted = [(sample["reliability"] * 2 ** (-(today - sample["at"].astimezone(zone).date()).days / 14),
                     sample["criteria"]) for sample in samples if sample["task"] == task
                    and sample["at"] <= now and sample["availableAt"] <= now and 0 < sample["reliability"] <= 1
                    and len(sample["criteria"]) == 4 and all(0 <= score <= 9 for score in sample["criteria"])]
        total = math.fsum(weight for weight, _ in weighted)
        result.extend([math.fsum(weight * axes[i] for weight, axes in weighted) / total if total else None
                       for i in range(4)])
    return result


def target(baseline, recent_counts, goal, available_days=None, limits=None):
    limits = limits or [9] * 8
    risk = [.45 / (1 + recent_counts[i // 4]) + (.35 if available_days is not None and available_days < 14 else 0)
            for i in range(8)]
    options = [[score] + [level / 2 for level in range(math.floor(2 * score + TOLERANCE) + 1,
                                                      math.floor(2 * limit + TOLERANCE) + 1)]
               for score, limit in zip(baseline, limits)]
    best = highest = None
    for axes in product(*options):
        score = math.fsum(a * w for a, w in zip(axes, WEIGHTS))
        cost = math.fsum((a - b) * (1 + r + .18 * max(0, a - 7)) + .36 * (a - b) ** 2
                         for a, b, r in zip(axes, baseline, risk))
        entry = {"score": score, "cost": cost, "values": axes}
        if highest is None or score > highest["score"] + TOLERANCE or (
            abs(score - highest["score"]) <= TOLERANCE and cost < highest["cost"]
        ):
            highest = entry
        if score + TOLERANCE >= goal and (best is None or cost < best["cost"] - TOLERANCE or
                abs(cost - best["cost"]) <= TOLERANCE and score < best["score"] - TOLERANCE):
            best = entry
    return best or highest


def contribution(mapping, gaps):
    return math.fsum(a * w * max(0, g) / 9 for a, w, g in zip(mapping, WEIGHTS, gaps))


def mastery(confidence, probability, prior):
    return confidence * probability + (1 - confidence) * prior


def rank(features, difficulty, minutes, uncertainty, repeat):
    mass = math.fsum(skill["value"] for skill in features)
    mastery_q = math.fsum(s["value"] * s["mastery"] for s in features) / mass if mass else 0
    challenge = math.exp(-(difficulty - min(1, max(0, mastery_q + .1))) ** 2 / (2 * .25 ** 2))
    benefit = math.fsum(s["value"] * s["contribution"] * (1 - s["mastery"]) *
                        (1 + .5 * min(1, max(0, s.get("overdue", 0) / max(.1, s.get("interval", 1)))))
                        for s in features)
    return challenge * benefit / (minutes / 10 + .1) + .02 * uncertainty - .03 * repeat


def calendar_capacity(start, end, days, minutes, reserved, exam=None):
    capacity = {}
    day = start
    while day <= end and (exam is None or day < exam):
        if (day.weekday() + 1) % 7 in days:
            capacity[day.isoformat()] = max(0, minutes - reserved.get(day.isoformat(), 0))
        day += timedelta(days=1)
    return capacity


def window_change(samples, today, minimum=2):
    """Compare one already-selected compatible cohort per task."""
    changes = []
    for task in ("task1", "task2"):
        group = [row for row in samples if row["task"] == task]
        current = [row["score"] for row in group if 0 <= (today - row["day"]).days < 14]
        previous = [row["score"] for row in group if 14 <= (today - row["day"]).days < 28]
        changes.append(math.fsum(current) / len(current) - math.fsum(previous) / len(previous)
                       if len(current) >= minimum and len(previous) >= minimum else None)
    return (changes[0] + 2 * changes[1]) / 3 if None not in changes else None
