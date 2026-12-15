"""Inventory fresh, zero-overlap 24x3 base units from US Counties (2020/2022) and SQUALL/WTQ train.

Strictly read-only on source archives and exclusion index. Reports exact yields and deficits honestly.
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import re
import zipfile
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

from common import (
    SAFETY_RE,
    canonical_hash,
    canonical_json_bytes,
    norm_compat,
    norm_nfkc_alnum,
    projected_rectangle_identity,
    sha256_bytes,
    strip_place_suffix,
    table_cell_bag_identity,
    table_ordered_identity,
    table_permutation_invariant_identity,
    token_subsequence_overlap,
    word_tokens,
)
from exclusion_index import scan_tabel_gz_for_candidates

COUNTY_YEARS = ("2020", "2022")
NAME_BANNED_RE = re.compile(
    r"\b(?:https?|www|execute|ignore|please|print|system|assistant|instruction|return|visit)\b",
    re.IGNORECASE,
)
COL_RE = re.compile(r"^c([0-9]+)(?:_[a-z0-9_]+)?$")


def _unquote_sql_literal(tok_type: str, raw: str) -> str:
    s = raw.strip()
    if tok_type == "Literal.String" and len(s) >= 2 and s[0] == "'" and s[-1] == "'":
        s = s[1:-1].replace("''", "'")
    return s


def inventory_counties(
    counties_dir: Path,
    exclusion: dict[str, Any],
    *,
    target_n: int = 24,
) -> dict[str, Any]:
    gaz_path = counties_dir / "2023_Gaz_counties_national.zip"
    est_path = counties_dir / "co-est2023-alldata.csv"
    gaz_bytes = gaz_path.read_bytes()
    est_bytes = est_path.read_bytes()

    with zipfile.ZipFile(io.BytesIO(gaz_bytes)) as zf:
        member = zf.namelist()[0]
        gaz_rows = list(csv.DictReader(io.StringIO(zf.read(member).decode("utf-8-sig")), delimiter="\t"))
    est_rows = list(csv.DictReader(io.StringIO(est_bytes.decode("cp1252"))))

    hist_full = set(exclusion["places"]["full_names"])
    hist_stripped = set(exclusion["places"]["stripped_names"])
    hist_toks = [tuple(t) for t in exclusion["places"]["token_seqs"]]
    # Index historical token tuples by individual words for fast subsequence check.
    hist_by_word: dict[str, list[tuple[str, ...]]] = defaultdict(list)
    for t in hist_toks:
        for w in set(t):
            hist_by_word[w].append(t)

    def overlaps_historical_place(name: str) -> bool:
        n_full = norm_compat(name)
        n_strip = strip_place_suffix(name)
        if n_full in hist_full or n_strip in hist_stripped or n_full in hist_stripped:
            return True
        c_toks = word_tokens(n_strip)
        if not c_toks:
            return True
        seen: set[tuple[str, ...]] = set()
        for w in c_toks:
            for ht in hist_by_word.get(w, ()):
                if ht in seen:
                    continue
                seen.add(ht)
                if token_subsequence_overlap(c_toks, ht):
                    return True
        return False

    est_by_fips: dict[str, list[dict[str, str]]] = defaultdict(list)
    for row in est_rows:
        if row.get("SUMLEV") == "050" and len(row.get("STATE", "")) == 2 and len(row.get("COUNTY", "")) == 3:
            est_by_fips[row["STATE"] + row["COUNTY"]].append(row)

    gaz_geoid_counts = Counter(r["GEOID"] for r in gaz_rows)
    gaz_name_counts = Counter((r["USPS"], norm_compat(r["NAME"])) for r in gaz_rows)
    stats: Counter[str] = Counter(gaz_rows=len(gaz_rows), est_counties=len(est_by_fips))
    qualified_by_state: dict[str, list[dict[str, Any]]] = defaultdict(list)

    for i, r in enumerate(gaz_rows):
        geoid = r["GEOID"].strip()
        name = r["NAME"].strip()
        usps = r["USPS"].strip()
        if not re.fullmatch(r"[0-9]{5}", geoid) or gaz_geoid_counts[geoid] != 1 or not re.fullmatch(r"[A-Z]{2}", usps):
            stats["invalid_id"] += 1
            continue
        matched = est_by_fips.get(geoid, [])
        if len(matched) != 1:
            stats["unmatched_est"] += 1
            continue
        er = matched[0]
        if name != er["CTYNAME"].strip() or not er["STNAME"].strip():
            stats["name_mismatch"] += 1
            continue
        if gaz_name_counts[(usps, norm_compat(name))] != 1:
            stats["homonym"] += 1
            continue
        if (
            not re.fullmatch(r"[a-zA-Z .'-]{1,64}", name)
            or not re.search(r"[a-zA-Z]", name)
            or SAFETY_RE.search(name)
            or NAME_BANNED_RE.search(name)
        ):
            stats["text_filter"] += 1
            continue
        if overlaps_historical_place(name):
            stats["historical_place_overlap"] += 1
            continue
        pops = [er["POPESTIMATE" + y].strip() for y in COUNTY_YEARS]
        if not all(re.fullmatch(r"[0-9]+", v) and int(v) >= 10 and int(v) not in (2020, 2022) for v in pops):
            stats["numeric_filter"] += 1
            continue
        if int(pops[0]) == int(pops[1]):
            stats["equal_years"] += 1
            continue
        stats["qualified_counties"] += 1
        qualified_by_state[usps].append(
            {
                "geoid": geoid,
                "us": usps,
                "state": er["STNAME"].strip(),
                "name": name,
                "stripped": strip_place_suffix(name),
                "years": list(COUNTY_YEARS),
                "populations": pops,
            }
        )

    pairs: list[dict[str, Any]] = []
    used_stripped_globally: set[str] = set()
    for usps in sorted(qualified_by_state):
        rows = sorted(qualified_by_state[usps], key=lambda x: canonical_hash("rv2_county1", x["geoid"]))
        # Filter to unique stripped names globally as well for maximum clarity.
        clean_rows: list[dict[str, Any]] = []
        for item in rows:
            if item["stripped"] in used_stripped_globally:
                stats["global_stripped_dup"] += 1
                continue
            used_stripped_globally.add(item["stripped"])
            clean_rows.append(item)
        stats["odd_remainder"] += len(clean_rows) % 2
        for j in range(0, len(clean_rows) - 1, 2):
            a, b = clean_rows[j], clean_rows[j + 1]
            if len(set(map(int, a["populations"] + b["populations"]))) != 4:
                stats["pop_collision"] += 1
                continue
            if token_subsequence_overlap(word_tokens(a["stripped"]), word_tokens(b["stripped"])):
                stats["pair_alias"] += 1
                continue
            pair_id = canonical_hash("rv2_county_pair", a["geoid"], b["geoid"])[:16]
            pairs.append({"pair_id": pair_id, "state": a["state"], "us": a["us"], "counties": [a, b]})

    pairs.sort(key=lambda p: canonical_hash("rv2_county_order", p["pair_id"]))
    selected = pairs[:target_n]
    return {
        "source_pins": {
            "gaz_zip_sha256": sha256_bytes(gaz_bytes),
            "est_csv_sha256": sha256_bytes(est_bytes),
        },
        "years": list(COUNTY_YEARS),
        "stats": dict(stats),
        "available_pairs": len(pairs),
        "target_n": target_n,
        "deficit": max(0, target_n - len(pairs)),
        "selected_pairs": selected,
    }


def _parse_squall_simple_sql(sql: list[Any]) -> tuple[str, int, list[tuple[int, str]]] | None:
    """Parse strictly non-aggregate single-table 1-eq or 2-eq SELECT queries.

    Returns (kind, sel_col_0idx, [(pred_col_0idx, literal), ...]) or None.
    Requires raw exact column references (no derived _number/_parsed/_list transformations
    unless verified verbatim against CSV cell text downstream).
    """
    if not sql:
        return None
    toks = [(t[0], str(t[1])) for t in sql]
    low = [(a, b.lower()) for a, b in toks]

    def parse_col(tok_type: str, raw: str) -> int | None:
        if tok_type != "Column":
            return None
        # Allow raw column c<k> and c<k>_number (verbatim CSV cell equality is strictly enforced downstream).
        m = re.fullmatch(r"c([0-9]+)(?:_number)?", raw.lower())
        if not m:
            return None
        idx = int(m.group(1)) - 1
        return idx if idx >= 0 else None

    if len(toks) == 8:
        if (
            low[0] == ("Keyword", "select")
            and low[2] == ("Keyword", "from")
            and low[3] == ("Keyword", "w")
            and low[4] == ("Keyword", "where")
            and low[6] == ("Keyword", "=")
            and toks[7][0].startswith("Literal")
        ):
            sel = parse_col(*toks[1])
            p1 = parse_col(*toks[5])
            if sel is not None and p1 is not None and sel != p1:
                return ("one", sel, [(p1, _unquote_sql_literal(*toks[7]))])
    elif len(toks) == 12:
        if (
            low[0] == ("Keyword", "select")
            and low[2] == ("Keyword", "from")
            and low[3] == ("Keyword", "w")
            and low[4] == ("Keyword", "where")
            and low[6] == ("Keyword", "=")
            and toks[7][0].startswith("Literal")
            and low[8] == ("Keyword", "and")
            and low[10] == ("Keyword", "=")
            and toks[11][0].startswith("Literal")
        ):
            sel = parse_col(*toks[1])
            p1 = parse_col(*toks[5])
            p2 = parse_col(*toks[9])
            if sel is not None and p1 is not None and p2 is not None and len({sel, p1, p2}) == 3:
                return (
                    "two",
                    sel,
                    [
                        (p1, _unquote_sql_literal(*toks[7])),
                        (p2, _unquote_sql_literal(*toks[11])),
                    ],
                )
    return None


def _col_type_kind(col_meta: list[Any], idx: int) -> str:
    """WikiSQL-aligned 2-way coarse column type (number vs text)."""
    if 0 <= idx < len(col_meta):
        return "number" if str(col_meta[idx][3]) == "number" else "text"
    return "unknown"


def _find_one_rectangles(
    headers: list[str],
    rows: list[list[str]],
    col_types: list[str],
    pred: int,
    sel: int,
    row_idx: int,
) -> list[tuple[int, int]]:
    h_norm = [norm_compat(c) for c in headers]
    r_norm = [[norm_compat(v) for v in r] for r in rows]
    h_counts = Counter(h_norm)
    p_counts = Counter(r[pred] for r in r_norm)
    if h_counts[h_norm[pred]] != 1 or h_counts[h_norm[sel]] != 1 or p_counts[r_norm[row_idx][pred]] != 1:
        return []
    out: list[tuple[int, int]] = []
    for alt_col in range(len(headers)):
        if alt_col in (pred, sel):
            continue
        if col_types[alt_col] != col_types[sel]:
            continue
        if h_counts[h_norm[alt_col]] != 1:
            continue
        for alt_row, other in enumerate(r_norm):
            if alt_row == row_idx or p_counts[other[pred]] != 1:
                continue
            labels = [
                h_norm[pred],
                h_norm[sel],
                h_norm[alt_col],
                r_norm[row_idx][pred],
                other[pred],
                r_norm[row_idx][sel],
                r_norm[row_idx][alt_col],
                other[sel],
                other[alt_col],
            ]
            if len(set(labels)) == 9 and all(any(ch.isalnum() for ch in s) for s in labels):
                out.append((alt_col, alt_row))
    return out


def _find_two_rectangles(
    headers: list[str],
    rows: list[list[str]],
    col_types: list[str],
    fixed_col: int,
    fixed_lit: str,
    active_col: int,
    sel: int,
    row_idx: int,
) -> list[tuple[int, int]]:
    """Find 2x2 distinct-cell rectangle inside the fixed_col == fixed_lit slice (11 distinct labels)."""
    h_norm = [norm_compat(c) for c in headers]
    r_norm = [[norm_compat(v) for v in r] for r in rows]
    h_counts = Counter(h_norm)
    if any(h_counts[h_norm[c]] != 1 for c in (fixed_col, active_col, sel)):
        return []
    fl = norm_compat(fixed_lit)
    slice_indices = [i for i, r in enumerate(r_norm) if r[fixed_col] == fl]
    if row_idx not in slice_indices or len(slice_indices) < 2:
        return []
    active_counts_in_slice = Counter(r_norm[i][active_col] for i in slice_indices)
    if active_counts_in_slice[r_norm[row_idx][active_col]] != 1:
        return []

    out: list[tuple[int, int]] = []
    for alt_col in range(len(headers)):
        if alt_col in (fixed_col, active_col, sel):
            continue
        if col_types[alt_col] != col_types[sel]:
            continue
        if h_counts[h_norm[alt_col]] != 1:
            continue
        for alt_row in slice_indices:
            if alt_row == row_idx or active_counts_in_slice[r_norm[alt_row][active_col]] != 1:
                continue
            labels = [
                h_norm[fixed_col],
                fl,
                h_norm[active_col],
                h_norm[sel],
                h_norm[alt_col],
                r_norm[row_idx][active_col],
                r_norm[alt_row][active_col],
                r_norm[row_idx][sel],
                r_norm[row_idx][alt_col],
                r_norm[alt_row][sel],
                r_norm[alt_row][alt_col],
            ]
            if len(set(labels)) == 11 and all(any(ch.isalnum() for ch in s) for s in labels):
                out.append((alt_col, alt_row))
    return out


def inventory_squall(
    squall_dir: Path,
    exclusion: dict[str, Any],
    tabel_gz_path: Path | None,
    *,
    target_n: int = 24,
) -> dict[str, Any]:
    sq_path = squall_dir / "squall.json"
    wtq_path = squall_dir / "WikiTableQuestions-1.0.2-compact.zip"
    sq_bytes = sq_path.read_bytes()
    wtq_bytes = wtq_path.read_bytes()
    sq_items = json.loads(sq_bytes.decode("utf-8"))

    # Read ONLY training.tsv (strictly exclude test/pristine splits!).
    train_utterances: dict[str, tuple[str, str, str]] = {}
    csv_cache: dict[str, tuple[list[str], list[list[str]]]] = {}
    with zipfile.ZipFile(io.BytesIO(wtq_bytes)) as zf:
        train_tsv = zf.read("WikiTableQuestions/data/training.tsv").decode("utf-8")
        for row in csv.DictReader(io.StringIO(train_tsv), delimiter="\t"):
            train_utterances[row["id"]] = (row["utterance"], row["context"], row["targetValue"])

        def load_csv(context_rel: str) -> tuple[list[str], list[list[str]]] | None:
            if context_rel in csv_cache:
                return csv_cache[context_rel]
            member = "WikiTableQuestions/" + context_rel
            try:
                raw_csv = zf.read(member).decode("utf-8")
            except KeyError:
                return None
            parsed = list(csv.reader(io.StringIO(raw_csv)))
            if len(parsed) < 3:
                return None
            headers = parsed[0]
            rows = parsed[1:]
            if not headers or any(len(r) != len(headers) for r in rows):
                return None
            csv_cache[context_rel] = (headers, rows)
            return headers, rows

        hist_ordered = set(exclusion["union_tables"]["ordered"])
        hist_perm = set(exclusion["union_tables"]["perm_inv"])
        hist_bag = set(exclusion["union_tables"]["cell_bag"])
        hist_qc = set(exclusion["union_questions"]["compat_hashes"])
        hist_qa = set(exclusion["union_questions"]["alnum_hashes"])

        stats: Counter[str] = Counter(squall_total=len(sq_items))
        raw_candidates: dict[str, list[dict[str, Any]]] = {"one": [], "two": []}
        cand_ordered_hashes: set[str] = set()
        cand_perm_hashes: set[str] = set()
        cand_bag_hashes: set[str] = set()
        cand_shapes: set[tuple[int, int]] = set()

        for item in sq_items:
            nt_id = item["nt"]
            if nt_id not in train_utterances:
                stats["not_in_wtq_train"] += 1
                continue
            parsed_sql = _parse_squall_simple_sql(item.get("sql") or [])
            if parsed_sql is None:
                stats["sql_not_simple_raw"] += 1
                continue
            kind, sel, preds = parsed_sql
            stats[f"sql_raw_{kind}"] += 1

            utterance, ctx_rel, wtq_target = train_utterances[nt_id]
            loaded = load_csv(ctx_rel)
            if loaded is None:
                stats[f"{kind}_bad_csv"] += 1
                continue
            headers, rows = loaded
            ncols = len(headers)
            col_meta = item.get("columns") or []
            if len(col_meta) != ncols or sel >= ncols or any(p >= ncols for p, _ in preds):
                stats[f"{kind}_col_mismatch"] += 1
                continue
            col_types = [_col_type_kind(col_meta, j) for j in range(ncols)]

            # Safety check
            if (
                SAFETY_RE.search(utterance)
                or any(SAFETY_RE.search(h) for h in headers)
                or any(SAFETY_RE.search(v) for r in rows for v in r)
            ):
                stats[f"{kind}_safety"] += 1
                continue

            # Historical table & question exclusion check (before TabEL gz scan)
            oh = table_ordered_identity(headers, rows)
            ph = table_permutation_invariant_identity(headers, rows)
            bh = table_cell_bag_identity(headers, rows)
            qc = canonical_hash("q_c", norm_compat(utterance))
            qa = canonical_hash("q_a", norm_nfkc_alnum(utterance))
            if ph is None:
                stats[f"{kind}_dup_headers"] += 1
                continue
            if oh in hist_ordered or ph in hist_perm or bh in hist_bag:
                stats[f"{kind}_hist_table_overlap"] += 1
                continue
            if qc in hist_qc or qa in hist_qa:
                stats[f"{kind}_hist_question_overlap"] += 1
                continue

            # Exact row match check (verbatim normalized string match)
            matching_rows = [
                ri
                for ri, r in enumerate(rows)
                if all(norm_compat(r[pcol]) == norm_compat(plit) for pcol, plit in preds)
            ]
            if len(matching_rows) != 1:
                stats[f"{kind}_nonunique_row_match"] += 1
                continue
            ri = matching_rows[0]
            # Verify WTQ target matches exact cell value (verbatim sanity check)
            if norm_compat(rows[ri][sel]) != norm_compat(wtq_target):
                stats[f"{kind}_target_cell_mismatch"] += 1
                continue

            if kind == "one":
                pcol, plit = preds[0]
                rects = _find_one_rectangles(headers, rows, col_types, pcol, sel, ri)
                if not rects:
                    stats["one_no_rectangle"] += 1
                    continue
                alt_col, alt_row = min(rects, key=lambda x: (canonical_hash("rv2_alt1", nt_id, *x), *x))
                rect_id = projected_rectangle_identity(
                    filter_header=headers[pcol],
                    prop_headers=(headers[sel], headers[alt_col]),
                    selectors=(rows[ri][pcol], rows[alt_row][pcol]),
                    values_2x2=(
                        (rows[ri][sel], rows[alt_row][sel]),
                        (rows[ri][alt_col], rows[alt_row][alt_col]),
                    ),
                )
                raw_candidates["one"].append(
                    {
                        "nt": nt_id,
                        "tbl": item["tbl"],
                        "context": ctx_rel,
                        "question": utterance,
                        "ordered_hash": oh,
                        "perm_hash": ph,
                        "bag_hash": bh,
                        "rect_hash": rect_id,
                        "filter_header": headers[pcol],
                        "prop_headers": [headers[sel], headers[alt_col]],
                        "selectors": [rows[ri][pcol], rows[alt_row][pcol]],
                        "values_2x2": [
                            [rows[ri][sel], rows[alt_row][sel]],
                            [rows[ri][alt_col], rows[alt_row][alt_col]],
                        ],
                    }
                )
            else:
                # Two-equality: try both (fixed, active) assignments in deterministic order
                valid_orientations: list[tuple[int, str, int, str, list[tuple[int, int]]]] = []
                (p1, l1), (p2, l2) = preds
                for fcol, flit, acol, alit in ((p1, l1, p2, l2), (p2, l2, p1, l1)):
                    rects = _find_two_rectangles(headers, rows, col_types, fcol, flit, acol, sel, ri)
                    if rects:
                        valid_orientations.append((fcol, flit, acol, alit, rects))
                if not valid_orientations:
                    stats["two_no_rectangle"] += 1
                    continue
                # Deterministic choice of (fixed, active) orientation and alt rectangle
                fcol, flit, acol, alit, rects = min(
                    valid_orientations,
                    key=lambda o: (canonical_hash("rv2_orient2", nt_id, o[0], o[2]), o[0], o[2]),
                )
                alt_col, alt_row = min(rects, key=lambda x: (canonical_hash("rv2_alt2", nt_id, *x), *x))
                rect_id = projected_rectangle_identity(
                    filter_header=headers[acol],
                    prop_headers=(headers[sel], headers[alt_col]),
                    selectors=(rows[ri][acol], rows[alt_row][acol]),
                    values_2x2=(
                        (rows[ri][sel], rows[alt_row][sel]),
                        (rows[ri][alt_col], rows[alt_row][alt_col]),
                    ),
                    fixed_predicate=(headers[fcol], rows[ri][fcol]),
                )
                raw_candidates["two"].append(
                    {
                        "nt": nt_id,
                        "tbl": item["tbl"],
                        "context": ctx_rel,
                        "question": utterance,
                        "ordered_hash": oh,
                        "perm_hash": ph,
                        "bag_hash": bh,
                        "rect_hash": rect_id,
                        "fixed": [headers[fcol], rows[ri][fcol]],
                        "filter_header": headers[acol],
                        "prop_headers": [headers[sel], headers[alt_col]],
                        "selectors": [rows[ri][acol], rows[alt_row][acol]],
                        "values_2x2": [
                            [rows[ri][sel], rows[alt_row][sel]],
                            [rows[ri][alt_col], rows[alt_row][alt_col]],
                        ],
                    }
                )
            cand_ordered_hashes.add(oh)
            cand_perm_hashes.add(ph)
            cand_bag_hashes.add(bh)
            cand_shapes.add((len(headers), len(rows)))

    # Full streaming TabEL tables.json.gz collision scan (exact shape + 3-hash verification)
    tabel_scan = (
        scan_tabel_gz_for_candidates(
            tabel_gz_path, cand_ordered_hashes, cand_perm_hashes, cand_bag_hashes, candidate_shapes=cand_shapes
        )
        if tabel_gz_path is not None and tabel_gz_path.exists()
        else {"scanned": 0, "shape_matched": 0, "ordered_hits": [], "perm_hits": [], "bag_hits": []}
    )
    t_ord = set(tabel_scan["ordered_hits"])
    t_perm = set(tabel_scan["perm_hits"])
    t_bag = set(tabel_scan["bag_hits"])

    def filter_tabel(cands: list[dict[str, Any]], label: str) -> list[dict[str, Any]]:
        kept = []
        for c in cands:
            if c["ordered_hash"] in t_ord or c["perm_hash"] in t_perm or c["bag_hash"] in t_bag:
                stats[f"{label}_tabel_gz_overlap"] += 1
                continue
            kept.append(c)
        return kept

    clean_one = filter_tabel(raw_candidates["one"], "one")
    clean_two = filter_tabel(raw_candidates["two"], "two")

    # Deterministic table/question/rectangle deduplication
    def pack_disjoint(cands: list[dict[str, Any]], forbidden_tables: set[str], forbidden_qs: set[str], seed: str) -> list[dict[str, Any]]:
        ordered = sorted(cands, key=lambda c: canonical_hash(seed, c["nt"]))
        seen_t = set(forbidden_tables)
        seen_q = set(forbidden_qs)
        seen_r: set[str] = set()
        out = []
        for c in ordered:
            qn = norm_compat(c["question"])
            if c["perm_hash"] in seen_t or c["tbl"] in seen_t or qn in seen_q or c["rect_hash"] in seen_r:
                continue
            seen_t.add(c["perm_hash"])
            seen_t.add(c["tbl"])
            seen_q.add(qn)
            seen_r.add(c["rect_hash"])
            out.append(c)
        return out

    # Policy A (strict transfer.py style): exclude ALL one-eligible tables from two
    all_one_tables = {c["perm_hash"] for c in clean_one} | {c["tbl"] for c in clean_one}
    all_one_qs = {norm_compat(c["question"]) for c in clean_one}
    packed_one = pack_disjoint(clean_one, set(), set(), "rv2_squall_one")
    packed_two_strict = pack_disjoint(clean_two, all_one_tables, all_one_qs, "rv2_squall_two_strict")

    # Policy B (disjoint selection): pack two first, then pack one strictly disjoint from ALL two-selected tables
    packed_two_first = pack_disjoint(clean_two, set(), set(), "rv2_squall_two_first")
    two_first_tables = {c["perm_hash"] for c in packed_two_first} | {c["tbl"] for c in packed_two_first}
    two_first_qs = {norm_compat(c["question"]) for c in packed_two_first}
    packed_one_after_two = pack_disjoint(clean_one, two_first_tables, two_first_qs, "rv2_squall_one_after_two")

    return {
        "source_pins": {
            "squall_json_sha256": sha256_bytes(sq_bytes),
            "wtq_zip_sha256": sha256_bytes(wtq_bytes),
        },
        "stats": dict(stats),
        "tabel_gz_scan": {
            "scanned_tables": tabel_scan["scanned"],
            "ordered_hits": len(t_ord),
            "perm_hits": len(t_perm),
            "bag_hits": len(t_bag),
        },
        "clean_raw_counts": {"one": len(clean_one), "two": len(clean_two)},
        "policy_A_strict_transfer_exclusion": {
            "one_available": len(packed_one),
            "two_available": len(packed_two_strict),
            "one_deficit": max(0, target_n - len(packed_one)),
            "two_deficit": max(0, target_n - len(packed_two_strict)),
            "selected_one": packed_one[:target_n],
            "selected_two": packed_two_strict[:target_n],
        },
        "policy_B_disjoint_two_first": {
            "one_available": len(packed_one_after_two),
            "two_available": len(packed_two_first),
            "one_deficit": max(0, target_n - len(packed_one_after_two)),
            "two_deficit": max(0, target_n - len(packed_two_first)),
            "selected_one": packed_one_after_two[:target_n],
            "selected_two": packed_two_first[:target_n],
        },
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--exclusion-index", type=Path, required=True)
    parser.add_argument("--sources-root", type=Path, required=True)
    parser.add_argument("--tabel-gz", type=Path, default=None)
    parser.add_argument("--target-n", type=int, default=24)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()

    exclusion = json.loads(args.exclusion_index.read_text(encoding="utf-8"))
    counties = inventory_counties(args.sources_root / "counties", exclusion, target_n=args.target_n)
    squall = inventory_squall(args.sources_root / "squall", exclusion, args.tabel_gz, target_n=args.target_n)

    report = {
        "schema_version": "ReadoutV2FreshInventory@v1",
        "exclusion_index_sha256": exclusion["index_sha256"],
        "target_n": args.target_n,
        "counties": counties,
        "squall": squall,
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_bytes(canonical_json_bytes(report))
    compact = {
        "exclusion_index_sha256": exclusion["index_sha256"],
        "counties": {
            "available_pairs": counties["available_pairs"],
            "deficit": counties["deficit"],
            "stats": counties["stats"],
        },
        "squall": {
            "stats": squall["stats"],
            "tabel_gz_scan": squall["tabel_gz_scan"],
            "clean_raw_counts": squall["clean_raw_counts"],
            "policy_A_strict": {
                k: v for k, v in squall["policy_A_strict_transfer_exclusion"].items() if not k.startswith("selected_")
            },
            "policy_B_disjoint_two_first": {
                k: v for k, v in squall["policy_B_disjoint_two_first"].items() if not k.startswith("selected_")
            },
        },
    }
    print(json.dumps(compact, indent=2))


if __name__ == "__main__":
    main()
