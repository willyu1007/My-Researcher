"""Isolated authoring prompt generator, novelty auditor, and blind verification packer for fresh places.

Strictly separates writer inputs (county names + years + randomized mention orders only; zero populations,
keys, historical wordings, or outcomes) from blind verifier packets (one world per packet, no twins).
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
from random import Random
from typing import Any

from common import (
    SAFETY_RE,
    canonical_hash,
    canonical_json_bytes,
    check_wording_novelty,
    delexicalize_places_text,
    norm_compat,
    sha256_bytes,
)

INTENTS = (
    (0, 0),  # county 0, year 0 (2020)
    (0, 1),  # county 0, year 1 (2022)
    (1, 0),  # county 1, year 0 (2020)
    (1, 1),  # county 1, year 1 (2022)
)

STYLE_DOMAINS = (
    "municipal budget briefing",
    "regional transit planning note",
    "county health staffing memo",
    "state legislative audit query",
    "emergency preparedness log",
    "library funding allocation email",
    "school district enrollment check",
    "broadband grant eligibility inquiry",
    "public works water demand note",
    "county clerk archival lookup",
    "regional housing study question",
    "economic development profile request",
)


def make_writer_spec(pair: dict[str, Any], base_idx: int) -> dict[str, Any]:
    pid = pair["pair_id"]
    c0 = pair["counties"][0]["name"]
    c1 = pair["counties"][1]["name"]
    y0, y1 = pair["counties"][0]["years"]
    rng = Random(int(canonical_hash("rv2_wspec", pid)[:12], 16))
    style = STYLE_DOMAINS[base_idx % len(STYLE_DOMAINS)]

    intent_specs = []
    for ii, (tc, ty) in enumerate(INTENTS):
        first_county_mentioned = rng.choice([0, 1])
        first_year_mentioned = rng.choice([0, 1])
        intent_specs.append(
            {
                "intent_idx": ii,
                "target_county_idx": tc,
                "target_year_idx": ty,
                "target_county": c0 if tc == 0 else c1,
                "other_county": c1 if tc == 0 else c0,
                "target_year": y0 if ty == 0 else y1,
                "other_year": y1 if ty == 0 else y0,
                "mention_county_first": c0 if first_county_mentioned == 0 else c1,
                "mention_year_first": y0 if first_year_mentioned == 0 else y1,
            }
        )

    prompt = (
        f"You are authoring 4 independent, natural English requests in the style of a {style}.\n"
        f"There are two counties: A = \"{c0}\", B = \"{c1}\", and two reference years: \"{y0}\" and \"{y1}\".\n"
        "For EACH of the 4 items below, write ONE concise, unambiguous request (1-2 sentences, 14-35 words) "
        "asking for the exact population estimate of the SPECIFIED target_county in the SPECIFIED target_year, "
        "while naturally contrasting or setting aside the other_county and other_year (so both county names and both years "
        "appear verbatim in each request, yet the single requested target is unmistakable).\n"
        "Strict rules:\n"
        "- Include the EXACT strings for both county names and both years in every request.\n"
        "- Do NOT invent any population numbers, record IDs, keys (like r1/LIM/NUV), or markdown.\n"
        "- Vary sentence structure across all 4 items; follow the suggested mention order where natural.\n"
        "- Output ONLY valid JSON array of exactly 4 objects: "
        '[{"intent_idx":0,"question":"..."},{"intent_idx":1,"question":"..."},{"intent_idx":2,"question":"..."},{"intent_idx":3,"question":"..."}]\n\n'
        f"ITEMS:\n{json.dumps(intent_specs, ensure_ascii=False, indent=2)}\n"
    )
    return {
        "pair_id": pid,
        "base_idx": base_idx,
        "counties": [c0, c1],
        "years": [y0, y1],
        "style": style,
        "intents": intent_specs,
        "prompt": prompt,
    }


def audit_authored_wordings(
    inventory_path: Path,
    exclusion_path: Path,
    wordings_path: Path,
) -> dict[str, Any]:
    inv = json.loads(inventory_path.read_text(encoding="utf-8"))
    excl = json.loads(exclusion_path.read_text(encoding="utf-8"))
    wordings = json.loads(wordings_path.read_text(encoding="utf-8"))

    hist_delex: list[str] = excl["wordings"]["delexicalized"]
    pairs = inv["counties"]["selected_pairs"]

    issues: list[dict[str, Any]] = []
    all_new_delex: list[tuple[str, int, str]] = []
    max_hist_j4 = 0.0
    max_hist_j5 = 0.0
    max_pair_j4 = 0.0

    for pair in pairs:
        pid = pair["pair_id"]
        c0 = pair["counties"][0]["name"]
        c1 = pair["counties"][1]["name"]
        y0, y1 = pair["counties"][0]["years"]
        items = wordings.get(pid)
        if not isinstance(items, list) or len(items) != 4:
            issues.append({"pair_id": pid, "error": "missing_or_wrong_count"})
            continue
        for item in items:
            ii = item["intent_idx"]
            q = item["question"].strip()
            if SAFETY_RE.search(q):
                issues.append({"pair_id": pid, "intent_idx": ii, "error": "safety_regex"})
            # Verify both exact county names and both exact years appear
            for req in (c0, c1, y0, y1):
                if req.lower() not in q.lower():
                    issues.append({"pair_id": pid, "intent_idx": ii, "error": f"missing_literal:{req}"})
            # Reject leaked record IDs or keys
            if any(tok in q for tok in ("LIM", "NUV", "r1", "r2", "r3", "r4", "r5", "r6")):
                # Check word-bounded only
                import re

                if re.search(r"\b(?:LIM|NUV|r[1-6])\b", q):
                    issues.append({"pair_id": pid, "intent_idx": ii, "error": "leaked_internal_token"})
            delex = delexicalize_places_text(q, (c0, c1), (y0, y1))
            nov = check_wording_novelty(delex, hist_delex)
            max_hist_j4 = max(max_hist_j4, float(nov["max_4gram_jaccard"]))
            max_hist_j5 = max(max_hist_j5, float(nov["max_5gram_jaccard"]))
            if not nov["ok"]:
                issues.append({"pair_id": pid, "intent_idx": ii, "error": "historical_wording_overlap", "detail": nov})
            all_new_delex.append((pid, ii, delex))

    # Pairwise cross-writer novelty check (across different pairs)
    for idx_a, (pid_a, ii_a, d_a) in enumerate(all_new_delex):
        for pid_b, ii_b, d_b in all_new_delex[idx_a + 1 :]:
            if pid_a == pid_b:
                continue
            nov = check_wording_novelty(d_a, [d_b], max_4gram_jaccard=0.60, max_5gram_jaccard=0.80, max_5gram_containment=0.90)
            max_pair_j4 = max(max_pair_j4, float(nov["max_4gram_jaccard"]))
            if not nov["ok"]:
                issues.append(
                    {
                        "pair_id": f"{pid_a}:{ii_a} vs {pid_b}:{ii_b}",
                        "error": "cross_writer_overlap",
                        "detail": nov,
                    }
                )

    return {
        "ok": len(issues) == 0,
        "pairs_checked": len(pairs),
        "wordings_checked": len(all_new_delex),
        "max_historical_4gram_jaccard": round(max_hist_j4, 6),
        "max_historical_5gram_jaccard": round(max_hist_j5, 6),
        "max_cross_writer_4gram_jaccard": round(max_pair_j4, 6),
        "issue_count": len(issues),
        "issues": issues[:20],
        "wordings_sha256": sha256_bytes(wordings_path.read_bytes()),
    }


def make_blind_verification_packets(
    inventory_path: Path,
    wordings_path: Path,
    out_dir: Path,
) -> dict[str, Any]:
    """Create 2 blind world-separated intent-verification packets (zero ground truth, zero twins together)."""
    inv = json.loads(inventory_path.read_text(encoding="utf-8"))
    wordings = json.loads(wordings_path.read_text(encoding="utf-8"))
    pairs = inv["counties"]["selected_pairs"]

    items_blind: list[dict[str, Any]] = []
    gold_map: dict[str, dict[str, Any]] = {}
    for pair in pairs:
        pid = pair["pair_id"]
        c0 = pair["counties"][0]["name"]
        c1 = pair["counties"][1]["name"]
        y0, y1 = pair["counties"][0]["years"]
        for it in wordings[pid]:
            ii = int(it["intent_idx"])
            item_id = "bv_" + canonical_hash("rv2_bv", pid, ii)[:12]
            # Randomize presented option order so blind verifier has zero positional hint
            rng = Random(int(canonical_hash("rv2_bv_opt", item_id)[:12], 16))
            c_opts = [c0, c1]
            y_opts = [y0, y1]
            rng.shuffle(c_opts)
            rng.shuffle(y_opts)
            items_blind.append(
                {
                    "item_id": item_id,
                    "question": it["question"],
                    "county_options": c_opts,
                    "year_options": y_opts,
                }
            )
            gold_map[item_id] = {
                "pair_id": pid,
                "intent_idx": ii,
                "target_county": c0 if int(it["target_county_idx"]) == 0 else c1,
                "target_year": y0 if int(it["target_year_idx"]) == 0 else y1,
            }

    # Shuffle blind item order deterministically
    items_blind.sort(key=lambda x: canonical_hash("rv2_bv_ord", x["item_id"]))
    out_dir.mkdir(parents=True, exist_ok=True)
    # Split into 4 disjoint blind batches of 24 items each
    batch_files = []
    for bi in range(0, len(items_blind), 24):
        batch = items_blind[bi : bi + 24]
        p = out_dir / f"blind_batch_{bi // 24 + 1}.json"
        p.write_text(json.dumps(batch, ensure_ascii=False, indent=2), encoding="utf-8")
        batch_files.append(str(p))

    gold_path = out_dir / "private_blind_gold.json"
    gold_path.write_bytes(canonical_json_bytes(gold_map))
    return {
        "total_items": len(items_blind),
        "batches": batch_files,
        "gold_sha256": sha256_bytes(gold_path.read_bytes()),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_spec = sub.add_parser("emit-writer-specs")
    p_spec.add_argument("--inventory", type=Path, required=True)
    p_spec.add_argument("--out-dir", type=Path, required=True)

    p_audit = sub.add_parser("audit")
    p_audit.add_argument("--inventory", type=Path, required=True)
    p_audit.add_argument("--exclusion-index", type=Path, required=True)
    p_audit.add_argument("--wordings", type=Path, required=True)
    p_audit.add_argument("--out", type=Path, required=True)

    p_blind = sub.add_parser("make-blind-packets")
    p_blind.add_argument("--inventory", type=Path, required=True)
    p_blind.add_argument("--wordings", type=Path, required=True)
    p_blind.add_argument("--out-dir", type=Path, required=True)

    args = parser.parse_args()
    if args.cmd == "emit-writer-specs":
        inv = json.loads(args.inventory.read_text(encoding="utf-8"))
        args.out_dir.mkdir(parents=True, exist_ok=True)
        specs = []
        for idx, pair in enumerate(inv["counties"]["selected_pairs"]):
            sp = make_writer_spec(pair, idx)
            (args.out_dir / f"w{idx+1:02d}_{pair['pair_id']}.prompt.txt").write_text(sp["prompt"], encoding="utf-8")
            specs.append({k: v for k, v in sp.items() if k != "prompt"})
        (args.out_dir / "writer_specs.json").write_text(json.dumps(specs, ensure_ascii=False, indent=2), encoding="utf-8")
        print(json.dumps({"emitted_writers": len(specs), "out_dir": str(args.out_dir)}, indent=2))
    elif args.cmd == "audit":
        rep = audit_authored_wordings(args.inventory, args.exclusion_index, args.wordings)
        args.out.write_text(json.dumps(rep, ensure_ascii=False, indent=2), encoding="utf-8")
        print(json.dumps(rep, indent=2))
    elif args.cmd == "make-blind-packets":
        rep = make_blind_verification_packets(args.inventory, args.wordings, args.out_dir)
        print(json.dumps(rep, indent=2))


if __name__ == "__main__":
    main()
