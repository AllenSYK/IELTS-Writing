"""Canonical-v1 reference for IELTS question identity and deterministic feature checks."""
from hashlib import sha256
import json
import re
import unicodedata

VERSION = "canonical-v1"


def normalized(text):
    if not text:
        return ""
    text = unicodedata.normalize("NFKC", text)
    return " ".join(text.translate(str.maketrans('“”‘’', '""\'\'')).split()).lower()


def canonical_value(value):
    if isinstance(value, dict):
        # Chart protocol keys in the reference fixtures use ASCII names.
        return {k: canonical_value(value[k]) for k in sorted(value, key=str.lower)}
    if isinstance(value, list):
        return [canonical_value(item) for item in value]
    if isinstance(value, str):
        return normalized(value)
    if type(value) is float and value.is_integer():
        return int(value)
    return value


def fingerprint(question):
    task = question["taskType"]
    kind = normalized(question.get("questionType")) or task + "_unspecified"
    kind = {"line_graph": "line_chart", "bar_graph": "bar_chart", "process_diagram": "process"}.get(kind, kind)
    split = [normalized(question.get(key)) for key in ("promptLead", "promptDetail")]
    prompt = "\n".join(filter(bool, split)) or normalized(question.get("promptText"))
    payload = {"version": VERSION, "taskType": task}
    if task == "task1":
        payload["trainingType"] = normalized(question.get("trainingType")) or (
            "general_training" if kind == "letter" else "academic"
        )
    payload.update({"questionType": kind, "prompt": prompt})
    if task == "task1":
        for field in ("chartSpec", "mapSpec", "processSpec"):
            payload[field] = canonical_value(question.get(field))
    return sha256(json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()


def task2_features(kind):
    discussion = kind in {"discussion", "discussion_opinion"}
    opinion = kind in {"outweigh", "positive_negative", "agree_disagree", "opinion"}
    causal = kind in {"cause_solution", "problem_solution"}
    return {
        "t2_prompt_analysis": 1, "t2_paraphrase": .75, "t2_position": 1 if opinion or discussion else .5,
        "t2_topic_sentence": .75, "t2_argument": 1, "t2_causal_reasoning": 1 if causal else .5,
        "t2_evidence": .75 if causal or discussion or opinion else .5,
        "t2_counterargument": 1 if discussion else .75 if opinion or kind == "advantages_disadvantages" else 0,
        "t2_multi_question": 1 if kind == "two_part" else .75 if causal or discussion else 0,
        "t2_cohesion": .75, "t2_conclusion": .75,
    }


def aggregate_essay_evidence(observations):
    """Observations have already passed original-quote and rubric validation."""
    group = {}
    for item in observations:
        key = (item["skill"], item["start"], item["end"])
        if key not in group or (item["r"], -item["e"]) > (group[key]["r"], -group[key]["e"]):
            group[key] = item
    skills = {key[0] for key in group}
    result = {}
    for skill in skills:
        rows = [value for key, value in group.items() if key[0] == skill]
        result[skill] = {"observed": sum(row["e"] for row in rows) / len(rows),
                         "reliability": max(row["r"] for row in rows)}
    return result


def jaccard(left, right):
    def words(value):
        return {word for word in re.findall(r"[a-z0-9\u4e00-\u9fff]+", normalized(value)) if len(word) >= 2}
    a, b = words(left), words(right)
    return len(a & b) / len(a | b) if a and b else 0


def task1_features(question):
    kind = question["questionType"]
    map_item = kind in {"map", "floor_plan", "before_after"} or bool(question.get("mapSpec"))
    process = kind == "process" or bool(question.get("processSpec"))
    visual = kind != "letter"
    numeric = visual and not map_item and not process
    chart = question.get("chartSpec")
    panels = (chart.get("charts") or [chart]) if chart else []
    category_count, series_count, time_indexed = 0, 0, False
    for panel in panels:
        labels = panel.get("xAxis", {}).get("categories", [])
        rows = panel.get("tableData", {}).get("rows", [])
        category_count = max(category_count, len(labels), len(rows), len(panel.get("pieData", [])))
        series_count = max(series_count, len(panel.get("series", [])))
        if len(labels) >= 2 and (panel.get("kind", panel.get("chartType")) == "line" or
                                 all(re.search(r"\b\d{4}\b", str(label)) for label in labels)):
            time_indexed = True
    time_indexed |= kind in {"line_chart", "dynamic_chart"}
    group_strength = 1 if series_count >= 3 or category_count >= 4 else (
        .75 if series_count >= 2 or category_count >= 3 else .5)
    compare_strength = 1 if series_count >= 3 else .75 if series_count >= 2 or category_count >= 2 else .5
    return {
        "t1_prompt_analysis": 1, "t1_paraphrase": .75,
        "t1_overview_identify": int(visual), "t1_overview_expression": int(visual),
        "t1_grouping": group_strength if numeric else 0, "t1_trend": int(numeric and time_indexed),
        "t1_comparison": compare_strength if numeric else .5 if map_item else 0,
        "t1_accuracy": int(numeric), "t1_process": int(process), "t1_map": int(map_item),
        "t1_paragraphing": .75,
    }
