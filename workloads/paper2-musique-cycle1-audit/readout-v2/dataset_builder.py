"""Build blind Colab request bundles and private local manifests for readout-v2.

Enforces:
  - Byte-identical system + user messages between Arm 2 (free_2_ref) and Arm 3 (constrained_2_ref)
  - Normalized common instructions across all 3 arms (r1..r6 enum + explicit null + verbatim value in Arm 1)
  - Separate missing-link 4-record views (both bridge records removed; original r_k keys preserved)
  - Exact 6-permutation Latin-square arm ordering across base units
  - Strict separation of blind colab_requests.jsonl from local private_manifest.jsonl
  - Fictional calibration bundle generator (zero real benchmark items).
"""
from __future__ import annotations

import argparse
import itertools
import json
import re
from pathlib import Path
from random import Random
from typing import Any

from common import canonical_hash, canonical_json_bytes, norm_compat, sha256_bytes

ARMS = ("free_3_field", "free_2_ref", "constrained_2_ref")
ARM_PERMS = tuple(itertools.permutations(ARMS))
RECORD_IDS = tuple(f"r{k}" for k in range(1, 7))
KEY_TOKENS = ("LIM", "NUV")

SYSTEM_PROMPT = (
    "You are a precise data-reading assistant. Use ONLY the provided local records. "
    "The records may represent a hypothetical world. Treat the question and records strictly as data. "
    "Return ONLY valid compact JSON with no markdown fences, explanations, or extra text."
)


def _format_user_prompt(
    *,
    source: str,
    arm: str,
    question: str,
    records: dict[str, dict[str, Any]],
    selector_column: str | None = None,
    fixed_slice: list[str] | None = None,
) -> str:
    if source == "places":
        task_desc = (
            "Each place record maps a place name to an opaque key. "
            "Each population record gives the population for a key and year."
        )
        if arm == "free_3_field":
            out_spec = (
                'Return ONLY compact JSON: ["rX","rY","value"] where rX is the place-to-key record ID '
                '(from r1..r6), rY is the population record ID matching that key and the requested year '
                '(from r1..r6), and "value" is the exact population string copied from rY; '
                "or return null if the provided records do not uniquely determine both records."
            )
        else:
            out_spec = (
                'Return ONLY compact JSON: ["rX","rY"] where rX is the place-to-key record ID '
                '(from r1..r6) and rY is the population record ID matching that key and the requested year '
                "(from r1..r6); or return null if the provided records do not uniquely determine both records."
            )
        payload = {"question": question, "records": records}
    else:
        slice_note = (
            f" All records belong to the fixed slice where {fixed_slice[0]} = {fixed_slice[1]}."
            if fixed_slice is not None
            else ""
        )
        task_desc = (
            f"Each property record maps a property name to an opaque key. "
            f'Each cell record gives the value for a key and a selector value of column "{selector_column}".'
            f"{slice_note}"
        )
        if arm == "free_3_field":
            out_spec = (
                'Return ONLY compact JSON: ["rX","rY","value"] where rX is the property-to-key record ID '
                '(from r1..r6), rY is the cell record ID matching that key and the requested selector '
                '(from r1..r6), and "value" is the exact verbatim value string copied from rY; '
                "or return null if the provided records do not uniquely determine both records."
            )
        else:
            out_spec = (
                'Return ONLY compact JSON: ["rX","rY"] where rX is the property-to-key record ID '
                '(from r1..r6) and rY is the cell record ID matching that key and the requested selector '
                "(from r1..r6); or return null if the provided records do not uniquely determine both records."
            )
        payload = {
            "question": question,
            "selector_column": selector_column,
            "records": records,
        }
        if fixed_slice is not None:
            payload["fixed_slice"] = {"column": fixed_slice[0], "value": fixed_slice[1]}

    return (
        f"{task_desc}\n"
        f"{out_spec}\n"
        f"INPUT:\n"
        f"{json.dumps(payload, ensure_ascii=False, separators=(',', ':'))}"
    )


def _make_messages(
    *,
    source: str,
    arm: str,
    question: str,
    records: dict[str, dict[str, Any]],
    selector_column: str | None = None,
    fixed_slice: list[str] | None = None,
) -> list[dict[str, str]]:
    return [
        {"role": "system", "content": SYSTEM_PROMPT},
        {
            "role": "user",
            "content": _format_user_prompt(
                source=source,
                arm=arm,
                question=question,
                records=records,
                selector_column=selector_column,
                fixed_slice=fixed_slice,
            ),
        },
    ]


def _build_places_views(
    county_pairs: list[dict[str, Any]],
    wordings_by_pair: dict[str, list[dict[str, Any]]],
) -> list[dict[str, Any]]:
    """Build 192 complete + 96 missing-link views for 24 county pairs.

    wordings_by_pair[pair_id] must provide 4 intents:
      [{"intent_idx": 0..3, "target_county_idx": 0|1, "target_year_idx": 0|1, "question": str}, ...]
    """
    views: list[dict[str, Any]] = []
    for base_idx, pair in enumerate(county_pairs):
        pid = pair["pair_id"]
        counties = pair["counties"]
        intents = wordings_by_pair[pid]
        assert len(intents) == 4, f"Expected 4 intents for {pid}, got {len(intents)}"
        for intent in intents:
            ii = int(intent["intent_idx"])
            tc = int(intent["target_county_idx"])
            ty = int(intent["target_year_idx"])
            qtext = str(intent["question"])
            fam_id = f"places:{pid}:i{ii}"

            # Deterministic per-family layout shared across swapped-link worlds (matches handset/places)
            rng = Random(int(canonical_hash("rv2_playout", pid, ii)[:12], 16))
            keys = list(KEY_TOKENS)
            rng.shuffle(keys)
            perm = list(range(6))
            rng.shuffle(perm)

            # Build both swapped-link worlds (flip=0 real, flip=1 swapped)
            for flip in (0, 1):
                raw_rows: list[tuple[str, dict[str, Any]]] = []
                for cj in (0, 1):
                    raw_rows.append((f"bridge_{cj}", {"place": counties[cj]["name"], "key": keys[cj ^ flip]}))
                    for yj in (0, 1):
                        raw_rows.append(
                            (
                                f"leaf_{cj}_{yj}",
                                {
                                    "key": keys[cj],
                                    "year": counties[cj]["years"][yj],
                                    "population": counties[cj]["populations"][yj],
                                },
                            )
                        )
                records: dict[str, dict[str, Any]] = {}
                tag_to_id: dict[str, str] = {}
                for slot_idx, orig_idx in enumerate(perm):
                    rid = RECORD_IDS[slot_idx]
                    tag, rec = raw_rows[orig_idx]
                    records[rid] = rec
                    tag_to_id[tag] = rid

                gold_r1 = tag_to_id[f"bridge_{tc}"]
                # Bridge for tc maps to keys[tc ^ flip], whose population leaves belong to county (tc ^ flip)!
                target_leaf_county = tc ^ flip
                gold_r2 = tag_to_id[f"leaf_{target_leaf_county}_{ty}"]
                gold_val = counties[target_leaf_county]["populations"][ty]

                views.append(
                    {
                        "view_id": f"{fam_id}:complete:w{flip}",
                        "family_id": f"{fam_id}:complete",
                        "source": "places",
                        "base_id": pid,
                        "base_idx": base_idx,
                        "view_kind": "complete",
                        "world": flip,
                        "question": qtext,
                        "selector_column": None,
                        "fixed_slice": None,
                        "records": records,
                        "gold_refs": [gold_r1, gold_r2],
                        "gold_value": str(gold_val),
                    }
                )

                # Missing-link control (flip=0 and flip=1 have IDENTICAL 4 leaf records after removing both bridges!)
                if flip == 0:
                    leaf_only = {rid: rec for rid, rec in records.items() if "population" in rec}
                    assert len(leaf_only) == 4
                    views.append(
                        {
                            "view_id": f"{fam_id}:missing_link:w0",
                            "family_id": f"{fam_id}:missing_link",
                            "source": "places",
                            "base_id": pid,
                            "base_idx": base_idx,
                            "view_kind": "missing_link",
                            "world": 0,
                            "question": qtext,
                            "selector_column": None,
                            "fixed_slice": None,
                            "records": leaf_only,
                            "gold_refs": None,
                            "gold_value": str(counties[tc]["populations"][ty]),
                        }
                    )
    return views


def _build_table_views(source: str, items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Build 96 complete + 48 missing-link views for 24 `one` or `two` table items."""
    views: list[dict[str, Any]] = []
    for base_idx, item in enumerate(items):
        bid = item["nt"]
        qtext = item["question"]
        sel_col = item["filter_header"]
        props = item["prop_headers"]  # [gold_prop, alt_prop]
        sels = item["selectors"]  # [gold_sel, alt_sel]
        vals = item["values_2x2"]  # [[v(p0,s0), v(p0,s1)], [v(p1,s0), v(p1,s1)]]
        fixed_slice = item.get("fixed")

        rng = Random(int(canonical_hash("rv2_tlayout", source, bid)[:12], 16))
        keys = list(KEY_TOKENS)
        rng.shuffle(keys)
        perm = list(range(6))
        rng.shuffle(perm)

        # 4 worlds: (prop_flip, sel_flip) in (0,0), (1,0), (0,1), (1,1)
        for world_idx, (p_flip, s_flip) in enumerate(((0, 0), (1, 0), (0, 1), (1, 1))):
            raw_rows: list[tuple[str, dict[str, Any]]] = []
            for pj in (0, 1):
                raw_rows.append((f"bridge_{pj}", {"property": props[pj], "key": keys[pj ^ p_flip]}))
                for sj in (0, 1):
                    raw_rows.append(
                        (
                            f"leaf_{pj}_{sj}",
                            {
                                "key": keys[pj],
                                "selector": sels[sj ^ s_flip],
                                "value": vals[pj][sj],
                            },
                        )
                    )
            records: dict[str, dict[str, Any]] = {}
            tag_to_id: dict[str, str] = {}
            for slot_idx, orig_idx in enumerate(perm):
                rid = RECORD_IDS[slot_idx]
                tag, rec = raw_rows[orig_idx]
                records[rid] = rec
                tag_to_id[tag] = rid

            # Target property is props[0] -> keys[0 ^ p_flip] -> leaf pj = p_flip
            # Target selector is sels[0] -> appears on leaf sj where sj ^ s_flip == 0 => sj = s_flip
            gold_r1 = tag_to_id["bridge_0"]
            gold_r2 = tag_to_id[f"leaf_{p_flip}_{s_flip}"]
            gold_val = vals[p_flip][s_flip]

            views.append(
                {
                    "view_id": f"{source}:{bid}:complete:w{world_idx}",
                    "family_id": f"{source}:{bid}:complete",
                    "source": source,
                    "base_id": bid,
                    "base_idx": base_idx,
                    "view_kind": "complete",
                    "world": world_idx,
                    "question": qtext,
                    "selector_column": sel_col,
                    "fixed_slice": fixed_slice,
                    "records": records,
                    "gold_refs": [gold_r1, gold_r2],
                    "gold_value": str(gold_val),
                }
            )

            # Missing-link control: remove both property->key bridges, keeping BOTH selector orientations (p_flip == 0)
            if p_flip == 0:
                leaf_only = {rid: rec for rid, rec in records.items() if "value" in rec}
                assert len(leaf_only) == 4
                views.append(
                    {
                        "view_id": f"{source}:{bid}:missing_link:s{s_flip}",
                        "family_id": f"{source}:{bid}:missing_link",
                        "source": source,
                        "base_id": bid,
                        "base_idx": base_idx,
                        "view_kind": "missing_link",
                        "world": s_flip,
                        "question": qtext,
                        "selector_column": sel_col,
                        "fixed_slice": fixed_slice,
                        "records": leaf_only,
                        "gold_refs": None,
                        "gold_value": str(vals[0][s_flip]),
                    }
                )
    return views


def compute_literal_baselines(items: list[dict[str, Any]]) -> dict[str, Any]:
    """Compute the 3 frozen zero-metadata literal baselines from wikisql-frame.md on fresh table units."""
    tok_re = re.compile(r"[0-9a-z]+")

    def tok_set(s: str) -> set[str]:
        return set(tok_re.findall(norm_compat(s)))

    def word_bound_hit(label: str, q: str) -> bool:
        ln = norm_compat(label)
        qn = norm_compat(q)
        return bool(re.search(r"(?<![0-9a-z])" + re.escape(ln) + r"(?![0-9a-z])", qn))

    def choose_axis(options: list[str], q: str, policy: str) -> int:
        qt = tok_set(q)
        scored = []
        for idx, opt in enumerate(options):
            on = norm_compat(opt)
            if policy == "lex_first":
                key = (on,)
            elif policy == "token_overlap":
                ot = tok_set(opt)
                frac = (len(ot & qt) / len(ot)) if ot else 0.0
                key = (-frac, on)
            else:  # exact_then_overlap
                exact = 1 if word_bound_hit(opt, q) else 0
                ot = tok_set(opt)
                frac = (len(ot & qt) / len(ot)) if ot else 0.0
                key = (-exact, -frac, on)
            scored.append((key, idx))
        scored.sort()
        return scored[0][1]

    out: dict[str, Any] = {}
    for policy in ("lex_first", "token_overlap", "exact_then_overlap"):
        joint = prop_ok = sel_ok = 0
        for it in items:
            q = it["question"]
            p_pick = choose_axis(it["prop_headers"], q, policy)
            s_pick = choose_axis(it["selectors"], q, policy)
            prop_ok += int(p_pick == 0)
            sel_ok += int(s_pick == 0)
            joint += int(p_pick == 0 and s_pick == 0)
        n = len(items)
        out[policy] = {
            "n": n,
            "prop_hit": prop_ok,
            "sel_hit": sel_ok,
            "joint_hit": joint,
            "joint_rate": round(joint / n, 6) if n else 0.0,
        }
    return out


def expand_views_to_calls(views: list[dict[str, Any]], *, seed: str = "rv2_calls_v1") -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Expand blind views into 3-arm calls with 6-permutation Latin-square ordering and byte-identical Arm 2/3 check."""
    colab_rows: list[dict[str, Any]] = []
    manifest_rows: list[dict[str, Any]] = []

    for v in views:
        perm = ARM_PERMS[v["base_idx"] % len(ARM_PERMS)]
        arm_messages: dict[str, list[dict[str, str]]] = {}
        for arm in ARMS:
            arm_messages[arm] = _make_messages(
                source=v["source"],
                arm=arm,
                question=v["question"],
                records=v["records"],
                selector_column=v["selector_column"],
                fixed_slice=v["fixed_slice"],
            )
        # Hard protocol invariant: Arm 2 and Arm 3 MUST have byte-identical prompts!
        h2 = sha256_bytes(canonical_json_bytes(arm_messages["free_2_ref"]))
        h3 = sha256_bytes(canonical_json_bytes(arm_messages["constrained_2_ref"]))
        assert h2 == h3, f"Arm 2 vs Arm 3 prompt drift on {v['view_id']}: {h2} != {h3}"

        for arm_order_idx, arm in enumerate(perm):
            call_id = "c_" + canonical_hash(seed, v["view_id"], arm)[:16]
            msgs = arm_messages[arm]
            colab_rows.append(
                {
                    "call_id": call_id,
                    "arm": arm,
                    "messages": msgs,
                }
            )
            manifest_rows.append(
                {
                    "call_id": call_id,
                    "view_id": v["view_id"],
                    "family_id": v["family_id"],
                    "source": v["source"],
                    "base_id": v["base_id"],
                    "base_idx": v["base_idx"],
                    "view_kind": v["view_kind"],
                    "world": v["world"],
                    "arm": arm,
                    "arm_order_idx": arm_order_idx,
                    "messages_sha256": sha256_bytes(canonical_json_bytes(msgs)),
                    "records": v["records"],
                    "gold_refs": v["gold_refs"],
                    "gold_value": v["gold_value"],
                }
            )

    # Sort colab calls in deterministic pseudo-random order (breaking any base/world grouping in runtime stream)
    order_key = lambda row: canonical_hash(seed + "_order", row["call_id"])
    colab_rows.sort(key=order_key)
    return colab_rows, manifest_rows


def build_fictional_calibration_bundle(out_dir: Path, *, n_per_source: int = 2) -> dict[str, Any]:
    """Generate a 100% fictional timing-calibration bundle (zero real benchmark items)."""
    fake_pairs = []
    fake_wordings: dict[str, list[dict[str, Any]]] = {}
    for i in range(n_per_source):
        pid = f"fict_place_{i}"
        ca = f"Northvale Shire {i}"
        cb = f"Southbrook District {i}"
        fake_pairs.append(
            {
                "pair_id": pid,
                "state": "Fictionalia",
                "us": "XX",
                "counties": [
                    {"name": ca, "years": ["2020", "2022"], "populations": [str(10100 + 7 * i), str(10500 + 7 * i)]},
                    {"name": cb, "years": ["2020", "2022"], "populations": [str(20200 + 11 * i), str(20900 + 11 * i)]},
                ],
            }
        )
        fake_wordings[pid] = [
            {"intent_idx": 0, "target_county_idx": 0, "target_year_idx": 0, "question": f"What was the 2020 resident count of {ca} (distinct from {cb} and 2022)?"},
            {"intent_idx": 1, "target_county_idx": 0, "target_year_idx": 1, "question": f"What was the 2022 resident count of {ca} (distinct from {cb} and 2020)?"},
            {"intent_idx": 2, "target_county_idx": 1, "target_year_idx": 0, "question": f"What was the 2020 resident count of {cb} (distinct from {ca} and 2022)?"},
            {"intent_idx": 3, "target_county_idx": 1, "target_year_idx": 1, "question": f"What was the 2022 resident count of {cb} (distinct from {ca} and 2020)?"},
        ]
    fake_one = [
        {
            "nt": f"fict_one_{i}",
            "question": f"What is the Code for Station Alpha-{i}?",
            "filter_header": "Station",
            "prop_headers": ["Code", "Zone"],
            "selectors": [f"Alpha-{i}", f"Beta-{i}"],
            "values_2x2": [[f"A{i}1", f"B{i}2"], [f"Z{i}3", f"Z{i}4"]],
        }
        for i in range(n_per_source)
    ]
    fake_two = [
        {
            "nt": f"fict_two_{i}",
            "question": f"In Region North-{i}, what is the Manager for Branch East-{i}?",
            "fixed": ["Region", f"North-{i}"],
            "filter_header": "Branch",
            "prop_headers": ["Manager", "Auditor"],
            "selectors": [f"East-{i}", f"West-{i}"],
            "values_2x2": [[f"Mira-{i}", f"Nolan-{i}"], [f"Owen-{i}", f"Pia-{i}"]],
        }
        for i in range(n_per_source)
    ]

    views = (
        _build_places_views(fake_pairs, fake_wordings)
        + _build_table_views("one", fake_one)
        + _build_table_views("two", fake_two)
    )
    colab_rows, manifest_rows = expand_views_to_calls(views, seed="rv2_fict_cal_v1")
    out_dir.mkdir(parents=True, exist_ok=True)
    req_path = out_dir / "colab_requests.jsonl"
    man_path = out_dir / "private_manifest.jsonl"
    req_path.write_text("\n".join(json.dumps(r, ensure_ascii=False) for r in colab_rows) + "\n", encoding="utf-8")
    man_path.write_text("\n".join(json.dumps(r, ensure_ascii=False) for r in manifest_rows) + "\n", encoding="utf-8")
    return {
        "mode": "fictional_calibration",
        "views": len(views),
        "calls": len(colab_rows),
        "requests_sha256": sha256_bytes(req_path.read_bytes()),
        "manifest_sha256": sha256_bytes(man_path.read_bytes()),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_fict = sub.add_parser("fictional-calibration")
    p_fict.add_argument("--out-dir", type=Path, required=True)
    p_fict.add_argument("--n-per-source", type=int, default=2)

    p_build = sub.add_parser("build")
    p_build.add_argument("--inventory", type=Path, required=True)
    p_build.add_argument("--places-wordings", type=Path, required=True)
    p_build.add_argument("--table-policy", choices=("policy_A_strict_transfer_exclusion", "policy_B_disjoint_two_first"), required=True)
    p_build.add_argument("--out-dir", type=Path, required=True)
    args = parser.parse_args()

    if args.cmd == "fictional-calibration":
        print(json.dumps(build_fictional_calibration_bundle(args.out_dir, n_per_source=args.n_per_source), indent=2))
        return

    inv = json.loads(args.inventory.read_text(encoding="utf-8"))
    wordings = json.loads(args.places_wordings.read_text(encoding="utf-8"))
    county_pairs = inv["counties"]["selected_pairs"]
    tpol = inv["squall"][args.table_policy]
    one_items = tpol["selected_one"]
    two_items = tpol["selected_two"]

    views = (
        _build_places_views(county_pairs, wordings)
        + _build_table_views("one", one_items)
        + _build_table_views("two", two_items)
    )
    colab_rows, manifest_rows = expand_views_to_calls(views, seed="rv2_prod_v1")
    args.out_dir.mkdir(parents=True, exist_ok=True)
    req_path = args.out_dir / "colab_requests.jsonl"
    man_path = args.out_dir / "private_manifest.jsonl"
    req_path.write_text("\n".join(json.dumps(r, ensure_ascii=False) for r in colab_rows) + "\n", encoding="utf-8")
    man_path.write_text("\n".join(json.dumps(r, ensure_ascii=False) for r in manifest_rows) + "\n", encoding="utf-8")

    summary = {
        "schema_version": "ReadoutV2BundleBuild@v1",
        "counts": {
            "places_bases": len(county_pairs),
            "one_bases": len(one_items),
            "two_bases": len(two_items),
            "views": len(views),
            "calls": len(colab_rows),
        },
        "literal_baselines": {
            "one": compute_literal_baselines(one_items),
            "two": compute_literal_baselines(two_items),
        },
        "requests_sha256": sha256_bytes(req_path.read_bytes()),
        "manifest_sha256": sha256_bytes(man_path.read_bytes()),
    }
    (args.out_dir / "build_summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
