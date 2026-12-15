"""Build and verify the 4-layer historical exclusion index over all 7 supply-pilot corpora.

Strictly read-only on --supply-root. Double-blind clean (zero personal paths).
"""
from __future__ import annotations

import argparse
import csv
import gzip
import io
import json
import tarfile
import zipfile
from pathlib import Path
from typing import Any

import pyarrow.parquet as pq

from common import (
    canonical_hash,
    canonical_json_bytes,
    delexicalize_places_text,
    norm_compat,
    norm_nfkc_alnum,
    sha256_bytes,
    strip_place_suffix,
    table_cell_bag_identity,
    table_ordered_identity,
    table_permutation_invariant_identity,
    word_tokens,
)

HISTORICAL_PLACE_SLOTS = ("Rivergate town", "Oakbrook city")
HISTORICAL_YEAR_SLOTS = ("2016", "2019")


def _index_places_gazetteer(priv: Path) -> dict[str, Any]:
    gaz_path = priv / "places" / "2023_Gaz_place_national.zip"
    raw = gaz_path.read_bytes()
    with zipfile.ZipFile(io.BytesIO(raw)) as zf:
        member = zf.namelist()[0]
        rows = list(csv.DictReader(io.StringIO(zf.read(member).decode("utf-8-sig")), delimiter="\t"))

    full_names: set[str] = set()
    stripped_names: set[str] = set()
    token_seqs: set[tuple[str, ...]] = set()
    geoids: set[str] = set()

    for r in rows:
        name = r["NAME"]
        geoids.add(r["GEOID"])
        full_names.add(norm_compat(name))
        stripped = strip_place_suffix(name)
        stripped_names.add(stripped)
        toks = word_tokens(stripped)
        if toks:
            token_seqs.add(toks)
        full_toks = word_tokens(name)
        if full_toks:
            token_seqs.add(full_toks)

    return {
        "source_sha256": sha256_bytes(raw),
        "row_count": len(rows),
        "geoid_count": len(geoids),
        "full_names": sorted(full_names),
        "stripped_names": sorted(stripped_names),
        "token_seqs": [list(t) for t in sorted(token_seqs)],
    }


def _index_places_wordings(priv: Path) -> dict[str, Any]:
    path = priv / "places-author" / "returned.json"
    raw = path.read_bytes()
    data = json.loads(raw.decode("utf-8"))
    delex: list[str] = []
    exact: set[str] = set()
    for wid in sorted(data):
        for text in data[wid]:
            exact.add(norm_compat(text))
            delex.append(
                delexicalize_places_text(
                    text, HISTORICAL_PLACE_SLOTS, HISTORICAL_YEAR_SLOTS
                )
            )
    return {
        "source_sha256": sha256_bytes(raw),
        "writer_count": len(data),
        "wording_count": len(delex),
        "exact_norm": sorted(exact),
        "delexicalized": sorted(set(delex)),
    }


def _index_wikisql_train(priv: Path) -> dict[str, Any]:
    path = priv / "wikisql" / "train.parquet"
    raw_sha = sha256_bytes(path.read_bytes())
    tbl = pq.read_table(path)
    ordered_ids: set[str] = set()
    perm_ids: set[str] = set()
    bag_ids: set[str] = set()
    q_compat: set[str] = set()
    q_alnum: set[str] = set()
    page_titles: set[str] = set()
    table_ids: set[str] = set()

    questions = tbl["question"].to_pylist()
    tables = tbl["table"].to_pylist()

    for q, t in zip(questions, tables, strict=True):
        q_compat.add(norm_compat(q))
        q_alnum.add(norm_nfkc_alnum(q))
        tid = t.get("id")
        if tid:
            table_ids.add(str(tid))
        pt = t.get("page_title")
        if pt:
            page_titles.add(norm_compat(pt))
        headers = t["header"]
        rows = t["rows"]
        ordered_ids.add(table_ordered_identity(headers, rows))
        pi = table_permutation_invariant_identity(headers, rows)
        if pi is not None:
            perm_ids.add(pi)
        bag_ids.add(table_cell_bag_identity(headers, rows))

    return {
        "source_sha256": raw_sha,
        "row_count": len(questions),
        "table_id_count": len(table_ids),
        "ordered_table_hashes": sorted(ordered_ids),
        "perm_table_hashes": sorted(perm_ids),
        "bag_table_hashes": sorted(bag_ids),
        "page_titles": sorted(page_titles),
        "question_compat_hashes": sorted(canonical_hash("q_c", q) for q in q_compat),
        "question_alnum_hashes": sorted(canonical_hash("q_a", q) for q in q_alnum),
    }


def _index_tatqa(priv: Path) -> dict[str, Any]:
    path = priv / "annual-tables" / "train.json"
    raw = path.read_bytes()
    items = json.loads(raw.decode("utf-8"))
    ordered_ids: set[str] = set()
    perm_ids: set[str] = set()
    bag_ids: set[str] = set()
    q_compat: set[str] = set()
    q_alnum: set[str] = set()

    for item in items:
        grid = item.get("table", {}).get("table") or []
        if len(grid) >= 2:
            headers, rows = grid[0], grid[1:]
            ordered_ids.add(table_ordered_identity(headers, rows))
            pi = table_permutation_invariant_identity(headers, rows)
            if pi is not None:
                perm_ids.add(pi)
            bag_ids.add(table_cell_bag_identity(headers, rows))
        for qobj in item.get("questions", []):
            qt = qobj.get("question", "")
            if qt:
                q_compat.add(norm_compat(qt))
                q_alnum.add(norm_nfkc_alnum(qt))

    return {
        "source_sha256": sha256_bytes(raw),
        "item_count": len(items),
        "ordered_table_hashes": sorted(ordered_ids),
        "perm_table_hashes": sorted(perm_ids),
        "bag_table_hashes": sorted(bag_ids),
        "question_compat_hashes": sorted(canonical_hash("q_c", q) for q in q_compat),
        "question_alnum_hashes": sorted(canonical_hash("q_a", q) for q in q_alnum),
    }


def _index_hybridqa(priv: Path) -> dict[str, Any]:
    tar_path = priv / "hybrid" / "sources.tar.gz"
    train_path = priv / "hybrid" / "train.json"
    ordered_ids: set[str] = set()
    perm_ids: set[str] = set()
    bag_ids: set[str] = set()
    titles: set[str] = set()
    table_count = 0

    with tarfile.open(tar_path, "r:gz") as tf:
        for member in tf.getmembers():
            if not member.isfile() or "/tables_tok/" not in member.name or not member.name.endswith(".json"):
                continue
            f = tf.extractfile(member)
            if f is None:
                continue
            obj = json.loads(f.read().decode("utf-8"))
            table_count += 1
            if obj.get("title"):
                titles.add(norm_compat(obj["title"]))
            headers = [cell[0] if isinstance(cell, list) else str(cell) for cell in obj.get("header", [])]
            rows = [
                [cell[0] if isinstance(cell, list) else str(cell) for cell in row]
                for row in obj.get("data", [])
            ]
            if headers:
                ordered_ids.add(table_ordered_identity(headers, rows))
                pi = table_permutation_invariant_identity(headers, rows)
                if pi is not None:
                    perm_ids.add(pi)
                bag_ids.add(table_cell_bag_identity(headers, rows))

    train_items = json.loads(train_path.read_text(encoding="utf-8"))
    q_compat = {norm_compat(x["question"]) for x in train_items if x.get("question")}
    q_alnum = {norm_nfkc_alnum(x["question"]) for x in train_items if x.get("question")}

    return {
        "table_count": table_count,
        "train_question_count": len(train_items),
        "ordered_table_hashes": sorted(ordered_ids),
        "perm_table_hashes": sorted(perm_ids),
        "bag_table_hashes": sorted(bag_ids),
        "page_titles": sorted(titles),
        "question_compat_hashes": sorted(canonical_hash("q_c", q) for q in q_compat),
        "question_alnum_hashes": sorted(canonical_hash("q_a", q) for q in q_alnum),
    }


def _index_aux_corpora(priv: Path) -> dict[str, Any]:
    # KQA Pro questions, NQ annual exposed titles, TabEL exposed sequence titles, Lahman CSV tables
    kopl_items = json.loads((priv / "kopl" / "train.json").read_text(encoding="utf-8"))
    q_compat = {norm_compat(x["question"]) for x in kopl_items if x.get("question")}
    q_alnum = {norm_nfkc_alnum(x["question"]) for x in kopl_items if x.get("question")}

    nq_annual = json.loads((priv / "annual" / "sequences.json").read_text(encoding="utf-8"))
    tab_seq = json.loads((priv / "tab" / "sequences.json").read_text(encoding="utf-8"))
    titles = {norm_compat(x["title"]) for x in nq_annual if x.get("title")} | {
        norm_compat(x["title"]) for x in tab_seq if x.get("title")
    }

    sports_ordered: set[str] = set()
    sports_perm: set[str] = set()
    sports_bag: set[str] = set()
    for csv_name in ("Batting.csv", "Fielding.csv"):
        p = priv / "sports" / csv_name
        if p.exists():
            with p.open("r", encoding="utf-8") as f:
                rdr = list(csv.reader(f))
            if len(rdr) >= 2:
                headers, rows = rdr[0], rdr[1:]
                sports_ordered.add(table_ordered_identity(headers, rows))
                pi = table_permutation_invariant_identity(headers, rows)
                if pi is not None:
                    sports_perm.add(pi)
                sports_bag.add(table_cell_bag_identity(headers, rows))

    return {
        "kopl_question_count": len(kopl_items),
        "nq_annual_sequence_count": len(nq_annual),
        "tabel_sequence_count": len(tab_seq),
        "exposed_titles": sorted(titles),
        "sports_ordered_table_hashes": sorted(sports_ordered),
        "sports_perm_table_hashes": sorted(sports_perm),
        "sports_bag_table_hashes": sorted(sports_bag),
        "question_compat_hashes": sorted(canonical_hash("q_c", q) for q in q_compat),
        "question_alnum_hashes": sorted(canonical_hash("q_a", q) for q in q_alnum),
    }


def scan_tabel_gz_for_candidates(
    tabel_gz_path: Path,
    candidate_ordered: set[str],
    candidate_perm: set[str],
    candidate_bag: set[str],
    candidate_shapes: set[tuple[int, int]] | None = None,
) -> dict[str, Any]:
    """Stream all tables in TabEL tables.json.gz (via native gzip -dc) and return exact collisions."""
    import subprocess

    if not candidate_ordered and not candidate_perm and not candidate_bag:
        return {"scanned": 0, "ordered_hits": [], "perm_hits": [], "bag_hits": []}

    ordered_hits: set[str] = set()
    perm_hits: set[str] = set()
    bag_hits: set[str] = set()
    scanned = 0
    shape_matched = 0

    proc = subprocess.Popen(
        ["gzip", "-dc", str(tabel_gz_path)],
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    assert proc.stdout is not None
    try:
        for line in proc.stdout:
            line = line.strip()
            if not line:
                continue
            scanned += 1
            try:
                obj = json.loads(line)
            except json.JSONDecodeError:
                continue
            th = obj.get("tableHeaders") or []
            td = obj.get("tableData") or []
            if not th:
                continue
            ncols = len(th[-1])
            nrows = len(td)
            if candidate_shapes is not None and (ncols, nrows) not in candidate_shapes:
                continue
            shape_matched += 1
            headers = [cell.get("text", "") for cell in th[-1]]
            rows = [[cell.get("text", "") for cell in row] for row in td]
            if not headers:
                continue
            oh = table_ordered_identity(headers, rows)
            if oh in candidate_ordered:
                ordered_hits.add(oh)
            ph = table_permutation_invariant_identity(headers, rows)
            if ph is not None and ph in candidate_perm:
                perm_hits.add(ph)
            bh = table_cell_bag_identity(headers, rows)
            if bh in candidate_bag:
                bag_hits.add(bh)
    finally:
        proc.stdout.close()
        proc.wait()

    return {
        "scanned": scanned,
        "shape_matched": shape_matched,
        "ordered_hits": sorted(ordered_hits),
        "perm_hits": sorted(perm_hits),
        "bag_hits": sorted(bag_hits),
    }


def build_exclusion_index(supply_root: Path) -> dict[str, Any]:
    priv = supply_root / "private"
    places = _index_places_gazetteer(priv)
    wordings = _index_places_wordings(priv)
    wikisql = _index_wikisql_train(priv)
    tatqa = _index_tatqa(priv)
    hybridqa = _index_hybridqa(priv)
    aux = _index_aux_corpora(priv)

    all_ordered = sorted(
        set(wikisql["ordered_table_hashes"])
        | set(tatqa["ordered_table_hashes"])
        | set(hybridqa["ordered_table_hashes"])
        | set(aux["sports_ordered_table_hashes"])
    )
    all_perm = sorted(
        set(wikisql["perm_table_hashes"])
        | set(tatqa["perm_table_hashes"])
        | set(hybridqa["perm_table_hashes"])
        | set(aux["sports_perm_table_hashes"])
    )
    all_bag = sorted(
        set(wikisql["bag_table_hashes"])
        | set(tatqa["bag_table_hashes"])
        | set(hybridqa["bag_table_hashes"])
        | set(aux["sports_bag_table_hashes"])
    )
    all_q_compat = sorted(
        set(wikisql["question_compat_hashes"])
        | set(tatqa["question_compat_hashes"])
        | set(hybridqa["question_compat_hashes"])
        | set(aux["question_compat_hashes"])
    )
    all_q_alnum = sorted(
        set(wikisql["question_alnum_hashes"])
        | set(tatqa["question_alnum_hashes"])
        | set(hybridqa["question_alnum_hashes"])
        | set(aux["question_alnum_hashes"])
    )

    index = {
        "schema_version": "ReadoutV2HistoricalExclusionIndex@v1",
        "summary": {
            "places_gazetteer_rows": places["row_count"],
            "places_wordings": wordings["wording_count"],
            "wikisql_rows": wikisql["row_count"],
            "wikisql_tables": len(wikisql["ordered_table_hashes"]),
            "tatqa_items": tatqa["item_count"],
            "hybridqa_tables": hybridqa["table_count"],
            "hybridqa_questions": hybridqa["train_question_count"],
            "kopl_questions": aux["kopl_question_count"],
            "nq_annual_sequences": aux["nq_annual_sequence_count"],
            "tabel_sequences": aux["tabel_sequence_count"],
            "union_ordered_tables": len(all_ordered),
            "union_perm_tables": len(all_perm),
            "union_bag_tables": len(all_bag),
            "union_questions_compat": len(all_q_compat),
            "union_questions_alnum": len(all_q_alnum),
        },
        "places": places,
        "wordings": wordings,
        "union_tables": {
            "ordered": all_ordered,
            "perm_inv": all_perm,
            "cell_bag": all_bag,
        },
        "union_questions": {
            "compat_hashes": all_q_compat,
            "alnum_hashes": all_q_alnum,
        },
        "exposed_titles": sorted(
            set(wikisql["page_titles"])
            | set(hybridqa["page_titles"])
            | set(aux["exposed_titles"])
        ),
    }
    index["index_sha256"] = sha256_bytes(canonical_json_bytes(index))
    return index


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--supply-root", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()

    idx = build_exclusion_index(args.supply_root)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_bytes(canonical_json_bytes(idx))
    print(json.dumps({"index_sha256": idx["index_sha256"], "summary": idx["summary"]}, indent=2))


if __name__ == "__main__":
    main()
