#!/usr/bin/env python3
"""Deterministic verbatim eligibility-clause parser for ClinicalTrials.gov XML-derived text.

Zero external dependencies, zero labels, zero hallucinated spans:
  - Extracts structured header metadata (Sex, Minimum Age, Maximum Age) into section `META`
    clauses (only when informative, i.e., Sex != All and Age != N/A).
  - Extracts concise trial header (Title + Conditions) from `content_text` for coreference.
  - Parses `elig_text` into atomic `INC` (inclusion) and `EXC` (exclusion) clauses by tracking
    section headers, merging wrapped multi-line bullets, falling back to sentence splitting for
    unbulleted prose trials, and recording exact (char_start, char_end) offsets into `elig_text`.
  - Also provides a deterministic gold-free patient-note age/sex regex extractor for baseline
    demographic metadata filtering (ablation against LLM verification).
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

_INC_HEADER_RE = re.compile(
    r"^\s*(?:main\s+|key\s+|major\s+|general\s+|patient\s+)?inclusion\s+criteria\b[:\s-]*$",
    re.IGNORECASE,
)
_EXC_HEADER_RE = re.compile(
    r"^\s*(?:main\s+|key\s+|major\s+|general\s+|patient\s+)?exclusion\s+criteria\b[:\s-]*$",
    re.IGNORECASE,
)
_BOTH_IE_RE = re.compile(r"inclusion\s*(?:/|and|&)\s*exclusion", re.IGNORECASE)
_FOOTNOTE_RE = re.compile(r"^\s*(?:note\s*:|notes\s*:|\*+|†|‡|§)\s+", re.IGNORECASE)
_BOILERPLATE_RE = re.compile(
    r"(?:other\s+protocol[- ](?:defined|related|specified)\s+inclusion|inclusion\s*/\s*exclusion\s+criteria\s+(?:may\s+)?appl(?:y|ied)|not\s+meeting\s+inclusion\s+criteria)",
    re.IGNORECASE,
)
_BARE_SUBHEADER_RE = re.compile(
    r"^(?:[A-Za-z][A-Za-z/-]*\s+){0,3}(?:criteria|characteristics|therapy|parameters|requirements|history|status|factors|assessments|conditions|measures|evaluations|definitions|exclusions|inclusions)[:\s：-]*$",
    re.IGNORECASE,
)
_SUBHEADER_RE = re.compile(r"^\s*--[^-]+--\s*$")
_ELIG_LABEL_RE = re.compile(r"^\s*(?:eligibility\s+criteria|protocol\s+entry\s+criteria)\s*:\s*$", re.IGNORECASE)
_META_LINE_RE = re.compile(
    r"Sex:\s*(?P<sex>[^|]+?)\s*\|\s*Minimum Age:\s*(?P<min_age>[^|]+?)\s*\|\s*Maximum Age:\s*(?P<max_age>[^|\n]+)",
    re.IGNORECASE,
)
_BULLET_RE = re.compile(r"^(\s*)(?:[-*•◦▪]+|(?:\(?\d{1,3}[.)])|(?:[a-zA-Z][.)]))\s+")
_SENT_SPLIT_RE = re.compile(r"(?<=[.!?])\s+(?=[A-Z0-9])")


@dataclass(frozen=True)
class ParsedClause:
    clause_id: int
    section: str  # "META" | "INC" | "EXC"
    text: str
    char_start: int | None  # exact start offset inside elig_text (None for synthetic META)
    char_end: int | None  # exact end offset inside elig_text

    def to_dict(self) -> dict[str, Any]:
        return {
            "clause_id": self.clause_id,
            "section": self.section,
            "text": self.text,
            "char_start": self.char_start,
            "char_end": self.char_end,
        }


def extract_trial_brief_header(content_text: str, max_chars: int = 360) -> str:
    """Extract Title + Conditions (and Interventions if short) from content_text for coreference."""
    keep: list[str] = []
    for raw in (content_text or "").splitlines():
        ln = raw.strip()
        if ln.startswith(("Title:", "Conditions:")):
            keep.append(ln)
    if not keep:
        first = " ".join((content_text or "").split())
        return first[:max_chars]
    out = "\n".join(keep)
    return out[:max_chars]


def _normalize_ws(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def _is_leadin_stem(text: str) -> bool:
    """Detect bare lead-in stems like 'Patients must meet the following criteria:'."""
    s = text.strip()
    if not (s.endswith(":") or s.endswith("：")):
        return False
    low = s.lower()
    if len(s) <= 120 and any(
        kw in low
        for kw in (
            "following",
            "eligible",
            "excluded",
            "exclusion",
            "inclusion",
            "criteria",
            "if they",
            "must meet",
            "must have",
            "defined as",
            "characterized by",
        )
    ):
        return True
    return len(s.split()) <= 5


def parse_age_years(raw: str) -> float | None:
    s = (raw or "").strip().lower()
    if not s or s in ("n/a", "none", "unknown"):
        return None
    m = re.match(r"^(\d+(?:\.\d+)?)\s*(year|yr|month|mo|week|wk|day)", s)
    if not m:
        return None
    val = float(m.group(1))
    unit = m.group(2)
    if unit.startswith("y"):
        return val
    if unit.startswith("m"):
        return val / 12.0
    if unit.startswith("w"):
        return val / 52.1775
    if unit.startswith("d"):
        return val / 365.25
    return None


def parse_trial_meta(elig_text: str) -> dict[str, Any]:
    m = _META_LINE_RE.search(elig_text or "")
    if not m:
        return {"sex": "All", "min_age_raw": "N/A", "max_age_raw": "N/A", "min_age_yr": None, "max_age_yr": None}
    sex = m.group("sex").strip()
    min_raw = m.group("min_age").strip()
    max_raw = m.group("max_age").strip()
    return {
        "sex": sex,
        "min_age_raw": min_raw,
        "max_age_raw": max_raw,
        "min_age_yr": parse_age_years(min_raw),
        "max_age_yr": parse_age_years(max_raw),
    }


def extract_patient_demographics(query_text: str) -> dict[str, Any]:
    """Deterministic regex extraction of patient age (years) and sex from vignette opening."""
    head = (query_text or "")[:260]
    age_yr: float | None = None
    m_age = re.search(
        r"\b(\d{1,3})\s*[- ]?\s*(year|yr|y/?o|month|mo|week|wk|day)s?(?:[- ]?old)?\b",
        head,
        re.IGNORECASE,
    )
    if m_age:
        val = float(m_age.group(1))
        unit = m_age.group(2).lower()
        if unit.startswith("y"):
            age_yr = val
        elif unit.startswith("m"):
            age_yr = val / 12.0
        elif unit.startswith("w"):
            age_yr = val / 52.1775
        elif unit.startswith("d"):
            age_yr = val / 365.25
    else:
        m_sh = re.search(r"\b(\d{1,3})\s*([MF])\b", head)
        if m_sh:
            age_yr = float(m_sh.group(1))

    sex: str | None = None
    m_sex = re.search(
        r"\b(female|woman|girl|lady|pregnant|male|man|boy|gentleman)\b",
        head,
        re.IGNORECASE,
    )
    if m_sex:
        tok = m_sex.group(1).lower()
        sex = "Female" if tok in ("female", "woman", "girl", "lady", "pregnant") else "Male"
    else:
        m_sh = re.search(r"\b\d{1,3}\s*([MF])\b", head)
        if m_sh:
            sex = "Male" if m_sh.group(1) == "M" else "Female"
    return {"age_yr": age_yr, "sex": sex}


def check_demographic_violation(patient_demo: dict[str, Any], trial_meta: dict[str, Any]) -> dict[str, Any]:
    """Check strict deterministic sex/age violation (returns violated bool + reason list)."""
    reasons: list[str] = []
    t_sex = (trial_meta.get("sex") or "All").strip().lower()
    p_sex = (patient_demo.get("sex") or "").strip().lower()
    if p_sex and t_sex in ("male", "female") and p_sex != t_sex:
        reasons.append(f"sex_mismatch:{p_sex}!={t_sex}")
    p_age = patient_demo.get("age_yr")
    min_a = trial_meta.get("min_age_yr")
    max_a = trial_meta.get("max_age_yr")
    if p_age is not None:
        if min_a is not None and p_age + 1e-6 < min_a:
            reasons.append(f"age_below_min:{p_age:.2f}<{min_a:.2f}")
        if max_a is not None and p_age - 1e-6 > max_a:
            reasons.append(f"age_above_max:{p_age:.2f}>{max_a:.2f}")
    return {"violated": bool(reasons), "reasons": reasons}


def _detect_qualified_section_header(stripped: str) -> str | None:
    """Detect qualified Inclusion/Exclusion header lines (e.g. '[Inclusion Criteria for Randomization]',
    '- INCLUSION CRITERIA: PATIENT', 'RCT Inclusion Criteria:', 'Exclusion criteria at screening:')."""
    if len(stripped) > 95 or _BOTH_IE_RE.search(stripped):
        return None
    cleaned = _BULLET_RE.sub("", stripped).strip()
    cleaned = cleaned.strip("[]()*_~ \t")
    if len(cleaned) > 85 or not cleaned:
        return None
    low = cleaned.lower()
    has_inc = "inclusion criteria" in low
    has_exc = "exclusion criteria" in low
    if has_inc == has_exc:
        return None
    if ":" in cleaned or "：" in cleaned:
        sep = ":" if ":" in cleaned else "："
        after = cleaned.split(sep, 1)[1].strip()
        if len(after) > 40 or after.endswith("."):
            return None
        return "INC" if has_inc else "EXC"
    if len(cleaned.split()) <= 9 and not cleaned.endswith("."):
        return "INC" if has_inc else "EXC"
    return None


def extract_trial_conditions(content_text: str) -> str:
    """Extract the Conditions line (or fallback Title) for an explicit TOPIC clause."""
    for raw in (content_text or "").splitlines():
        ln = raw.strip()
        if ln.startswith("Conditions:"):
            val = ln.split(":", 1)[1].strip()
            if val:
                return val
    for raw in (content_text or "").splitlines():
        ln = raw.strip()
        if ln.startswith("Title:"):
            return ln.split(":", 1)[1].strip()[:200]
    return ""


def parse_eligibility_clauses(
    elig_text: str,
    *,
    max_clauses: int = 80,
    v2_clean: bool = False,
    topic_conditions: str | None = None,
) -> list[ParsedClause]:
    """Parse `elig_text` into atomic verbatim clauses with META/TOPIC/INC/EXC sections."""
    clauses: list[ParsedClause] = []
    cid = 0

    if topic_conditions:
        cond_clean = _normalize_ws(topic_conditions)[:220]
        if cond_clean:
            clauses.append(
                ParsedClause(
                    cid,
                    "TOPIC",
                    f"The patient's primary disease or presenting medical condition matches the trial's target condition(s): {cond_clean}.",
                    None,
                    None,
                )
            )
            cid += 1

    meta = parse_trial_meta(elig_text)
    sex_low = meta["sex"].lower()
    if sex_low in ("male", "female"):
        clauses.append(ParsedClause(cid, "META", f"The patient's sex is {meta['sex']}.", None, None))
        cid += 1
    if meta["min_age_yr"] is not None:
        clauses.append(ParsedClause(cid, "META", f"The patient is at least {meta['min_age_raw']} old.", None, None))
        cid += 1
    if meta["max_age_yr"] is not None:
        clauses.append(ParsedClause(cid, "META", f"The patient is at most {meta['max_age_raw']} old.", None, None))
        cid += 1

    # Walk lines preserving exact character offsets into elig_text
    section = "INC"  # default when no explicit Exclusion header is present (e.g., PDQ/NCI format)
    # Accumulate raw blocks: list of (section, start_off, end_off, text_pieces, is_bullet)
    blocks: list[tuple[str, int, int, str, bool]] = []
    cur_sec: str | None = None
    cur_start = 0
    cur_end = 0
    cur_parts: list[str] = []
    cur_is_bullet = False

    def _flush() -> None:
        nonlocal cur_sec, cur_parts, cur_is_bullet
        if cur_sec is not None and cur_parts:
            joined = _normalize_ws(" ".join(cur_parts))
            if joined:
                blocks.append((cur_sec, cur_start, cur_end, joined, cur_is_bullet))
        cur_sec = None
        cur_parts = []
        cur_is_bullet = False

    pos = 0
    for raw_line in elig_text.splitlines(keepends=True):
        line_start = pos
        pos += len(raw_line)
        stripped = raw_line.strip()
        if not stripped:
            _flush()
            continue
        lead_ws = len(raw_line) - len(raw_line.lstrip())
        content_start = line_start + lead_ws
        content_end = content_start + len(stripped)

        if _META_LINE_RE.search(stripped) and line_start < 10:
            _flush()
            continue
        if _ELIG_LABEL_RE.match(stripped) or _SUBHEADER_RE.match(stripped):
            _flush()
            continue
        if _INC_HEADER_RE.match(stripped):
            _flush()
            section = "INC"
            continue
        if _EXC_HEADER_RE.match(stripped):
            _flush()
            section = "EXC"
            continue
        if v2_clean:
            qsec = _detect_qualified_section_header(stripped)
            if qsec is not None:
                _flush()
                section = qsec
                continue

        # Handle inline "Inclusion Criteria: ..." or "Exclusion Criteria: ..."
        m_inc_in = re.match(r"^(?:inclusion\s+criteria)\s*:\s*(.+)$", stripped, re.IGNORECASE)
        if m_inc_in:
            _flush()
            section = "INC"
            body = m_inc_in.group(1).strip()
            off = content_start + m_inc_in.start(1)
            if body:
                cur_sec, cur_start, cur_end, cur_parts, cur_is_bullet = section, off, content_end, [body], False
            continue
        m_exc_in = re.match(r"^(?:exclusion\s+criteria)\s*:\s*(.+)$", stripped, re.IGNORECASE)
        if m_exc_in:
            _flush()
            section = "EXC"
            body = m_exc_in.group(1).strip()
            off = content_start + m_exc_in.start(1)
            if body:
                cur_sec, cur_start, cur_end, cur_parts, cur_is_bullet = section, off, content_end, [body], False
            continue

        m_bul = _BULLET_RE.match(stripped)
        if m_bul:
            _flush()
            body = stripped[m_bul.end() :].strip()
            off = content_start + m_bul.end()
            if body:
                cur_sec, cur_start, cur_end, cur_parts, cur_is_bullet = section, off, content_end, [body], True
        else:
            # Continuation line of previous bullet or paragraph
            if cur_sec is not None:
                cur_parts.append(stripped)
                cur_end = content_end
            else:
                cur_sec, cur_start, cur_end, cur_parts, cur_is_bullet = section, content_start, content_end, [stripped], False
    _flush()

    for b_sec, b_start, b_end, b_text, is_bullet in blocks:
        if len(b_text) < 4 or _is_leadin_stem(b_text):
            continue
        if v2_clean and (_FOOTNOTE_RE.match(b_text) or _BOILERPLATE_RE.search(b_text) or _BARE_SUBHEADER_RE.match(b_text)):
            continue
        if is_bullet or len(b_text) <= 260:
            clauses.append(ParsedClause(cid, b_sec, b_text, b_start, b_end))
            cid += 1
        else:
            # Prose-only trial fallback: split long paragraph into sentences with exact spans
            raw_slice = elig_text[b_start:b_end]
            norm_sents = [s.strip() for s in _SENT_SPLIT_RE.split(b_text) if s.strip()]
            search_from = 0
            for sent in norm_sents:
                if len(sent) < 4 or _is_leadin_stem(sent):
                    continue
                # Find verbatim anchor prefix in raw_slice for offset tracking
                anchor = sent[: min(24, len(sent))].split()[0]
                rel = raw_slice.find(anchor, search_from)
                if rel >= 0:
                    s_start = b_start + rel
                    s_end = min(b_end, s_start + len(sent) + 16)
                    search_from = rel + len(anchor)
                else:
                    s_start, s_end = b_start, b_end
                clauses.append(ParsedClause(cid, b_sec, sent, s_start, s_end))
                cid += 1

    # Fallback if somehow zero INC/EXC clauses were emitted from non-empty elig_text
    if not any(c.section in ("INC", "EXC") for c in clauses):
        fallback = _normalize_ws(elig_text)
        if fallback:
            clauses.append(ParsedClause(cid, "INC", fallback[:500], 0, min(len(elig_text), 500)))

    # Truncate symmetrically only if an extreme outlier exceeds max_clauses (keep all TOPIC/META first)
    if len(clauses) > max_clauses:
        meta_c = [c for c in clauses if c.section in ("TOPIC", "META")]
        rest = [c for c in clauses if c.section not in ("TOPIC", "META")][: max_clauses - len(meta_c)]
        clauses = [
            ParsedClause(i, c.section, c.text, c.char_start, c.char_end)
            for i, c in enumerate(meta_c + rest)
        ]
    return clauses
