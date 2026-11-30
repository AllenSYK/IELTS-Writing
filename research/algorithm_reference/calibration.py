"""Forward holdout for de-identified BKT events and agreement for scored essays."""
from collections import defaultdict
import argparse
import json
import math
from decimal import Decimal
from pathlib import Path
from knowledge import PARAMETERS, decay, posterior, timestamp
from scoring import agreement_by_group


def probability_metrics(rows):
    if not rows:
        return None
    probabilities = [min(1 - 1e-12, max(1e-12, p)) for p, _ in rows]
    outcomes = [y for _, y in rows]
    groups = defaultdict(lambda: [0, 0])
    for p, y in rows:
        groups[p][y] += 1
    positives = sum(outcomes)
    negatives = len(rows) - positives
    seen_negative = 0
    concordance = 0.0
    for _, (negative, positive) in sorted(groups.items()):
        concordance += positive * (seen_negative + .5 * negative)
        seen_negative += negative
    bins = [list() for _ in range(10)]
    for p, y in rows:
        bins[min(9, int(p * 10))].append((p, y))
    return {
        "n": len(rows),
        "brier": math.fsum((p - y) ** 2 for p, y in rows) / len(rows),
        "log_loss": -math.fsum(y * math.log(p) + (1 - y) * math.log1p(-p)
                               for p, y in zip(probabilities, outcomes)) / len(rows),
        "auc": concordance / (positives * negatives) if positives and negatives else None,
        "calibration": [{"bin": i, "n": len(rows), "mean_probability": math.fsum(p for p, _ in rows) / len(rows),
                         "event_rate": sum(y for _, y in rows) / len(rows)}
                        for i, rows in enumerate(bins) if rows],
    }


def prequential(rows, cutoff):
    """Predict each eligible first answer using only events strictly earlier in time."""
    state = {}
    predictions = defaultdict(list)
    seen = set()
    cutoff = timestamp(cutoff)
    modes = ("traditional", "forgetting", "weighted")
    ordered = sorted(rows, key=lambda row: (timestamp(row["at"]), row["id"]))
    # All rows sharing a timestamp are predicted before that timestamp updates the learner.
    from itertools import groupby
    for at, events in groupby(ordered, key=lambda row: timestamp(row["at"])):
        batch = []
        for row in events:
            key = (row["learner"], row["skill"])
            identity = (*key, row["id"])
            if identity in seen:
                continue
            seen.add(identity)
            p, correct, count, last = state.get(key, ([.5] * 3, 0, 0, None))
            guess = 1 / row["choices"] if row.get("choices") else PARAMETERS["guess"]
            slip = PARAMETERS["slip"]
            observed = row["observed"]
            reliability = row["reliability"]
            if not 0 <= observed <= 1 or not 0 <= reliability <= 1:
                raise ValueError("out-of-range evidence")
            elapsed = (at - last).total_seconds() / 86400 if last else 0
            mental = [p[0], decay(p[1], elapsed), decay(p[2], elapsed)]
            if at >= cutoff and observed in (0, 1) and row.get("independent") and reliability > 0:
                y = int(observed)
                predictions["fixed"].append((.5, y))
                predictions["history"].append(((correct + 1) / (count + 2), y))
                for mode, m in zip(modes, mental):
                    predictions[mode].append((m * (1 - slip) + (1 - m) * guess, y))
            batch.append((row, key, observed, reliability, guess, slip))
        for row, key, observed, reliability, guess, slip in batch:
            if reliability == 0:
                continue
            p, correct, count, last = state.get(key, ([.5] * 3, 0, 0, None))
            elapsed = (at - last).total_seconds() / 86400 if last else 0
            for index, prior in enumerate([p[0], decay(p[1], elapsed), decay(p[2], elapsed)]):
                p[index] = posterior(prior, observed, reliability if index == 2 else 1, guess, slip,
                                     feedback=bool(row.get("feedback")))
            if row.get("independent") and observed in (0, 1):
                correct += observed
                count += 1
            state[key] = p, correct, count, at
    return {name: probability_metrics(predictions[name]) for name in ("fixed", "history", *modes)}


def recommendation_outcomes(rows):
    group = defaultdict(list)
    for row in rows:
        group[row["arm"]].append(row)
    output = {}
    for arm, samples in group.items():
        def mean(key):
            values = [row[key] for row in samples if row.get(key) is not None]
            return {"n": len(values), "mean": math.fsum(values) / len(values) if values else None}
        measured = [row for row in samples if row.get("gain") is not None and row.get("minutes", 0) > 0]
        minutes = math.fsum(row["minutes"] for row in measured)
        output[arm] = {
            "exposures": len(samples), "learners": len({row["learner"] for row in samples}),
            "completion": mean("completed"), "gain": mean("gain"), "next_correct": mean("next_correct"),
            "retention": mean("retention"), "gain_per_hour_n": len(measured),
            "gain_per_hour": 60 * math.fsum(row["gain"] for row in measured) / minutes if minutes else None,
        }
    return output


def pool_outcomes(rows):
    group = defaultdict(list)
    for row in rows:
        group[row["cohort"]].append(row)
    output = {}
    for cohort, samples in group.items():
        elapsed = sorted(r["latency_ms"] for r in samples if r.get("latency_ms") is not None)
        successful = sum(bool(r["success"]) for r in samples)
        cost = [Decimal(str(r["cost_cny"])) for r in samples if r.get("cost_cny") is not None]
        generated = sum(r["model_attempts"] for r in samples)
        output[cohort] = {
            "requests": len(samples), "successes": successful,
            "hit_rate": sum(bool(r["reused"]) and bool(r["success"]) for r in samples) / successful if successful else None,
            "rejection_rate": sum(r["rejected_attempts"] for r in samples) / generated if generated else None,
            "duplicate_rate": sum(r["duplicate_attempts"] for r in samples) / generated if generated else None,
            "provider_calls": sum(r["provider_calls"] for r in samples),
            "latency_count": len(elapsed),
            "p50_ms": elapsed[math.ceil(.5 * len(elapsed)) - 1] if elapsed else None,
            "p95_ms": elapsed[math.ceil(.95 * len(elapsed)) - 1] if elapsed else None,
            "settled_cost_count": len(cost), "settled_cost_cny": str(sum(cost, Decimal(0))) if cost else None,
        }
    return output


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("dataset", type=Path)
    args = parser.parse_args()
    data = json.loads(args.dataset.read_text())
    metadata = data["metadata"]
    if not all(metadata.get(field) for field in ("source", "window", "holdout_start")):
        raise ValueError("source, window and forward holdout_start are required")
    events = data.get("events", [])
    print(json.dumps({"metadata": metadata, "events": len(events),
                      "bkt": prequential(events, metadata["holdout_start"]),
                      "grading": agreement_by_group(data.get("ratings", [])),
                      "recommendation": recommendation_outcomes(data.get("recommendations", [])),
                      "pool": pool_outcomes(data.get("pool", []))}, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
