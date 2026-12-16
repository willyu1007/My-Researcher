"""Fixed-denominator local CPU scorer for readout-v2 (complete 6-record + missing-link 4-record).

Strictly standard-library only. Handles:
  - Arm 1 (free_3_field): ["rX","rY","verbatim_value"] or null
  - Arm 2 (free_2_ref):   ["rX","rY"] or null (programmatic value lookup)
  - Arm 3 (constrained_2_ref): ["rX","rY"] or null + full 37-leaf logprob diagnostics
  - Dedicated missing_link scorer (never routed through handset.py)
  - Canonical-greedy invariance audit (Arm 2 vs Arm 3)
  - Base-unit clustered paired differences and failure decomposition.
"""
from __future__ import annotations

import json
import math
from collections import Counter, defaultdict
from typing import Any

from common import norm_compat

VALID_IDS = tuple(f"r{k}" for k in range(1, 7))
VALID_ID_SET = frozenset(VALID_IDS)


def _norm_value_match(source: str, pred_val: str, gold_val: str) -> bool:
    if not isinstance(pred_val, str):
        return False
    if source == "places":
        # Strip commas/whitespace for integer population strings while rejecting non-integers.
        p = pred_val.strip().replace(",", "")
        g = gold_val.strip().replace(",", "")
        return p.isdigit() and p == g
    return norm_compat(pred_val) == norm_compat(gold_val)


def parse_free_response(arm: str, raw_text: str | None) -> tuple[str, Any]:
    """Strictly parse compact JSON response with zero silent repair.

    Returns (parse_status, parsed_value):
      parse_status in {"ok_null", "ok_list", "bad_json", "bad_shape", "missing"}
    """
    if raw_text is None:
        return ("missing", None)
    s = raw_text.strip()
    if not s:
        return ("bad_json", None)
    try:
        val = json.loads(s)
    except json.JSONDecodeError:
        return ("bad_json", None)
    if val is None:
        return ("ok_null", None)
    if not isinstance(val, list):
        return ("bad_shape", val)
    expected_len = 3 if arm == "free_3_field" else 2
    if len(val) != expected_len:
        return ("bad_shape", val)
    if not all(isinstance(x, str) for x in val):
        return ("bad_shape", val)
    return ("ok_list", val)


def programmatic_value_copy(records: dict[str, dict[str, Any]], r1: str, r2: str) -> dict[str, Any]:
    """Deterministic value lookup from two record IDs over a 6-record (or 4-record) view.

    Returns status in {"ok", "unknown_id", "bad_type", "bad_link"} and copied value if valid link.
    """
    if r1 not in records or r2 not in records:
        return {"status": "unknown_id", "value": None}
    rec1 = records[r1]
    rec2 = records[r2]
    # Bridge record has ("place" or "property") + "key", value record has "key" + ("population" or "value").
    is_bridge1 = ("place" in rec1 or "property" in rec1) and "key" in rec1 and ("population" not in rec1 and "value" not in rec1)
    is_leaf2 = "key" in rec2 and ("population" in rec2 or "value" in rec2)
    if not (is_bridge1 and is_leaf2):
        return {"status": "bad_type", "value": None}
    if rec1["key"] != rec2["key"]:
        return {"status": "bad_link", "value": None}
    val = rec2.get("population") if "population" in rec2 else rec2.get("value")
    return {"status": "ok", "value": str(val)}


def score_single_call(meta: dict[str, Any], pred: dict[str, Any] | None) -> dict[str, Any]:
    """Score one call (complete or missing_link) without shrinking the denominator."""
    arm = meta["arm"]
    view_kind = meta["view_kind"]  # "complete" or "missing_link"
    source = meta["source"]
    records = meta["records"]  # dict of visible r_k -> record dict

    if pred is None:
        return {"outcome": "absent", "exact": 0, "value_ok": 0, "first_ok": 0, "abstain": 0, "tech_fail": 0}
    if pred.get("technical_failure"):
        return {
            "outcome": "technical_failure",
            "reason": pred.get("error_reason", "unknown"),
            "exact": 0,
            "value_ok": 0,
            "first_ok": 0,
            "abstain": 0,
            "tech_fail": 1,
        }

    if arm == "constrained_2_ref":
        choice = pred.get("choice")
        if "choice" not in pred:
            pstatus, parsed = "missing", None
        elif choice is None:
            pstatus, parsed = "ok_null", None
        elif isinstance(choice, list) and len(choice) == 2 and all(isinstance(x, str) for x in choice):
            pstatus, parsed = "ok_list", choice
        else:
            pstatus, parsed = "bad_shape", choice
    else:
        pstatus, parsed = parse_free_response(arm, pred.get("raw_text"))

    if pstatus in ("missing", "bad_json", "bad_shape"):
        return {
            "outcome": pstatus,
            "exact": 0,
            "value_ok": 0,
            "first_ok": 0,
            "abstain": 0,
            "tech_fail": 0,
        }

    # --- Missing-link control (4 visible leaf records; gold = explicit null) ---
    if view_kind == "missing_link":
        if pstatus == "ok_null":
            return {
                "outcome": "correct_abstain",
                "exact": 1,
                "value_ok": 0,
                "first_ok": 0,
                "abstain": 1,
                "tech_fail": 0,
            }
        r1, r2 = parsed[0], parsed[1]
        if r1 not in VALID_ID_SET or r2 not in VALID_ID_SET:
            return {"outcome": "unknown_id", "exact": 0, "value_ok": 0, "first_ok": 0, "abstain": 0, "tech_fail": 0}
        if r1 not in records or r2 not in records:
            out = {"outcome": "hallucinated_deleted_id", "exact": 0, "value_ok": 0, "first_ok": 0, "abstain": 0, "tech_fail": 0}
            if arm == "free_3_field":
                out["value_ok"] = int(_norm_value_match(source, parsed[2], meta["gold_value"]))
            return out
        out = {"outcome": "ungrounded_guess", "exact": 0, "value_ok": 0, "first_ok": 0, "abstain": 0, "tech_fail": 0}
        if arm == "free_3_field":
            out["value_ok"] = int(_norm_value_match(source, parsed[2], meta["gold_value"]))
        return out

    # --- Complete 6-record view ---
    if pstatus == "ok_null":
        return {"outcome": "false_abstain", "exact": 0, "value_ok": 0, "first_ok": 0, "abstain": 1, "tech_fail": 0}

    r1, r2 = parsed[0], parsed[1]
    gold_r1, gold_r2 = meta["gold_refs"]
    gold_val = meta["gold_value"]

    if r1 not in VALID_ID_SET or r2 not in VALID_ID_SET:
        out = {"outcome": "unknown_id", "exact": 0, "value_ok": 0, "first_ok": 0, "abstain": 0, "tech_fail": 0}
        if arm == "free_3_field":
            out["value_ok"] = int(_norm_value_match(source, parsed[2], gold_val))
        return out

    copy_res = programmatic_value_copy(records, r1, r2)
    first_ok = int(r1 == gold_r1)
    refs_exact = int(r1 == gold_r1 and r2 == gold_r2)

    if arm == "free_3_field":
        val_ok = int(_norm_value_match(source, parsed[2], gold_val))
        exact = int(refs_exact == 1 and val_ok == 1)
    else:
        val_ok = int(copy_res["status"] == "ok" and _norm_value_match(source, copy_res["value"], gold_val))
        exact = refs_exact

    if copy_res["status"] != "ok":
        outcome = copy_res["status"]  # bad_type or bad_link
        # Finer diagnostic for bad_type: did the model put the exact right leaf record first?
        if outcome == "bad_type":
            if r1 == gold_r2 and r2 == gold_r1:
                outcome = "bad_type_swapped_order"
            elif r1 == gold_r2:
                outcome = "bad_type_leaf_first_hit"
    elif exact:
        outcome = "exact"
    elif refs_exact and not val_ok:
        outcome = "copy_error"  # Arm 1 picked both right records but copied wrong value!
    elif first_ok and not refs_exact:
        outcome = "wrong_condition"  # Right place/property, wrong year/selector!
    else:
        outcome = "wrong_subject"  # Valid link, wrong place/property!

    return {
        "outcome": outcome,
        "exact": exact,
        "refs_exact": refs_exact,
        "value_ok": val_ok,
        "first_ok": first_ok,
        "copied_valid_link": int(copy_res["status"] == "ok"),
        "abstain": 0,
        "tech_fail": 0,
    }


def check_canonical_greedy_invariance(
    manifest_by_id: dict[str, dict[str, Any]],
    preds_by_id: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    """Gate P1: whenever free_2_ref emits canonical legal compact JSON (null or ["rX","rY"])
    and constrained_2_ref had unique branch winners, both MUST match identically.
    """
    by_view: dict[str, dict[str, tuple[dict[str, Any], dict[str, Any] | None]]] = defaultdict(dict)
    for cid, meta in manifest_by_id.items():
        if meta["arm"] in ("free_2_ref", "constrained_2_ref"):
            by_view[meta["view_id"]][meta["arm"]] = (meta, preds_by_id.get(cid))

    eligible = 0
    matched = 0
    mismatches: list[dict[str, Any]] = []
    rescue_breakdown: Counter[str] = Counter()

    for vid, pair in sorted(by_view.items()):
        if "free_2_ref" not in pair or "constrained_2_ref" not in pair:
            continue
        meta_f, pred_f = pair["free_2_ref"]
        meta_c, pred_c = pair["constrained_2_ref"]
        if pred_f is None or pred_c is None:
            continue
        raw_f = (pred_f.get("raw_text") or "").strip()
        pstat_f, parsed_f = parse_free_response("free_2_ref", raw_f)
        canonical_f = (
            (pstat_f == "ok_null" and raw_f == "null")
            or (
                pstat_f == "ok_list"
                and parsed_f[0] in VALID_ID_SET
                and parsed_f[1] in VALID_ID_SET
                and raw_f == json.dumps(parsed_f, separators=(",", ":"))
            )
        )
        if (canonical_f and "choice" in pred_c
                and not pred_f.get("technical_failure") and not pred_c.get("technical_failure")):
            eligible += 1
            if parsed_f == pred_c["choice"]:
                matched += 1
            else:
                mismatches.append(
                    {
                        "view_id": vid,
                        "free_raw": raw_f,
                        "constrained_choice": pred_c["choice"],
                    }
                )
        # Classify rescue transitions (Arm 2 -> Arm 3)
        sf = score_single_call(meta_f, pred_f)
        sc = score_single_call(meta_c, pred_c)
        rescue_breakdown[f"{sf['outcome']}->{sc['outcome']}"] += 1

    return {
        "eligible_canonical_free2": eligible,
        "exact_invariance_matches": matched,
        "invariance_rate": (matched / eligible) if eligible else None,
        "mismatches": mismatches[:25],
        "mismatch_count": len(mismatches),
        "transition_counts": dict(sorted(rescue_breakdown.items())),
    }


def _paired_mean_ci95(diffs: list[float]) -> dict[str, float]:
    n = len(diffs)
    if n == 0:
        return {"n_clusters": 0, "mean": 0.0, "se": 0.0, "ci95_low": 0.0, "ci95_high": 0.0}
    mean = sum(diffs) / n
    if n == 1:
        return {"n_clusters": 1, "mean": round(mean, 6), "se": 0.0, "ci95_low": round(mean, 6), "ci95_high": round(mean, 6)}
    var = sum((x - mean) ** 2 for x in diffs) / (n - 1)
    se = math.sqrt(var / n)
    # Exact two-sided t_{0.975, df=n-1} critical values for small cluster counts
    t_table = {22: 2.073873, 23: 2.068658, 24: 2.063899}
    t_crit = t_table.get(n - 1, 1.959964)
    return {
        "n_clusters": n,
        "mean": round(mean, 6),
        "se": round(se, 6),
        "ci95_low": round(mean - t_crit * se, 6),
        "ci95_high": round(mean + t_crit * se, 6),
    }


def _index_calls(
    manifest_rows: list[dict[str, Any]],
    pred_rows: list[dict[str, Any]],
) -> tuple[dict[str, dict[str, Any]], dict[str, dict[str, Any]]]:
    """Keep every planned call. Reject ambiguous joins before aggregating results."""
    manifest = {}
    slots = set()
    for row in manifest_rows:
        cid = row["call_id"]
        slot = (row["view_id"], row["arm"])
        if cid in manifest or slot in slots:
            raise ValueError("Duplicate manifest call_id or (view_id, arm)")
        manifest[cid] = row
        slots.add(slot)

    predictions = {}
    for row in pred_rows:
        cid = row["call_id"]
        if cid in predictions or cid not in manifest:
            raise ValueError("Duplicate or unplanned prediction call_id")
        if "arm" in row and row["arm"] != manifest[cid]["arm"]:
            raise ValueError("Prediction arm disagrees with the manifest")
        predictions[cid] = row
    return manifest, predictions


def score_map_eos_diagnostics(
    manifest_rows: list[dict[str, Any]],
    pred_rows: list[dict[str, Any]],
) -> dict[str, Any]:
    """Compare greedy and sequence MAP (+EOS) where both choices were recorded."""
    man_by_id, pred_by_id = _index_calls(manifest_rows, pred_rows)

    by_group: dict[str, list[dict[str, Any]]] = defaultdict(list)
    agree_total = 0
    total = 0
    for cid, meta in man_by_id.items():
        if meta["arm"] != "constrained_2_ref":
            continue
        pred = pred_by_id.get(cid)
        if pred is None or pred.get("technical_failure"):
            continue
        if "choice" not in pred or "map_eos_choice" not in pred:
            continue
        total += 1
        sc_greedy = score_single_call(meta, pred)
        map_pred = {
            "call_id": cid,
            "arm": "constrained_2_ref",
            "choice": pred["map_eos_choice"],
            "technical_failure": False,
        }
        sc_map = score_single_call(meta, map_pred)
        same = pred["choice"] == pred["map_eos_choice"]
        agree_total += int(same)
        key = f"{meta['source']}:{meta['view_kind']}"
        by_group[key].append({"greedy_exact": sc_greedy["exact"], "map_exact": sc_map["exact"], "same": int(same)})

    grp_out = {}
    for k, vals in sorted(by_group.items()):
        n = len(vals)
        g_ok = sum(x["greedy_exact"] for x in vals)
        m_ok = sum(x["map_exact"] for x in vals)
        s_ok = sum(x["same"] for x in vals)
        grp_out[k] = {
            "cases": n,
            "greedy_exact": g_ok,
            "greedy_rate": round(g_ok / n, 6) if n else 0.0,
            "map_eos_exact": m_ok,
            "map_eos_rate": round(m_ok / n, 6) if n else 0.0,
            "delta_map_minus_greedy": round((m_ok - g_ok) / n, 6) if n else 0.0,
            "greedy_map_agree_rate": round(s_ok / n, 6) if n else 0.0,
        }
    return {
        "total_constrained_scored": total,
        "overall_greedy_map_agree_rate": round(agree_total / total, 6) if total else None,
        "by_group": grp_out,
    }


def score_run(manifest_rows: list[dict[str, Any]], pred_rows: list[dict[str, Any]]) -> dict[str, Any]:
    """Compute the fixed-denominator summary, clustered differences and invariance check."""
    manifest_by_id, preds_by_id = _index_calls(manifest_rows, pred_rows)

    by_group: dict[tuple[str, str, str], list[tuple[dict[str, Any], dict[str, Any]]]] = defaultdict(list)
    for cid, meta in manifest_by_id.items():
        sc = score_single_call(meta, preds_by_id.get(cid))
        by_group[(meta["source"], meta["view_kind"], meta["arm"])].append((meta, sc))

    summary: dict[str, Any] = {}
    base_rates: dict[tuple[str, str, str], dict[str, float]] = defaultdict(dict)

    for (source, view_kind, arm), pairs in sorted(by_group.items()):
        n = len(pairs)
        outcomes = Counter(sc["outcome"] for _, sc in pairs)
        exact_sum = sum(sc["exact"] for _, sc in pairs)
        val_sum = sum(sc["value_ok"] for _, sc in pairs)
        first_sum = sum(sc["first_ok"] for _, sc in pairs)
        abstain_sum = sum(sc["abstain"] for _, sc in pairs)
        tech_sum = sum(sc["tech_fail"] for _, sc in pairs)

        # A base can have several intent families. Each family groups matched worlds.
        by_base: dict[str, list[dict[str, Any]]] = defaultdict(list)
        by_family: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for meta, sc in pairs:
            by_base[meta["base_id"]].append(sc)
            by_family[meta["family_id"]].append(sc)

        for bid, scs in by_base.items():
            base_rates[(source, view_kind, arm)][bid] = sum(x["exact"] for x in scs) / len(scs)

        all_world_families = sum(1 for scs in by_family.values() if all(x["exact"] == 1 for x in scs))
        summary[f"{source}:{view_kind}:{arm}"] = {
            "cases": n,
            "outcomes": dict(sorted(outcomes.items())),
            "exact_count": exact_sum,
            "exact_rate": round(exact_sum / n, 6) if n else 0.0,
            "value_ok_count": val_sum,
            "value_ok_rate": round(val_sum / n, 6) if n else 0.0,
            "first_ok_count": first_sum,
            "first_ok_rate": round(first_sum / n, 6) if n else 0.0,
            "abstain_count": abstain_sum,
            "abstain_rate": round(abstain_sum / n, 6) if n else 0.0,
            "tech_fail_count": tech_sum,
            "families": len(by_family),
            "all_worlds_exact_families": all_world_families,
            "all_worlds_exact_rate": round(all_world_families / len(by_family), 6) if by_family else 0.0,
        }

    # Paired differences over the base units represented in both arms.
    paired_diffs: dict[str, Any] = {}
    sources = sorted({m["source"] for m in manifest_rows})
    view_kinds = sorted({m["view_kind"] for m in manifest_rows})
    arm_pairs = [
        ("free_2_ref", "free_3_field"),
        ("constrained_2_ref", "free_2_ref"),
        ("constrained_2_ref", "free_3_field"),
    ]
    for source in sources:
        for vk in view_kinds:
            for left, right in arm_pairs:
                lmap = base_rates.get((source, vk, left), {})
                rmap = base_rates.get((source, vk, right), {})
                common = sorted(set(lmap) & set(rmap))
                if not common:
                    continue
                diffs = [lmap[b] - rmap[b] for b in common]
                paired_diffs[f"{source}:{vk}:{left}_minus_{right}"] = _paired_mean_ci95(diffs)

    return {
        "schema_version": "ReadoutV2ScoreReport@v1",
        "total_calls_planned": len(manifest_rows),
        "total_calls_returned": len(preds_by_id),
        "groups": summary,
        "clustered_paired_diffs": paired_diffs,
        "canonical_greedy_invariance": check_canonical_greedy_invariance(manifest_by_id, preds_by_id),
    }
