"""Independent BKT using the likelihood form and explicit replay timestamps."""
from datetime import datetime
import math
from zoneinfo import ZoneInfo

PARAMETERS = {"p0": 0.50, "guess": 0.10, "slip": 0.12, "learn": 0.08, "half_life": 60}
REVIEW_DAYS = (1, 3, 7, 14, 30)


def decay(probability, elapsed_days, half_life=60):
    return probability * 2 ** (-max(0, elapsed_days) / half_life)


def posterior(prior, observed, reliability, guess=.10, slip=.12, learn=.08, feedback=False):
    for value in (prior, observed, reliability, learn):
        if not 0 <= value <= 1:
            raise ValueError("expected probability in [0, 1]")
    if not 0 < guess < 1 or not 0 < slip < 1:
        raise ValueError("guess and slip must be in (0, 1)")
    known = ((1 - slip) ** observed * slip ** (1 - observed)) ** reliability
    unknown = (guess ** observed * (1 - guess) ** (1 - observed)) ** reliability
    score = prior * known / (prior * known + (1 - prior) * unknown)
    return score + ((1 - score) * learn * reliability * observed if feedback else 0)


def replay(events, as_of, params=PARAMETERS):
    """Each event represents an independent opportunity or an already-aggregated essay skill."""
    probability, last, effective = params["p0"], None, 0.0
    correct = []
    seen = set()
    for event in sorted(events, key=lambda event: (event["at"], event["id"])):
        if event["id"] in seen or event["at"] > as_of or event["reliability"] == 0:
            continue
        seen.add(event["id"])
        if last:
            probability = decay(probability, (event["at"] - last).total_seconds() / 86400, params["half_life"])
        probability = posterior(
            probability, event["observed"], event["reliability"],
            event.get("guess", params["guess"]), params["slip"], params["learn"], event.get("feedback", False),
        )
        last = event["at"]
        effective += event["reliability"]
        if event.get("independent"):
            if event["observed"] == 0:
                correct.clear()
            elif event["observed"] == 1:
                correct.append(event)
    dates = {event["at"].astimezone(ZoneInfo("Asia/Shanghai")).date() for event in correct}
    probability = decay(probability, (as_of - last).total_seconds() / 86400, params["half_life"]) if last else probability
    mastery = len({e["question"] for e in correct}) >= 3 and len(dates) >= 2 and (
        correct[-1]["at"] - correct[0]["at"]
    ).total_seconds() >= 7 * 86400 and any(e.get("transfer") for e in correct)
    stage = "unassessed" if not last else "weak" if probability < .5 else "mastered" if probability >= .8 and mastery else "consolidating"
    return {"p": probability, "confidence": -math.expm1(-effective / 3), "stage": stage}


def timestamp(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def review_step(stage, score, independent=True, feedback=True, previous_due_days=None):
    if score == 0:
        return 0, 1 if feedback else 0
    if score == 1 and independent:
        next_stage = min(stage + 1, len(REVIEW_DAYS))
        return next_stage, REVIEW_DAYS[next_stage - 1]
    return stage, min(1, previous_due_days) if previous_due_days is not None else 1
