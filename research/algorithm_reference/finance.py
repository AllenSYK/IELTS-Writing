"""Decimal reference for token charges, PFBRM and rolling quota admission."""
from datetime import timedelta
from decimal import Decimal

D = Decimal


def ai_cost(input_tokens, output_tokens, input_price, output_price):
    if input_tokens is None or output_tokens is None:
        return None
    if min(input_tokens, output_tokens, D(input_price), D(output_price)) < 0:
        raise ValueError("negative usage or price")
    return (input_tokens * D(input_price) + output_tokens * D(output_price)) / D(1_000_000)


def budget(price, fee, infrastructure, risk, tax, margin, days):
    price, fee, infrastructure, risk, tax, margin, days = map(D, (
        price, fee, infrastructure, risk, tax, margin, days))
    if price <= 0 or days <= 0 or not 0 <= margin <= 1 or min(fee, infrastructure, risk, tax) < 0:
        raise ValueError("invalid membership inputs")
    safe = price - fee - infrastructure - risk - tax - price * margin
    day = safe / days
    return {"safe": safe, "five": min(safe, day * D(".75")) if safe > 0 else D(0),
            "daily": min(safe, day * D("1.5")) if safe > 0 else D(0),
            "weekly": min(safe, day * D("8.4")) if safe > 0 else D(0), "period": max(D(0), safe)}


def rolling_admission(now, entries, limits, allowance, holds=D(0)):
    # New operations may finish beyond a short window. The full period is reserved up front.
    windows = {"five": 5, "daily": 24, "weekly": 168}
    totals = {key: holds + sum((row["cost"] for row in entries
                              if now - timedelta(hours=hours) < row["at"] <= now), D(0))
              for key, hours in windows.items()}
    remaining = limits["period"] - holds - sum((row["cost"] for row in entries
                                                if row["in_period"] and row["at"] <= now), D(0))
    if any(totals[key] >= limits[key] for key in windows):
        return "rolling"
    return "open" if remaining > 0 and allowance <= remaining else "period"
