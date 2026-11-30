"""Seeded Python expectations for the TypeScript and PostgreSQL audit runners."""
from datetime import date
import json
import random

from finance import budget
from knowledge import posterior, timestamp
from planning import ability, calendar_capacity, rank, target, window_change
from questions import aggregate_essay_evidence, fingerprint, task1_features, task2_features
from scoring import task_score, writing_score

RNG = random.Random(20261130)
targets = []
for index in range(8):
    axes = [RNG.choice([7.5, 7.9, 8, 8.15, 8.5, 9]) for _ in range(8)]
    goal = RNG.choice([8, 8.5, 8.75, 9])
    counts = [index % 4, index % 5]
    days = 10 if index % 2 else None
    targets.append({"axes": axes, "counts": counts, "goal": goal, "days": days,
                    "expected": target(axes, counts, goal, days)})
scores = []
for _ in range(32):
    first, second = [[RNG.randrange(1801) / 200 for _ in range(4)] for _ in range(2)]
    scores.append({"first": first, "second": second,
                   "expected": writing_score(task_score(first)["raw"], task_score(second)["raw"])})
knowledge = []
inputs = [[.5, 1, 1, .1, .12, .08, False], [.5, 0, 1, .1, .12, .08, True],
          [0, 1, 1, .1, .12, .08, False], [1, 0, 1, .1, .12, .08, True],
          [1e-30, 1, 0, .1, .12, .08, True], [1e-100, .5, 1, .25, .12, .08, False]]
for _ in range(64):
    inputs.append([RNG.random(), RNG.random(), RNG.random(), RNG.choice([.1, .25, .5]), .12, .08, RNG.choice([True, False])])
for args in inputs:
    knowledge.append({"input": args, "expected": posterior(*args)})

answer = "Governments should invest in railways."
question = {"taskType": "task2", "questionType": "agree_disagree", "promptLead": "Ｔransport costs  £5 per trip.",
            "promptDetail": "To what extent do you agree or disagree?"}
chart_question = {"taskType": "task1", "questionType": "line_graph", "promptLead": "Output from 2010 to 2020",
                  "promptDetail": "Compare the figures in GWh.",
                  "chartSpec": {"kind": "line", "series": [{"id": "a", "name": "City", "values": [4.25, 5.5]}],
                                "xAxis": {"categories": ["2010", "2020"]}, "yAxis": {"unit": "GWh"}}}
observations = [{"skill": "t2_position", "start": 0, "end": len(answer), "e": e, "r": .9} for e in (1, 0, .5)]
calendar = {"from": "2026-12-01", "through": "2026-12-15", "days": [1, 3, 5], "minutes": 45,
            "reserved": {"2026-12-02": 5}, "exam": "2026-12-12"}
calendar_result = calendar_capacity(date.fromisoformat(calendar["from"]), date.fromisoformat(calendar["through"]),
                                    calendar["days"], calendar["minutes"], calendar["reserved"],
                                    date.fromisoformat(calendar["exam"]))
essay_days = ["2026-11-29T15:59:59Z", "2026-11-29T16:00:00Z", "2026-11-15T16:00:00Z",
              "2026-11-14T16:00:00Z"]
rated = [{"task": task, "at": at, "availableAt": at, "criteria": [6 + (i < 2)] * 4,
          "reliability": .8 + .05 * i} for task in ("task1", "task2") for i, at in enumerate(essay_days)]
now = timestamp("2026-11-29T17:00:00Z")
as_dates = [{**row, "at": timestamp(row["at"]), "availableAt": timestamp(row["availableAt"])} for row in rated]
analytics = [{"task": row["task"], "day": date.fromisoformat(day), "score": row["criteria"][0]}
             for row, day in zip(rated, ["2026-11-29", "2026-11-30", "2026-11-16", "2026-11-15"] * 2)]
features = [{"value": .75, "mastery": .6, "contribution": .2, "overdue": 1, "interval": 3}]
quota_args = ["120", "4", "7", "2", "3", ".35", "30"]
quota = budget(*quota_args)
result = {"scores": scores, "targets": targets, "knowledge": knowledge,
          "questions": [{"question": q, "expected": fingerprint(q)} for q in (question, chart_question)],
          "features": task2_features(question["questionType"]),
          "task1Features": task1_features(chart_question),
          "evidence": {"quote": answer, "expected": aggregate_essay_evidence(observations)},
          "calendar": {**calendar, "expected": calendar_result},
          "rank": {"features": features, "expected": rank(features, .55, 10, (.4+1+1)/3, 0)},
          "ability": {"samples": rated, "expected": ability(as_dates, now), "at": now.isoformat(),
                      "delta": window_change(analytics, date(2026, 11, 30))},
          "finance": {"inputs": quota_args, "expected": {name: str(value) for name, value in quota.items()}}}
print(json.dumps(result, ensure_ascii=False))
