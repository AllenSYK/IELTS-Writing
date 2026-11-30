"""Independent raw IELTS aggregation, half-band display and human agreement."""
import math


def display_band(score):
    return math.floor(2 * score + 0.5) / 2


def task_score(criteria):
    if len(criteria) != 4 or any(
        isinstance(score, bool) or not isinstance(score, (int, float))
        or not math.isfinite(score) or not 0 <= score <= 9 for score in criteria
    ):
        return None
    raw = math.fsum(criteria) / 4
    return {"raw": raw, "display": display_band(raw)}


def writing_score(first, second):
    if first is None or second is None:
        return None
    raw = (first + 2 * second) / 3
    return {"raw": raw, "display": display_band(raw)}


def agreement(pairs):
    """Rows are (machine, human) on the 0–9 band scale. QWK uses 19 half bands."""
    if not pairs:
        return None
    if any(not math.isfinite(x) or not 0 <= x <= 9 for pair in pairs for x in pair):
        raise ValueError("scores must be in [0, 9]")
    n = len(pairs)
    errors = [machine - human for machine, human in pairs]
    observed = [(int(2 * display_band(a)), int(2 * display_band(b))) for a, b in pairs]
    left = [sum(a == i for a, _ in observed) for i in range(19)]
    right = [sum(b == j for _, b in observed) for j in range(19)]
    expected = sum(left[i] * right[j] * (i - j) ** 2 for i in range(19) for j in range(19)) / n
    return {
        "count": n, "mae": math.fsum(map(abs, errors)) / n,
        "rmse": math.sqrt(math.fsum(x * x for x in errors) / n),
        "meanBias": math.fsum(errors) / n,
        "exact": sum(a == b for a, b in observed) / n,
        "withinHalf": sum(abs(a - b) <= 1 for a, b in observed) / n,
        "qwk": 1 - sum((a - b) ** 2 for a, b in observed) / expected if expected else None,
    }


def agreement_by_group(rows):
    """Rows use task, dimension, machine, human; numeric groups use human bands."""
    groups = {}
    for row in rows:
        pair = (row["machine"], row["human"])
        human = display_band(row["human"])
        for key in [
            (row["task"], "*", "*"), (row["task"], row["dimension"], "*"),
            (row["task"], row["dimension"], "0–4.5" if human < 5 else "5–6.5" if human < 7 else "7–9"),
        ]:
            groups.setdefault(key, []).append(pair)
    return {" / ".join(key): agreement(pairs) for key, pairs in sorted(groups.items())}
