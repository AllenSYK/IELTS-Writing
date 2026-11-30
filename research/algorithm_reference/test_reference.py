from datetime import timedelta
from decimal import Decimal
import unittest
from zoneinfo import ZoneInfo

from calibration import pool_outcomes, probability_metrics, prequential, recommendation_outcomes
from finance import ai_cost, budget, rolling_admission
from knowledge import decay, posterior, replay, review_step, timestamp
from scoring import agreement, task_score


class AlgorithmReferences(unittest.TestCase):
    def test_bkt_decay_and_evidence(self):
        self.assertEqual([decay(.8, days) for days in [-1, 0, 60, 120]], [.8, .8, .4, .2])
        self.assertGreater(posterior(.5, 1, .9), .5)
        self.assertLess(posterior(.5, 0, .9), .5)
        self.assertEqual(posterior(.5, 1, 0, feedback=True), .5)
        now = timestamp("2026-11-30T16:00:00Z")
        row = {"id": "1", "at": now, "observed": 1, "reliability": 1, "independent": True, "question": "one"}
        initial = replay([], now)
        self.assertEqual(initial["confidence"], 0)
        self.assertEqual(initial["stage"], "unassessed")
        self.assertEqual(replay([row, row], now), replay([row], now))
        self.assertEqual(replay([row], now)["stage"], "consolidating")

    def test_review_and_business_day(self):
        stage = 0
        observed = []
        for _ in range(6):
            stage, days = review_step(stage, 1)
            observed.append(days)
        self.assertEqual(observed, [1, 3, 7, 14, 30, 30])
        self.assertEqual(review_step(stage, 0, feedback=False), (0, 0))
        self.assertEqual(review_step(stage, 0), (0, 1))
        before = timestamp("2026-12-31T15:59:59Z")
        after = timestamp("2026-12-31T16:00:00Z")
        self.assertEqual(str(before.astimezone(ZoneInfo("Asia/Shanghai")).date()), "2026-12-31")
        self.assertEqual(str(after.astimezone(ZoneInfo("Asia/Shanghai")).date()), "2027-01-01")
        self.assertEqual(before.astimezone(ZoneInfo("America/Los_Angeles")).date(),
                         after.astimezone(ZoneInfo("America/Los_Angeles")).date())
        march = timestamp("2026-03-29T16:00:00Z")
        self.assertEqual(march.astimezone(ZoneInfo("Europe/London")).hour, 17)
        self.assertEqual(march.astimezone(ZoneInfo("Asia/Shanghai")).hour, 0)

    def test_agreement_and_forward_holdout(self):
        self.assertIsNone(task_score([None, 5, 6, 7]))
        self.assertIsNone(task_score([float("inf")] * 4))
        self.assertEqual(agreement([(5, 5), (6, 6)])["qwk"], 1)
        self.assertAlmostEqual(agreement([(5, 6), (6, 5)])["qwk"], -1)
        self.assertEqual(probability_metrics([(.1, 0), (.9, 1)])["auc"], 1)
        rows = [{"learner": "u", "skill": "s", "observed": 1, "reliability": .6,
                 "independent": True, "id": str(i), "at": f"2026-11-{day}T00:00:00Z"}
                for i, day in enumerate((10, 11, 12, 13))]
        result = prequential(rows, "2026-11-12T00:00:00Z")
        self.assertEqual(result["weighted"]["n"], 2)
        self.assertEqual(result["fixed"]["brier"], .25)

    def test_study_and_pool_outcomes_keep_coverage(self):
        study = [{"learner": "one", "arm": "adaptive", "minutes": 30, "completed": 1, "gain": .5}]
        self.assertEqual(recommendation_outcomes(study)["adaptive"]["gain_per_hour"], 1)
        self.assertEqual(recommendation_outcomes(study)["adaptive"]["retention"]["n"], 0)
        pool = [{"cohort": "after", "success": True, "reused": True, "latency_ms": 90,
                 "model_attempts": 0, "duplicate_attempts": 0, "rejected_attempts": 0, "provider_calls": 0}]
        self.assertEqual(pool_outcomes(pool)["after"]["hit_rate"], 1)
        self.assertIsNone(pool_outcomes(pool)["after"]["settled_cost_cny"])

    def test_decimal_budget_and_rolling_boundaries(self):
        self.assertEqual(ai_cost(150, 50, "3", "5"), Decimal(".0007"))
        self.assertIsNone(ai_cost(150, None, "3", "5"))
        limits = budget("120", "4", "7", "2", "3", ".35", "30")
        self.assertEqual(limits["safe"], Decimal(62))
        self.assertEqual(budget("10", "10", "0", "0", "0", ".35", "30")["period"], 0)
        now = timestamp("2026-11-30T16:00:00Z")
        event = {"at": now - timedelta(hours=5), "cost": limits["five"], "in_period": True}
        self.assertEqual(rolling_admission(now, [event], limits, Decimal(1)), "open")
        self.assertEqual(rolling_admission(now, [event], limits, limits["period"]), "period")
        event["at"] += timedelta(seconds=1)
        self.assertEqual(rolling_admission(now, [event], limits, Decimal(1)), "rolling")


if __name__ == "__main__":
    unittest.main()
