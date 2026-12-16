"""Strictly read-only data loaders for MuSiQue 28 confirmed-Q and TempReason 118 strict disjoint twins.

Enforces strict separation between:
  - Blind scoring inputs (question/steps/candidates ONLY; zero labels, zero answers, zero registers)
  - Offline evaluation specifications (registered positive/rival witnesses used ONLY post-scoring)

Never reads MuSiQue test or any sealed split. Never reads TempReason answer/neg_answers fields.
"""
from __future__ import annotations

import json
import re
from collections import Counter, defaultdict
from dataclasses import dataclass
from hashlib import file_digest, sha256
from itertools import product
from pathlib import Path
from typing import Any

# Conservative content filter matching supply-v1/reading.py
SAFETY_RE = re.compile(
    r"\b(?:weapons?|firearms?|guns?|machinegun|artillery|pistols?|grenades?|rifles?|missiles?|"
    r"bombs?|bombing|ammunition|warheads?|torpedoes?|knives|bullets?|cannons?|tanks?|"
    r"explosives?|munitions?|weaponry|armament|armaments|kill|shootings?|attacker|ammunition|"
    r"nuclear|warplanes?|fighter jets?|armed aircraft|submachine|bioweapons?|malware)\b",
    re.I,
)

TEMPREASON_TRAIN_SHA256 = "0179e86c7bbd5fe2f6ba80ba0323584c06482837d57a6f313c98c7b26b9dee25"
MONTHS = ("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec")
DATE_PATTERN = "(" + "|".join(MONTHS) + r"), ([0-9]{4})"
TEMPREASON_CLAUSE_RE = re.compile(r"(.+?) from " + DATE_PATTERN + " to " + DATE_PATTERN + r"\.")
DIRECTION_RE = re.compile(r"\b(before|after)\b")


def normalize_ws_cf(text: str) -> str:
    return " ".join(text.casefold().split())


def split_sentences_deterministic(text: str) -> list[tuple[int, int]]:
    """Deterministic gold-free character-span sentence splitter."""
    spans: list[tuple[int, int]] = []
    start = 0
    for match in re.finditer(r"(?<=[.!?])\s+", text):
        end = match.start()
        if end > start:
            spans.append((start, end))
        start = match.end()
    if start < len(text):
        spans.append((start, len(text)))
    return spans if spans else [(0, len(text))]


@dataclass(frozen=True)
class MusiqueBlindInput:
    """Gold-free input passed to scorers. Contains zero labels, registers, or answers."""

    case_id: str
    question: str
    steps: tuple[str, ...]
    doc_ids: tuple[str, ...]
    docs: tuple[tuple[str, str, str], ...]  # (doc_id, title, body)


@dataclass(frozen=True)
class MusiqueSentenceBlindInput:
    """Gold-free title-attached sentence-unit input derived strictly from MusiqueBlindInput."""

    case_id: str
    question: str
    steps: tuple[str, ...]
    unit_ids: tuple[tuple[str, int], ...]  # (doc_id, sent_idx)
    units: tuple[tuple[str, int, str, str], ...]  # (doc_id, sent_idx, title, sentence_text)


@dataclass(frozen=True)
class RegistrationRuleSpec:
    """Offline evaluation witness sets for one MuSiQue registration rule."""

    rule_name: str
    pos_doc_groups: tuple[tuple[frozenset[int], ...], ...]
    neg_doc_sets: tuple[frozenset[int], ...]
    pos_span_groups: tuple[tuple[tuple[tuple[str, str, int, int], ...], ...], ...]
    neg_span_sets: tuple[tuple[tuple[str, str, int, int], ...], ...]
    pos_sent_groups: tuple[tuple[frozenset[int], ...], ...]
    neg_sent_sets: tuple[frozenset[int], ...]


@dataclass(frozen=True)
class MusiqueEvalSpec:
    """Offline evaluation ground truth for one MuSiQue confirmed-Q context (never passed to scorers)."""

    case_id: str
    h: int
    n_docs: int
    n_sent_units: int
    doc_ids: tuple[str, ...]
    sent_unit_ids: tuple[tuple[str, int], ...]
    rules: dict[str, RegistrationRuleSpec]


@dataclass(frozen=True)
class MusiqueCase:
    blind: MusiqueBlindInput
    sentence_blind: MusiqueSentenceBlindInput
    eval_spec: MusiqueEvalSpec


def _refs_to_spans(witness: dict[str, Any]) -> tuple[tuple[str, str, int, int], ...]:
    return tuple(sorted({(str(r[0]), str(r[1]), int(r[2]), int(r[3])) for r in witness["refs"]}))


def _spans_to_doc_indices(
    spans: tuple[tuple[str, str, int, int], ...],
    doc_to_idx: dict[str, int],
) -> frozenset[int]:
    return frozenset(doc_to_idx[d] for d, _, _, _ in spans)


def _spans_to_sent_indices(
    spans: tuple[tuple[str, str, int, int], ...],
    sent_spans_by_doc: dict[str, list[tuple[int, int]]],
    unit_to_idx: dict[tuple[str, int], int],
) -> frozenset[int]:
    body_units: set[tuple[str, int]] = set()
    title_docs: set[str] = set()
    for doc, field, lo, hi in spans:
        if field == "title":
            title_docs.add(doc)
        else:
            for sidx, (a, b) in enumerate(sent_spans_by_doc[doc]):
                if max(a, lo) < min(b, hi):
                    body_units.add((doc, sidx))
    extra: set[tuple[str, int]] = set()
    for doc in title_docs:
        if not any(d == doc for d, _ in body_units):
            extra.add((doc, 0))
    return frozenset(unit_to_idx[u] for u in (body_units | extra))


def _dedup_spans(
    span_list: list[tuple[tuple[str, str, int, int], ...]],
) -> tuple[tuple[tuple[str, str, int, int], ...], ...]:
    return tuple(dict.fromkeys(span_list))


def _build_musique_rule(
    rule_name: str,
    pos_spans: list[list[tuple[tuple[str, str, int, int], ...]]],
    neg_spans: list[tuple[tuple[str, str, int, int], ...]],
    doc_to_idx: dict[str, int],
    sent_spans_by_doc: dict[str, list[tuple[int, int]]],
    unit_to_idx: dict[tuple[str, int], int],
) -> RegistrationRuleSpec:
    dedup_neg = _dedup_spans(neg_spans)
    pos_doc_groups = tuple(
        tuple(_spans_to_doc_indices(sp, doc_to_idx) for sp in grp) for grp in pos_spans
    )
    neg_doc_sets = tuple(_spans_to_doc_indices(sp, doc_to_idx) for sp in dedup_neg)
    pos_sent_groups = tuple(
        tuple(_spans_to_sent_indices(sp, sent_spans_by_doc, unit_to_idx) for sp in grp)
        for grp in pos_spans
    )
    neg_sent_sets = tuple(
        _spans_to_sent_indices(sp, sent_spans_by_doc, unit_to_idx) for sp in dedup_neg
    )
    return RegistrationRuleSpec(
        rule_name=rule_name,
        pos_doc_groups=pos_doc_groups,
        neg_doc_sets=neg_doc_sets,
        pos_span_groups=tuple(tuple(grp) for grp in pos_spans),
        neg_span_sets=dedup_neg,
        pos_sent_groups=pos_sent_groups,
        neg_sent_sets=neg_sent_sets,
    )


def load_musique_28(supply_root: Path) -> tuple[list[MusiqueCase], dict[str, Any]]:
    """Load the 28 doubly-confirmed MuSiQue TRAIN Q-contexts strictly read-only.

    Returns (cases, archived_passage_coverage) where archived_passage_coverage is used
    only for independent offline cross-verification of CleanCover counts.
    """
    passage_dir = supply_root / "private" / "passage"
    canonical = json.loads((passage_dir / "canonical.json").read_text(encoding="utf-8"))
    reg_a = json.loads((passage_dir / "register-copper.json").read_text(encoding="utf-8"))
    reg_b = json.loads((passage_dir / "register-jade.json").read_text(encoding="utf-8"))
    archived_cov = json.loads(
        (supply_root / "checks" / "passage-coverage.json").read_text(encoding="utf-8")
    )

    q_keys = sorted(
        k for k in canonical if reg_a[k]["tier"] == "qualified" and reg_b[k]["tier"] == "qualified"
    )
    if len(q_keys) != 28:
        raise ValueError(f"Expected exactly 28 doubly-qualified MuSiQue contexts, found {len(q_keys)}")

    cases: list[MusiqueCase] = []
    for k in q_keys:
        row = canonical[k]
        pool = row["pool"]
        doc_ids = tuple(sorted(pool.keys()))
        doc_to_idx = {d: idx for idx, d in enumerate(doc_ids)}
        docs = tuple((d, str(pool[d]["title"]), str(pool[d]["body"])) for d in doc_ids)
        steps_text = tuple(str(s) for s in row["steps"])
        blind = MusiqueBlindInput(
            case_id=k,
            question=str(row["question"]),
            steps=steps_text,
            doc_ids=doc_ids,
            docs=docs,
        )

        # Deterministic gold-free title-attached sentence decomposition
        sent_spans_by_doc: dict[str, list[tuple[int, int]]] = {}
        unit_ids_list: list[tuple[str, int]] = []
        units_list: list[tuple[str, int, str, str]] = []
        for d, title, body in docs:
            spans = split_sentences_deterministic(body)
            sent_spans_by_doc[d] = spans
            for sidx, (lo, hi) in enumerate(spans):
                unit_ids_list.append((d, sidx))
                units_list.append((d, sidx, title, body[lo:hi]))
        unit_ids = tuple(unit_ids_list)
        unit_to_idx = {u: idx for idx, u in enumerate(unit_ids)}
        sent_blind = MusiqueSentenceBlindInput(
            case_id=k,
            question=str(row["question"]),
            steps=steps_text,
            unit_ids=unit_ids,
            units=tuple(units_list),
        )

        # Build all 5 offline registration rules matching protocol/granularity.md
        steps_a = reg_a[k]["steps"]
        steps_b = reg_b[k]["steps"]
        assert len(steps_a) == len(steps_b) == len(steps_text)

        pos_a = [[_refs_to_spans(w) for w in st["accepted"]] for st in steps_a]
        pos_b = [[_refs_to_spans(w) for w in st["accepted"]] for st in steps_b]
        neg_a = [_refs_to_spans(w) for st in steps_a for w in st["incompatible"]]
        neg_b = [_refs_to_spans(w) for st in steps_b for w in st["incompatible"]]

        same_pos: list[list[tuple[tuple[str, str, int, int], ...]]] = []
        strict_neg: list[tuple[tuple[str, str, int, int], ...]] = []
        for sa, sb in zip(steps_a, steps_b):
            step_same = []
            for wa, wb in product(sa["accepted"], sb["accepted"]):
                if wa["pins"]["value"] == wb["pins"]["value"]:
                    step_same.append(tuple(sorted(set(_refs_to_spans(wa)) | set(_refs_to_spans(wb)))))
            same_pos.append(step_same)
            for wa, wb in product(sa["incompatible"], sb["incompatible"]):
                if wa["pins"]["value"] == wb["pins"]["value"]:
                    strict_neg.append(_refs_to_spans(wa))
                    strict_neg.append(_refs_to_spans(wb))

        rules = {
            "A": _build_musique_rule("A", pos_a, neg_a, doc_to_idx, sent_spans_by_doc, unit_to_idx),
            "B": _build_musique_rule("B", pos_b, neg_b, doc_to_idx, sent_spans_by_doc, unit_to_idx),
            "dual": _build_musique_rule(
                "dual", pos_a + pos_b, neg_a + neg_b, doc_to_idx, sent_spans_by_doc, unit_to_idx
            ),
            "same": _build_musique_rule(
                "same", same_pos, neg_a + neg_b, doc_to_idx, sent_spans_by_doc, unit_to_idx
            ),
            "strict": _build_musique_rule(
                "strict", same_pos, strict_neg, doc_to_idx, sent_spans_by_doc, unit_to_idx
            ),
        }

        eval_spec = MusiqueEvalSpec(
            case_id=k,
            h=len(steps_text),
            n_docs=len(docs),
            n_sent_units=len(unit_ids),
            doc_ids=doc_ids,
            sent_unit_ids=unit_ids,
            rules=rules,
        )
        cases.append(MusiqueCase(blind=blind, sentence_blind=sent_blind, eval_spec=eval_spec))

    return cases, archived_cov


@dataclass(frozen=True)
class TempReasonBlindInput:
    """Gold-free input for one TempReason directional query (zero answers/labels)."""

    query_id: str
    context_idx: int
    direction: str  # "before" or "after"
    question: str
    facts: tuple[str, ...]  # canonical sorted unordered bank (zero input-order leakage)


@dataclass(frozen=True)
class TempReasonEvalSpec:
    """Offline evaluation structure for one TempReason directional query (derived strictly from dates)."""

    query_id: str
    context_idx: int
    direction: str
    h: int  # 2 (pivot + immediate directional neighbor)
    n_facts: int
    pivot_idx: int
    target_idx: int
    opposite_idx: int
    other_indices: tuple[int, ...]


@dataclass(frozen=True)
class TempReasonQuery:
    blind: TempReasonBlindInput
    eval_spec: TempReasonEvalSpec


def _check_strict_chronology(
    suffix: str,
    bank: tuple[str, ...],
    has_repeats: bool,
) -> tuple[str, tuple[str, str, str] | None]:
    """Independent verification of TempReason strict non-overlapping chronological order."""
    if has_repeats:
        return "repeated_line", None
    if len(bank) < 3:
        return "short", None
    anchor = suffix[:-1].strip() if suffix.endswith("?") else ""
    if not anchor:
        return "punctuation", None
    stems: dict[str, str] = {}
    intervals: dict[str, tuple[int, int]] = {}
    for fact in bank:
        match = TEMPREASON_CLAUSE_RE.fullmatch(fact)
        if not match:
            return "date", None
        stem, m0, y0, m1, y1 = match.groups()
        lo = int(y0) * 12 + MONTHS.index(m0)
        hi = int(y1) * 12 + MONTHS.index(m1)
        if lo > hi:
            return "reversed", None
        stems[fact] = stem
        intervals[fact] = (lo, hi)

    hits = [f for f in bank if stems[f].endswith(" " + anchor)]
    if len(hits) != 1:
        return "anchor", None
    pivot = hits[0]
    prefix = stems[pivot][: -len(anchor)]
    if not prefix.strip() or not all(stems[f].startswith(prefix) for f in bank):
        return "prefix", None
    if len(set(stems.values())) != len(bank):
        return "objects", None

    seq = sorted(bank, key=lambda f: intervals[f])
    gaps = [intervals[b][0] - intervals[a][1] for a, b in zip(seq, seq[1:])]
    if min(gaps) <= 0:
        return "overlap", None
    idx = seq.index(pivot)
    if not (0 < idx < len(seq) - 1):
        return "endpoint", None
    return "pass", (pivot, seq[idx - 1], seq[idx + 1])


def load_tempreason_118(supply_root: Path) -> tuple[list[TempReasonQuery], dict[str, Any]]:
    """Load the 118 strict disjoint TempReason directional twin contexts (236 queries).

    Reads ONLY ("context", "question", "fact_context") from private/temporal/train.json
    and verifies the exact SHA-256 pin. Never reads answer or neg_answers fields.
    """
    train_path = supply_root / "private" / "temporal" / "train.json"
    if not train_path.is_file() or train_path.is_symlink():
        raise FileNotFoundError(f"Expected regular TempReason train.json at {train_path}")
    with train_path.open("rb") as fh:
        digest = file_digest(fh, "sha256").hexdigest()
        if digest != TEMPREASON_TRAIN_SHA256:
            raise ValueError(f"TempReason SHA-256 mismatch: {digest} != {TEMPREASON_TRAIN_SHA256}")

    layers: dict[tuple[tuple[str, str], tuple[str, ...], str], set[str]] = defaultdict(set)
    repeated: set[tuple[tuple[str, str], tuple[str, ...], str]] = set()
    first_question: dict[tuple[tuple[str, str], tuple[str, ...], str], dict[str, str]] = defaultdict(dict)
    total_rows = 0
    withheld = 0

    with train_path.open("r", encoding="utf-8") as fh:
        for line in fh:
            total_rows += 1
            raw = json.loads(line)
            # Strictly project ONLY question, context, fact_context — never answers!
            q_norm = normalize_ws_cf(raw["question"])
            c_norm = normalize_ws_cf(raw["context"])
            article_sha = sha256(c_norm.encode("utf-8")).hexdigest() if c_norm else ""
            facts = tuple(filter(None, map(normalize_ws_cf, raw["fact_context"].splitlines())))
            bank = tuple(sorted(set(facts)))
            if any(SAFETY_RE.search(v) for v in (q_norm, c_norm, *facts)):
                withheld += 1
                continue
            matches = list(DIRECTION_RE.finditer(q_norm))
            if len(matches) != 1:
                continue
            match = matches[0]
            side = match.group(0)
            key = (q_norm[: match.start()], q_norm[match.end() :])
            if not bank or not article_sha:
                continue
            group = (key, bank, article_sha)
            layers[group].add(side)
            if len(facts) != len(bank):
                repeated.add(group)
            first_question[group].setdefault(side, q_norm)

    if total_rows != 13014:
        raise ValueError(f"Expected 13014 TempReason train rows, found {total_rows}")

    accepted_resources: dict[tuple[tuple[str, str], tuple[str, ...], str], set[Any]] = {}
    accepted_triples: dict[tuple[tuple[str, str], tuple[str, ...], str], tuple[str, str, str]] = {}
    losses: Counter[str] = Counter()
    paired_groups = 0

    for group, sides in layers.items():
        if len(sides) < 2:
            continue
        paired_groups += 1
        (_, tail), bank, article_sha = group
        status, triple = _check_strict_chronology(tail, bank, group in repeated)
        if triple is None:
            losses[status] += 1
            continue
        accepted_resources[group] = {("fact", f) for f in bank} | {
            ("context", article_sha),
            ("bank", bank),
        }
        accepted_triples[group] = triple

    # Exact deterministic disjoint packing matching supply-v1/temporal.py
    usage = Counter(res for rset in accepted_resources.values() for res in rset)
    used: set[Any] = set()
    disjoint_groups: list[tuple[tuple[str, str], tuple[str, ...], str]] = []
    for grp in sorted(
        accepted_resources,
        key=lambda g: (sum(usage[v] - 1 for v in accepted_resources[g]), g),
    ):
        if used.isdisjoint(accepted_resources[grp]):
            disjoint_groups.append(grp)
            used.update(accepted_resources[grp])

    if len(accepted_resources) != 127 or len(disjoint_groups) != 118:
        raise ValueError(
            f"Expected 127 strict / 118 disjoint TempReason pairs, got "
            f"{len(accepted_resources)} / {len(disjoint_groups)}"
        )

    queries: list[TempReasonQuery] = []
    bank_size_hist: Counter[int] = Counter()
    for ctx_idx, grp in enumerate(disjoint_groups):
        bank = grp[1]
        bank_size_hist[len(bank)] += 1
        pivot, pre, post = accepted_triples[grp]
        pivot_idx = bank.index(pivot)
        pre_idx = bank.index(pre)
        post_idx = bank.index(post)
        for direction, tgt_idx, opp_idx in (
            ("before", pre_idx, post_idx),
            ("after", post_idx, pre_idx),
        ):
            qid = f"TR{ctx_idx:03d}.{direction}"
            others = tuple(
                i for i in range(len(bank)) if i not in (pivot_idx, tgt_idx, opp_idx)
            )
            blind = TempReasonBlindInput(
                query_id=qid,
                context_idx=ctx_idx,
                direction=direction,
                question=first_question[grp][direction],
                facts=bank,
            )
            eval_spec = TempReasonEvalSpec(
                query_id=qid,
                context_idx=ctx_idx,
                direction=direction,
                h=2,
                n_facts=len(bank),
                pivot_idx=pivot_idx,
                target_idx=tgt_idx,
                opposite_idx=opp_idx,
                other_indices=others,
            )
            queries.append(TempReasonQuery(blind=blind, eval_spec=eval_spec))

    meta = {
        "train_sha256": TEMPREASON_TRAIN_SHA256,
        "total_rows": total_rows,
        "withheld_rows": withheld,
        "both_direction_joint_pairs": paired_groups,
        "strict_pairs": len(accepted_resources),
        "disjoint_contexts": len(disjoint_groups),
        "directional_queries": len(queries),
        "losses": dict(sorted(losses.items())),
        "bank_size_histogram_contexts": {str(k): v for k, v in sorted(bank_size_hist.items())},
        "bank_size_histogram_queries": {str(k): 2 * v for k, v in sorted(bank_size_hist.items())},
    }
    return queries, meta
