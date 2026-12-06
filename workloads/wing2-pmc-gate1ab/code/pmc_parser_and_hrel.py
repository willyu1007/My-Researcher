#!/usr/bin/env python3
"""JATS XML structural parser, full-stream zero-leakage masker, first post-mask-recoverable
Results anchor selector, non-circular a-priori h_Rel(q, d) predictor, and symmetric 5-rule
in-gate compatibility evaluator for Phase 28A (Q1 Wing 2).

Key contracts enforced (aligned with pilot_protocol.md v4.1 & gpt-6.2-astra xhigh):
  1. Preserves structured JATS XML zones for <table-wrap> (caption_title, header_cells,
     body_rows with inherited column headers, and separated table_foot) and sentence splits
     for <p> paragraphs, so a-priori h_Rel distinguishes primary subject/same-row bindings
     from incidental footnote or cross-row bag-of-words coincidences.
  2. Strips ALL internal/external pointer bypasses (<xref>, <label>, LaTeX macros, numbered
     Table/Fig/Figure/eTable/eFig/Section/Appendix/Eq/Theorem/Lemma pointers including S1/2A)
     while preserving clinical numbers (doses, timepoints, sample sizes, p-values, arm IDs).
  3. assert_zero_stream_leaks() verifies EVERY serialized stream (documents, metadata, query
     prompts q_0, index metadata, and cache strings), fixing the micro-pilot's narrow regex.
  4. Anchor selection walks Results paragraphs in XML document order, logs every skipped
     candidate and reason, and picks the FIRST paragraph whose FULL resolved target set P_q*
     is text/table-decidable and recoverable from masked text (never stopping prematurely on
     an unreadable figure when a later Results paragraph has a recoverable table reference).
  5. Non-circular a-priori h_Rel(q, d) uses strictly isolated query-only and candidate-only
     parsers, scores EVERY d in D_q before joining to independently frozen P_q*, and passes
     the PMC-04 (PMC12228595 T025 vs T027) regression test.
"""
from __future__ import annotations

import hashlib
import json
import pathlib
import re
import unicodedata
import xml.etree.ElementTree as ET
from collections import Counter
from dataclasses import dataclass

# ---------------------------------------------------------------------------
# 1. Full-stream zero-leakage masking (preserves clinical doses/timepoints/arms)
# ---------------------------------------------------------------------------
# 1. Full-Stream Zero-Leakage Masker & Detector (extended for all PMC pointer forms)
# ---------------------------------------------------------------------------
ROMAN_TOKEN = r"(?:M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{1,3})|V|X|L)"
NUMBER_TOKEN = (
    r"(?:"
    r"\(\s*[A-Za-z]?\d+(?:\.\d+)*[a-zA-Z]?\s*\)"
    r"|\(\s*(?:[IVX]{2,4}|[IVX])[a-zA-Z]?\s*\)"
    r"|[A-Z]\.\d+(?:\.\d+)*[a-zA-Z]?"
    r"|[SsEe]?\d+(?:\.\d+)*[a-zA-Z]?"
    r"|(?:[IVX]{2,4}|[IVX])(?=\b)"
    r"|[A-Z](?=\b)"
    r")"
)

POINTER_HEAD = (
    r"(?:(?:Supplementary|Supplemental|Online|Appendix|Additional|Web|Extended\s+Data|Supporting|Data)\s+)?"
    r"(?:Tables?|Tbl\.?|Tab\.?|eTables?|Figures?|Figs?\.?|eFigs?\.?|eFigures?|Sections?|Secs?\.?|"
    r"Appendix|Appendices|App\.?|Theorems?|Thms?\.?|Lemmas?|Lems?\.?|Propositions?|Props?\.?|"
    r"Corollaries|Corollary|Cors?\.?|Definitions?|Defs?\.?|Remarks?|Equations?|Eqs?\.?|"
    r"Algorithms?|Algs?\.?|Files?|Box|Boxes|Charts?|Panels?|Materials?|Information|Data|"
    r"Texts?|Resources?|Supplements?|Items?|Documents?|Exhibits?|Plates?|Schemes?|Listings?)"
)

# Dotted abbreviations allow optional space after dot (e.g. Fig.2, Tbl.1, Sec.3, Eq.2);
# non-dotted heads require whitespace (e.g. Table II, Supplemental Material 2).
POINTER_HEAD_DOTTED = (
    r"(?:(?:Supplementary|Supplemental|Online|Appendix|Additional|Web|Extended\s+Data|Supporting)\s+)?"
    r"(?:Tbl|Tab|Figs?|eFigs?|Secs?|App|Thms?|Lems?|Props?|Cors?|Defs?|Eqs?|Algs?)\."
)

POINTER_RE = re.compile(
    rf"\b(?:({POINTER_HEAD_DOTTED})[\s~\xa0]*(?:(?:no\.?|#)\s*)?{NUMBER_TOKEN}"
    rf"|({POINTER_HEAD})[\s~\xa0]+(?:(?:no\.?|#)\s*)?{NUMBER_TOKEN}"
    rf"|({POINTER_HEAD})(?=\d)\d+(?:\.\d+)*[a-zA-Z]?)"
    rf"(?:[\s~\xa0]*(?:and|to|through|–|-|,|&)[\s~\xa0]*{NUMBER_TOKEN})*",
    re.I,
)

# Catch prefix-coded pointers like "S1 Table", "S2 Fig.", "S1A Figure", "e1 Table", "S3 Text", "S4 File"
PREFIX_CODE_POINTER_RE = re.compile(
    r"\b(?:[SsEe]\d+[a-zA-Z]?)\s+"
    r"(?:Tables?|Tbl\.?|Tab\.?|Figures?|Figs?\.?|Texts?|Files?|Materials?|Data|Appendix|Appendices|"
    r"Sections?|Secs?\.?|Panels?|Boxes?|Charts?|Supplements?|Items?|Checklists?)\b",
    re.I,
)

STANDALONE_SUPP_CODE_RE = re.compile(
    r"\b(?:eTable|eFig(?:ure)?|Table|Fig(?:ure)?|Tab\.?|Tbl\.?|Fig\.?)\s*[SsEe]\d+[a-zA-Z]?\b",
    re.I,
)

LATEX_MASK_PATTERNS = [
    (re.compile(r"\\hyperref(?:\[[^\]]*\])?\{([^}]*)\}"), r"\1"),
    (re.compile(r"\\(?:ref|eqref|cref|Cref|autoref|nameref)\*?\{[^}]*\}"), "[REF]"),
    (re.compile(r"\\label\{[^}]*\}"), " "),
    (re.compile(r"\\cite[a-zA-Z]*\*?(?:\[[^\]]*\]){0,2}\{[^}]*\}"), "[CITE]"),
    (re.compile(r"\\(?:ref|eqref|cref|Cref|autoref|nameref|hyperref|label)\*?(?:\[[^\]]*\])?\{?[^{}\s]*\}?"), "[REF]"),
    (re.compile(r"\\cite[a-zA-Z]*\*?(?:\[[^\]]*\]){0,2}\{?[^{}\s]*\}?"), "[CITE]"),
    (re.compile(r"\\texorpdfstring\b"), " "),
]

STRICT_LEAK_RE = re.compile(
    r"\\(?:ref|eqref|cref|Cref|autoref|nameref|hyperref|label|cite[a-zA-Z]*|texorpdfstring)\b"
    r"|<xref\b|<label\b"
    r"|\b(?:[SsEe]\d+[a-zA-Z]?)\s+(?:Tables?|Tbl\.?|Tab\.?|Figures?|Figs?\.?|Texts?|Files?|Materials?|Data|Appendix|Sections?|Panels?|Supplements?)\b"
    r"|\b(?:Tbl|Tab|Figs?|eFigs?|Secs?|App|Eqs?)\.[\s~\xa0]*(?:(?:no\.?|#)\s*)?(?:\(\s*[A-Za-z]?\d+(?:\.\d+)*[a-zA-Z]?\s*\)|\(\s*(?:[IVX]{2,4}|[IVX])[a-zA-Z]?\s*\)|[A-Z]\.\d+(?:\.\d+)*|[SsEe]?\d+(?:\.\d+)*[a-zA-Z]?|(?:[IVX]{2,4}|[IVX])\b)"
    r"|\b(?:(?:Supplementary|Supplemental|Online|Appendix|Additional|Web|Extended\s+Data|Supporting|Data)\s+)?"
    r"(?:Table|Tables|Tbl\.?|Tab\.?|eTable|eTables|Fig\.?|Figs\.?|Figure|Figures|eFig\.?|eFigure|"
    r"Section|Sections|Sec\.?|Appendix|Appendices|Theorem|Lemma|Proposition|Corollary|Equation|Eq\.?|Panel|"
    r"Material|Materials|Supplement|Supplements|File|Files|Resource|Resources)"
    r"(?:[\s~\xa0]+(?:(?:no\.?|#)\s*)?(?:\(\s*[A-Za-z]?\d+(?:\.\d+)*[a-zA-Z]?\s*\)|\(\s*(?:[IVX]{2,4}|[IVX])[a-zA-Z]?\s*\)|[A-Z]\.\d+(?:\.\d+)*|[SsEe]?\d+(?:\.\d+)*[a-zA-Z]?|(?:[IVX]{2,4}|[IVX])\b)|\d+(?:\.\d+)*[a-zA-Z]?)",
    re.I,
)


def mask_text(text: str) -> str:
    """Strip document-pointer bypasses while keeping clinical doses, timepoints, arms, and stats."""
    out = text.replace("\xa0", " ").replace("\u2009", " ").replace("~", " ")
    for pat, rep in LATEX_MASK_PATTERNS:
        out = pat.sub(rep, out)
    out = PREFIX_CODE_POINTER_RE.sub("[PTR] [NUM]", out)
    out = STANDALONE_SUPP_CODE_RE.sub("[PTR] [NUM]", out)
    out = POINTER_RE.sub(lambda m: f"{m.group(1) or m.group(2) or m.group(3)} [NUM]", out)
    out = re.sub(r"\s+", " ", out).strip()
    return out


def assert_zero_stream_leaks(stream_map: dict[str, str], context_id: str = "") -> None:
    """Assert zero pointer/tag leakage across EVERY serialized stream (docs, meta, queries, caches)."""
    for name, text in stream_map.items():
        if not text:
            continue
        m = STRICT_LEAK_RE.search(text)
        if m is not None:
            snippet = text[max(0, m.start() - 40) : min(len(text), m.end() + 40)]
            raise AssertionError(
                f"ZERO_LEAK_VIOLATION [{context_id}] stream={name} matched={m.group(0)!r} snippet={snippet!r}"
            )


# ---------------------------------------------------------------------------
# 2. Structural JATS XML parser (preserving table zones & sentence splits)
# ---------------------------------------------------------------------------
def _local_tag(el: ET.Element) -> str:
    return el.tag.split("}")[-1] if isinstance(el.tag, str) else ""


def extract_xml_text_with_masked_xref(
    el: ET.Element,
    *,
    skip_tags: set[str] | None = None,
) -> tuple[str, str, list[dict]]:
    """Return (raw_text, masked_text, internal_xrefs[{rid, ref_type, text}])."""
    skip = skip_tags or set()
    xrefs: list[dict] = []
    seen_rids: set[tuple[str, str]] = set()
    block_tags = {"label", "caption", "title", "p", "tr", "th", "td", "thead", "tbody", "list-item"}

    def walk(node: ET.Element, mask_mode: bool) -> str:
        parts: list[str] = []
        if node.text:
            parts.append(node.text)
        for ch in node:
            tag = _local_tag(ch)
            if tag in skip:
                if ch.tail:
                    parts.append(" " + ch.tail)
                continue
            if tag == "label" and mask_mode:
                parts.append(" [LABEL] ")
            elif tag == "xref":
                rid_attr = (ch.attrib.get("rid") or "").strip()
                ref_type = (ch.attrib.get("ref-type") or "").strip().lower()
                x_txt = re.sub(r"\s+", " ", "".join(ch.itertext())).strip()
                if rid_attr and ref_type not in ("bibr", "aff", "corresp", "fn", "author-notes", "contrib"):
                    for r in rid_attr.split():
                        key = (r, ref_type)
                        if key not in seen_rids:
                            seen_rids.add(key)
                            xrefs.append({"rid": r, "ref_type": ref_type, "text": x_txt})
                if mask_mode:
                    parts.append(" [CITE] " if ref_type == "bibr" else " [XREF] ")
                else:
                    parts.append(" " + x_txt + " ")
            else:
                inner = walk(ch, mask_mode)
                if tag in block_tags:
                    parts.append(" " + inner + " ")
                else:
                    parts.append(inner)
            if ch.tail:
                parts.append(ch.tail)
        return "".join(parts)

    raw = re.sub(r"\s+", " ", walk(el, False).replace("\xa0", " ")).strip()
    masked_pre = re.sub(r"\s+", " ", walk(el, True).replace("\xa0", " ")).strip()
    return raw, mask_text(masked_pre), xrefs


def split_sentences(text: str) -> list[str]:
    if not text:
        return []
    parts = re.split(r"(?<=[.!?])\s+(?=[A-Z0-9\[])", text.strip())
    return [p.strip() for p in parts if p.strip()]


def parse_table_zones(table_wrap: ET.Element) -> dict:
    """Extract separated caption_title, header_cells, body_rows (with inherited headers), and table_foot."""
    cap = table_wrap.find("caption")
    caption_title = ""
    caption_body = ""
    if cap is not None:
        t_el = cap.find("title")
        if t_el is not None:
            _, caption_title, _ = extract_xml_text_with_masked_xref(t_el)
        p_texts = []
        for p_el in cap.findall("p"):
            _, mp, _ = extract_xml_text_with_masked_xref(p_el)
            if mp:
                p_texts.append(mp)
        caption_body = " ".join(p_texts).strip()
        if not caption_title and caption_body:
            # Many JATS publishers put the table title in caption/p[0]
            sents = split_sentences(caption_body)
            caption_title = sents[0] if sents else caption_body
            caption_body = " ".join(sents[1:]).strip() if len(sents) > 1 else ""

    header_rows: list[list[str]] = []
    column_header_paths: list[str] = []
    body_rows: list[dict] = []
    tbl = table_wrap.find(".//table")
    if tbl is not None:
        def _expand_section_grid(trs: list[ET.Element]) -> list[list[tuple[str, bool]]]:
            """Full 2D HTML/JATS table grid expansion tracking BOTH rowspan and colspan, preserving
            cell occupancy (missing vs observed cells, P2-2) and honoring arbitrary declared rowspan
            within the section (no arbitrary 32-row cap, P2-3)."""
            grid: dict[tuple[int, int], tuple[str, bool]] = {}
            n_trs = len(trs)
            max_r = 0
            max_c = 0
            for r_i, tr in enumerate(trs):
                c_i = 0
                for c in tr:
                    if _local_tag(c) not in ("th", "td"):
                        continue
                    while (r_i, c_i) in grid:
                        c_i += 1
                    txt = extract_xml_text_with_masked_xref(c)[1]
                    raw_cspan = (c.attrib.get("colspan") or "1").strip()
                    try:
                        cspan = int(raw_cspan)
                    except ValueError:
                        cspan = 1
                    if cspan < 1:
                        cspan = 1
                    if cspan > 256:
                        raise ValueError(f"Unsupported table colspan={cspan} (>256)")

                    raw_rspan = (c.attrib.get("rowspan") or "1").strip()
                    try:
                        rspan = int(raw_rspan)
                    except ValueError:
                        rspan = 1
                    # HTML/JATS spec: rowspan=0 means span through end of section; clamp declared rowspan to section rows
                    if rspan == 0:
                        rspan = max(1, n_trs - r_i)
                    elif rspan < 0:
                        rspan = 1
                    else:
                        rspan = min(rspan, max(1, n_trs - r_i))

                    for dr in range(rspan):
                        for dc in range(cspan):
                            grid[(r_i + dr, c_i + dc)] = (txt, True)
                    max_r = max(max_r, r_i + rspan)
                    max_c = max(max_c, c_i + cspan)
                    c_i += cspan
            rows_out: list[list[tuple[str, bool]]] = []
            for r_i in range(max_r):
                row_vals = [grid.get((r_i, c_i), ("", False)) for c_i in range(max_c)]
                if any(txt for txt, obs in row_vals if obs):
                    rows_out.append(row_vals)
            return rows_out

        thead = tbl.find("thead")
        if thead is not None:
            header_rows = [[txt for txt, _ in row] for row in _expand_section_grid(thead.findall("tr"))]
        max_cols = max((len(r) for r in header_rows), default=0)
        for c_idx in range(max_cols):
            parts_h: list[str] = []
            for hr in header_rows:
                val = hr[c_idx] if c_idx < len(hr) else ""
                if val and (not parts_h or parts_h[-1] != val):
                    parts_h.append(val)
            column_header_paths.append(" | ".join(parts_h))

        tbody = tbl.find("tbody")
        row_nodes = tbody.findall("tr") if tbody is not None else [tr for tr in tbl.findall("tr") if thead is None]
        body_grid_rows = _expand_section_grid(row_nodes)
        current_group_header = ""
        for r_idx, cell_pairs in enumerate(body_grid_rows):
            cells = [txt for txt, _ in cell_pairs]
            if not any(cells):
                continue
            non_empty = [txt for txt, obs in cell_pairs if obs and txt]
            if len(set(non_empty)) == 1 and len(cell_pairs) >= 2 and all((not obs or txt == "" or txt == non_empty[0]) for txt, obs in cell_pairs):
                current_group_header = non_empty[0]
                continue
            row_label = cells[0] if cells else ""
            paired_cells = []
            for c_idx, (val, is_observed) in enumerate(cell_pairs):
                if not is_observed or not val.strip():
                    # P2-2: Never fabricate observed measurements for missing or empty padded cells!
                    continue
                col_h = column_header_paths[c_idx] if c_idx < len(column_header_paths) else ""
                paired_cells.append({"col_index": c_idx, "header": col_h, "value": val, "observed": True})
            body_rows.append(
                {
                    "row_index": r_idx,
                    "group_header": current_group_header,
                    "row_label": row_label,
                    "cells": paired_cells,
                    "row_text": " | ".join(
                        f"{pc['header']}: {pc['value']}" if pc["header"] else pc["value"]
                        for pc in paired_cells
                        if pc["value"]
                    ),
                }
            )

    foot_parts = []
    for foot in table_wrap.findall("table-wrap-foot"):
        _, mf, _ = extract_xml_text_with_masked_xref(foot)
        if mf:
            foot_parts.append(mf)
    table_foot = " ".join(foot_parts).strip()

    return {
        "caption_title": caption_title,
        "caption_body": caption_body,
        "header_rows": header_rows,
        "column_header_paths": column_header_paths,
        "body_rows": body_rows,
        "table_foot": table_foot,
    }


RESULTS_TITLE_RE = re.compile(r"\b(results?|findings?|outcomes?)\b", re.I)
NON_RESULTS_TITLE_RE = re.compile(r"\b(methods?|materials?|introduction|background|discussion|conclusions?|acknowledg|funding|references|abbreviations)\b", re.I)
METHODS_TITLE_RE = re.compile(
    r"^\s*(?:[\dIVX]+(?:\.\d+)*\.?\s*)?(?:materials?\s+and\s+|patients?\s+and\s+|subjects?\s+and\s+)?"
    r"(?:methods?|methodology|materials?|study\s+design|trial\s+design|experimental\s+design|experimental\s+procedures?)\b",
    re.I,
)
DISCUSS_OR_RESULT_TITLE_RE = re.compile(r"\b(results?|findings?|discussion|conclusions?|acknowledg|funding|references)\b", re.I)


SUPPORTED_ARTICLE_WRAPPERS = {
    "pmc-articleset",
    "articleset",
    "oai-pmh",
    "getrecord",
    "listrecords",
    "record",
    "metadata",
}
LICENSE_BLOCK_OR_LINK_TAGS = {
    "license",
    "license-p",
    "p",
    "break",
    "br",
    "list-item",
    "title",
    "label",
    "div",
    "ext-link",
    "uri",
    "ali:license_ref",
}


def _select_main_article(root: ET.Element) -> ET.Element:
    """Select the single primary <article> element (never descending into <sub-article> or <response>).
    Recognizes explicit PMC/OAI-PMH wrapper paths case-insensitively (e.g. OAI-PMH/GetRecord/record/metadata/article)
    and fails closed when no main <article> is present (Round-5 P2-6 & Round-6 P2-7)."""
    root_tag = _local_tag(root)
    if root_tag == "article":
        return root
    if root_tag.lower() in SUPPORTED_ARTICLE_WRAPPERS:
        for child in root:
            if _local_tag(child) == "article":
                return child
        # Allow OAI-PMH -> GetRecord/ListRecords -> record -> metadata -> article without touching <sub-article>
        for child in root:
            if _local_tag(child).lower() in SUPPORTED_ARTICLE_WRAPPERS:
                try:
                    return _select_main_article(child)
                except ValueError:
                    continue
    raise ValueError(f"JATS_MISSING_MAIN_ARTICLE: root tag <{root_tag}> has no main <article> element")


def _extract_license_text_preserving_inline(el: ET.Element) -> str:
    """Flatten license XML preserving inline token continuity (so 'CC BY<italic>-XX</italic>' stays
    'CC BY-XX') while separating block/link/line-break boundaries (so '<ext-link>https://.../4.0/</ext-link><license-p>This'
    and 'CC BY 4.0<break/>Non-commercial' stay word-separated) (Round-5 P1-4 & Round-6 P1-1)."""
    parts: list[str] = []

    def walk(node: ET.Element) -> None:
        tag = _local_tag(node).lower()
        is_sep = tag in LICENSE_BLOCK_OR_LINK_TAGS
        if is_sep:
            parts.append(" ")
        if node.text:
            parts.append(node.text)
        for ch in node:
            walk(ch)
            if ch.tail:
                parts.append(ch.tail)
        if is_sep:
            parts.append(" ")

    walk(el)
    return re.sub(r"\s+", " ", "".join(parts)).strip()


def _find_direct_child(parent: ET.Element | None, local_name: str) -> ET.Element | None:
    if parent is None:
        return None
    for ch in parent:
        if _local_tag(ch) == local_name:
            return ch
    return None


def extract_license_info(root: ET.Element) -> dict:
    article = _select_main_article(root)
    front = _find_direct_child(article, "front")
    ameta = _find_direct_child(front, "article-meta")
    perms = _find_direct_child(ameta, "permissions")
    lic = perms.find(".//license") if perms is not None else None
    lic_type = (lic.attrib.get("license-type") or "").strip() if lic is not None else ""
    lic_href = ""
    if lic is not None:
        for k, v in lic.attrib.items():
            if k.endswith("href"):
                lic_href = v.strip()
        if not lic_href:
            ext = lic.find(".//ext-link")
            if ext is not None:
                for k, v in ext.attrib.items():
                    if k.endswith("href"):
                        lic_href = v.strip()
        lic_text = _extract_license_text_preserving_inline(lic)
    else:
        lic_text = ""
    # Strip ALL Unicode format/invisible chars (category Cf, incl. U+00AD soft hyphen, ZWSP, BOM)
    # and normalize ALL Unicode dashes/hyphens/minus signs (category Pd + U+2212) to ASCII '-'!
    raw_combined = f"{lic_type} {lic_href} {lic_text}".lower()
    cleaned_chars: list[str] = []
    for ch in raw_combined:
        cat = unicodedata.category(ch)
        if cat == "Cf":
            continue
        if cat == "Pd" or ch == "\u2212":
            cleaned_chars.append("-")
        else:
            cleaned_chars.append(ch)
    combined = re.sub(r"\s+", " ", "".join(cleaned_chars)).strip()

    has_restrictive_clause = bool(
        re.search(
            r"(?:creativecommons\.org/licenses/by-(?:nc|nd|sa))"
            r"|\bcc[\s\-]*by[\s\-/]*(?:nc|nd|sa)\b"
            r"|\bby[\s\-/]*(?:nc|nd|sa)\b"
            r"|\bnon[\s\-]?commercial\b"
            r"|\bno[\s\-]?deriv\w*\b"
            r"|\bshare[\s\-]?alike\b",
            combined,
            re.I,
        )
    )
    # Require unambiguous positive CC-BY match with no unknown hyphenated code suffix (e.g. cc-by-xx)
    has_unambiguous_cc_by = bool(
        re.search(r"creativecommons\.org/licenses/by/(?:\d+\.\d+/?)?(?:\s|$|[^\w\-])", combined, re.I)
        or re.search(
            r"\bcc[\s\-]*by(?:[\s\-]+(?:2\.0|3\.0|4\.0))?(?=$|[\s,\.;\)\]]|\s+(?:international|license|unported|attribution|open))",
            combined,
            re.I,
        )
    )
    has_unknown_by_suffix = bool(re.search(r"\bcc[\s\-]*by-[a-z]{2,}\b", combined, re.I))
    is_cc_by = has_unambiguous_cc_by and not has_restrictive_clause and not has_unknown_by_suffix
    return {
        "license_type": lic_type,
        "license_href": lic_href,
        "is_strict_cc_by": is_cc_by,
        "license_text_prefix": lic_text[:200],
    }


def extract_jats_pmcid(root: ET.Element) -> str | None:
    """Extract normalized PMCID STRICTLY from the main <article>/<front>/<article-meta>/<article-id>
    (NEVER descending into nested <sub-article> or <response> blocks, closing Round-4 P1-8)."""
    article = _select_main_article(root)
    front = _find_direct_child(article, "front")
    ameta = _find_direct_child(front, "article-meta")
    if ameta is None:
        return None
    for ch in ameta:
        if _local_tag(ch) != "article-id":
            continue
        ptype = (ch.attrib.get("pub-id-type") or "").strip().lower()
        if ptype in ("pmc", "pmcid", "pmc-uid"):
            raw = re.sub(r"\s+", "", "".join(ch.itertext())).upper()
            if not raw:
                continue
            raw = raw.split(".", 1)[0]
            if raw.isdigit():
                return f"PMC{raw}"
            if raw.startswith("PMC") and raw[3:].isdigit():
                return raw
    return None


def parse_pmc_xml_bytes(pmcid: str, xml_bytes: bytes, *, require_matching_jats_pmcid: bool = True) -> dict:
    """Parse JATS XML into structured, masked units with full-stream zero-leakage verification
    and main-article JATS <article-id> identity verification (Round-4 P1-8)."""
    root = ET.fromstring(xml_bytes)
    article = _select_main_article(root)
    front = _find_direct_child(article, "front")
    ameta = _find_direct_child(front, "article-meta")
    xml_declared_pmcid = extract_jats_pmcid(article)
    norm_expected = pmcid.strip().upper()
    if require_matching_jats_pmcid and xml_declared_pmcid is not None and xml_declared_pmcid != norm_expected:
        raise ValueError(
            f"JATS_PMCID_MISMATCH: requested={norm_expected}, xml_declared={xml_declared_pmcid}"
        )
    title_grp = _find_direct_child(ameta, "title-group")
    title_el = _find_direct_child(title_grp, "article-title") if title_grp is not None else (ameta.find(".//article-title") if ameta is not None else None)
    raw_title = re.sub(r"\s+", " ", "".join(title_el.itertext()).replace("\xa0", " ")).strip() if title_el is not None else pmcid
    masked_title = mask_text(raw_title)
    license_info = extract_license_info(article)

    units: list[dict] = []
    id_to_uid: dict[str, str] = {}
    seen_el_ids: set[int] = set()
    uid_counter = 0

    def next_uid(prefix: str) -> str:
        nonlocal uid_counter
        uid_counter += 1
        return f"{prefix}{uid_counter:03d}"

    def add_float(el: ET.Element, sec_path: list[str], in_results: bool, kind: str, prefix: str) -> None:
        if id(el) in seen_el_ids:
            return
        seen_el_ids.add(id(el))
        fid = (el.attrib.get("id") or "").strip()
        raw, masked, xrefs = extract_xml_text_with_masked_xref(el)
        if len(raw) < 15:
            return
        uid = next_uid(prefix)
        if fid:
            id_to_uid[fid] = uid
        # Also register inner table/fig ids if any
        for child_with_id in el.findall(".//*[@id]"):
            cid = (child_with_id.attrib.get("id") or "").strip()
            if cid and cid not in id_to_uid:
                id_to_uid[cid] = uid
        sec_str = " > ".join(sec_path) if sec_path else kind
        unit = {
            "uid": uid,
            "kind": kind,
            "section": sec_str,
            "masked_section": mask_text(sec_str),
            "in_results": in_results,
            "xml_ids": [fid] if fid else [],
            "xrefs": xrefs,
            "raw_text": raw,
            "masked_text": masked,
        }
        if kind == "table":
            unit["table_zones"] = parse_table_zones(el)
        else:
            unit["sentences"] = split_sentences(masked)
        units.append(unit)

    # Abstract (strictly from the selected main <article>/<front>/<article-meta>)
    abs_el = _find_direct_child(ameta, "abstract")
    if abs_el is not None:
        raw, masked, xrefs = extract_xml_text_with_masked_xref(abs_el, skip_tags={"table-wrap", "fig"})
        if len(raw) >= 30:
            uid = next_uid("P")
            aid = (abs_el.attrib.get("id") or "").strip()
            if aid:
                id_to_uid[aid] = uid
            units.append(
                {
                    "uid": uid,
                    "kind": "abstract",
                    "section": "Abstract",
                    "masked_section": "Abstract",
                    "in_results": False,
                    "xml_ids": [aid] if aid else [],
                    "xrefs": xrefs,
                    "raw_text": raw,
                    "masked_text": masked,
                    "sentences": split_sentences(masked),
                }
            )

    body = _find_direct_child(article, "body")
    has_body = body is not None
    has_results_section = False
    has_methods_section = False

    def is_results_sec(node: ET.Element, title_txt: str, parent_in_results: bool, depth: int) -> bool:
        if parent_in_results:
            return True
        sec_type = (node.attrib.get("sec-type") or "").strip().lower()
        if "result" in sec_type and "discuss" not in sec_type:
            return True
        if depth <= 1 and title_txt and RESULTS_TITLE_RE.search(title_txt) and not NON_RESULTS_TITLE_RE.search(title_txt):
            return True
        if depth <= 1 and re.match(r"^\s*\d*\.?\s*results?\b", title_txt, re.I):
            return True
        return False

    def is_methods_sec(node: ET.Element, title_txt: str, parent_in_methods: bool, in_res: bool, depth: int) -> bool:
        if in_res:
            return False
        sec_type = (node.attrib.get("sec-type") or "").strip().lower()
        if "discuss" in sec_type or "result" in sec_type or "conclus" in sec_type:
            return False
        if title_txt and DISCUSS_OR_RESULT_TITLE_RE.search(title_txt):
            return False
        if parent_in_methods:
            return True
        if any(k in sec_type for k in ("method", "material", "subjects", "patients")):
            return True
        if depth <= 1 and title_txt and METHODS_TITLE_RE.search(title_txt):
            return True
        return False

    def walk_sec(node: ET.Element, sec_path: list[str], parent_in_results: bool, parent_in_methods: bool, depth: int) -> None:
        nonlocal has_results_section, has_methods_section
        t_el = node.find("title")
        t_txt = re.sub(r"\s+", " ", "".join(t_el.itertext()).replace("\xa0", " ")).strip() if t_el is not None else ""
        cur_path = sec_path + ([t_txt] if t_txt else [])
        in_res = is_results_sec(node, t_txt, parent_in_results, depth)
        in_meth = is_methods_sec(node, t_txt, parent_in_methods, in_res, depth)
        if in_res:
            has_results_section = True
        if in_meth:
            has_methods_section = True
        sec_id = (node.attrib.get("id") or "").strip()
        first_uid_in_sec: str | None = None

        for ch in node:
            tag = _local_tag(ch)
            if tag == "title":
                continue
            elif tag == "p":
                raw, masked, xrefs = extract_xml_text_with_masked_xref(ch, skip_tags={"table-wrap", "fig"})
                if len(raw) >= 20:
                    uid = next_uid("P")
                    if first_uid_in_sec is None:
                        first_uid_in_sec = uid
                    pid_attr = (ch.attrib.get("id") or "").strip()
                    if pid_attr:
                        id_to_uid[pid_attr] = uid
                    sec_str = " > ".join(cur_path) if cur_path else "Body"
                    units.append(
                        {
                            "uid": uid,
                            "kind": "paragraph",
                            "section": sec_str,
                            "masked_section": mask_text(sec_str),
                            "in_results": in_res,
                            "in_methods": in_meth,
                            "xml_ids": [pid_attr] if pid_attr else [],
                            "xrefs": xrefs,
                            "raw_text": raw,
                            "masked_text": masked,
                            "sentences": split_sentences(masked),
                        }
                    )
                for tw in ch.findall(".//table-wrap"):
                    add_float(tw, cur_path, in_res, "table", "T")
                for fg in ch.findall(".//fig"):
                    add_float(fg, cur_path, in_res, "figure", "F")
            elif tag == "table-wrap":
                add_float(ch, cur_path, in_res, "table", "T")
            elif tag == "fig":
                add_float(ch, cur_path, in_res, "figure", "F")
            elif tag == "sec":
                walk_sec(ch, cur_path, in_res, in_meth, depth + 1)
            else:
                for tw in ch.findall(".//table-wrap"):
                    add_float(tw, cur_path, in_res, "table", "T")
                for fg in ch.findall(".//fig"):
                    add_float(fg, cur_path, in_res, "figure", "F")

        if sec_id and first_uid_in_sec and sec_id not in id_to_uid:
            id_to_uid[sec_id] = first_uid_in_sec

    if body is not None:
        walk_sec(body, [], False, False, 0)
    # Also parse floats placed in main article's <floats-group> or <back>/<app-group> (never <sub-article>)
    floats_grp = _find_direct_child(article, "floats-group")
    if floats_grp is not None:
        for tw in floats_grp.findall(".//table-wrap"):
            add_float(tw, ["floats-group"], False, "table", "T")
        for fg in floats_grp.findall(".//fig"):
            add_float(fg, ["floats-group"], False, "figure", "F")
    back_el = _find_direct_child(article, "back")
    if back_el is not None:
        for app_el in back_el:
            if _local_tag(app_el) == "app-group":
                for tw in app_el.findall(".//table-wrap"):
                    add_float(tw, ["app-group"], False, "table", "T")
                for fg in app_el.findall(".//fig"):
                    add_float(fg, ["app-group"], False, "figure", "F")

    # Resolve internal cross-reference edges
    unit_by_uid = {u["uid"]: u for u in units}
    for u in units:
        resolved_uids: list[str] = []
        unresolved_rids: list[str] = []
        for xr in u["xrefs"]:
            rid = xr["rid"]
            tgt = id_to_uid.get(rid)
            if tgt and tgt != u["uid"]:
                if tgt not in resolved_uids:
                    resolved_uids.append(tgt)
            elif tgt is None:
                unresolved_rids.append(rid)
        u["resolved_target_uids"] = resolved_uids
        u["unresolved_rids"] = unresolved_rids

    # Extract Methods text STRICTLY from positively identified Methods sections (NEVER Discussion or Abstract!)
    methods_units = [u for u in units if u["kind"] == "paragraph" and u.get("in_methods")]
    abstract_units = [u for u in units if u["kind"] == "abstract"]

    # Zero-leakage check over ALL masked unit texts, sections, and table zones
    leak_streams: dict[str, str] = {"title": masked_title}
    for u in units:
        leak_streams[f"{u['uid']}:text"] = u["masked_text"]
        leak_streams[f"{u['uid']}:sec"] = u["masked_section"]
        if u["kind"] == "table":
            tz = u["table_zones"]
            leak_streams[f"{u['uid']}:cap_title"] = tz["caption_title"]
            leak_streams[f"{u['uid']}:cap_body"] = tz["caption_body"]
            leak_streams[f"{u['uid']}:foot"] = tz["table_foot"]
            for h_idx, h_path in enumerate(tz.get("column_header_paths", [])):
                leak_streams[f"{u['uid']}:colhdr{h_idx}"] = h_path
            for r in tz["body_rows"]:
                leak_streams[f"{u['uid']}:row{r['row_index']}"] = r["row_text"]
    assert_zero_stream_leaks(leak_streams, context_id=pmcid)

    return {
        "pmcid": pmcid,
        "xml_declared_pmcid": xml_declared_pmcid,
        "xml_sha256": hashlib.sha256(xml_bytes).hexdigest(),
        "raw_title": raw_title,
        "masked_title": masked_title,
        "license": license_info,
        "has_body": has_body,
        "has_results_section": has_results_section,
        "has_methods_section": has_methods_section and bool(methods_units),
        "n_units": len(units),
        "n_tables": sum(1 for u in units if u["kind"] == "table"),
        "n_figures": sum(1 for u in units if u["kind"] == "figure"),
        "n_results_paragraphs": sum(1 for u in units if u["kind"] == "paragraph" and u["in_results"]),
        "n_methods_paragraphs": len(methods_units),
        "abstract_masked": " ".join(u["masked_text"] for u in abstract_units).strip(),
        "methods_masked": " ".join(u["masked_text"] for u in methods_units[:8]).strip(),
        "units": units,
    }


# ---------------------------------------------------------------------------
# 3. Deterministic First Post-Mask-Recoverable Results Anchor Selector
# ---------------------------------------------------------------------------
ANCHOR_STOPWORDS = {
    "the", "and", "for", "with", "that", "this", "from", "were", "was", "are", "have",
    "has", "had", "been", "not", "but", "into", "than", "also", "all", "can", "may",
    "our", "their", "these", "those", "which", "where", "when", "what", "each", "both",
    "only", "using", "used", "between", "under", "over", "after", "before", "such",
    "table", "figure", "fig", "section", "appendix", "ref", "xref", "cite", "num",
    "label", "shown", "shows", "presented", "presents", "lists", "reported", "reports",
    "summarized", "summary", "see", "details", "detailed", "data", "results", "below",
    "above", "respectively", "shown", "displayed", "illustrated", "depicted",
}


def _preserve_clinical_operators(text: str) -> str:
    """Replace meaningful clinical comparison operators (<, >, <=, >=, ≤, ≥) with explicit tokens
    so tables such as 'age <65' vs 'age >65' are NEVER conflated during punctuation normalization (P2-1)."""
    s = (text or "").lower()
    s = s.replace("≤", " op_le ").replace("≥", " op_ge ")
    s = s.replace("<=", " op_le ").replace(">=", " op_ge ")
    s = s.replace("<", " op_lt ").replace(">", " op_gt ")
    return s


STAT_SIGNIFICANCE_CUTOFF_RE = re.compile(
    r"\b(?:(?:two[\s\-]?sided|one[\s\-]?sided|adjusted|adj\.?|nominal|statistical|bonferroni)\s+)*"
    r"(?:p[\s\-]?values?|p|q[\s\-]?values?|q|fdr|alpha|α|significance(?:\s+(?:level|threshold))?)"
    r"(?:\s*(?:of|at|was|set\s+at))?\s*op_(?:lt|gt|le|ge)\s*\d+(?:\.\d+)?\b",
    re.I,
)
CLINICAL_CUTOFF_RE = re.compile(r"\b(op_(?:lt|gt|le|ge))\s*(\d+(?:\.\d+)?)\b")


def _extract_clinical_cutoffs_with_context(text: str) -> list[tuple[tuple[str, str], set[str]]]:
    """Extract clinical (operator, numeric_cutoff) pairs paired with their adjacent lexical qualifier tokens,
    strictly excluding statistical significance thresholds (e.g., p < 0.05, p < 0.01, q < 0.1, alpha < 0.05)
    (Round-6 P2-6)."""
    norm = _preserve_clinical_operators(text)
    norm_no_stat = STAT_SIGNIFICANCE_CUTOFF_RE.sub(" ", norm)
    out: list[tuple[tuple[str, str], set[str]]] = []
    for m in CLINICAL_CUTOFF_RE.finditer(norm_no_stat):
        cut = (m.group(1), m.group(2))
        left_words = re.findall(r"[a-z][a-z0-9\-]{2,}", norm_no_stat[max(0, m.start() - 48) : m.start()])[-3:]
        right_words = re.findall(r"[a-z][a-z0-9\-]{2,}", norm_no_stat[m.end() : m.end() + 36])[:2]
        ctx = {
            w for w in (left_words + right_words)
            if w not in ANCHOR_STOPWORDS and not w.startswith("op_")
        }
        out.append((cut, ctx))
    return out


def _extract_clinical_cutoffs(text: str) -> Counter[tuple[str, str]]:
    """Extract multiset of non-significance clinical (operator, numeric_cutoff) pairs."""
    return Counter(cut for cut, _ in _extract_clinical_cutoffs_with_context(text))


def _has_distinct_clinical_cutoffs(cap_a: str, cap_b: str, anchor_text: str | None = None) -> bool:
    """Return True iff two caption zones carry distinct clinical cutoffs (ignoring statistical significance
    thresholds like p < 0.05 vs p < 0.01) AND, when an anchor text is supplied, the distinguishing cutoff
    or its adjacent clinical qualifier context is grounded in the masked anchor (Round-6 P2-6)."""
    items_a = _extract_clinical_cutoffs_with_context(cap_a)
    items_b = _extract_clinical_cutoffs_with_context(cap_b)
    cuts_a = Counter(c for c, _ in items_a)
    cuts_b = Counter(c for c, _ in items_b)
    if not (cuts_a or cuts_b) or cuts_a == cuts_b:
        return False
    if anchor_text is None:
        return True
    diff_cuts = {c for c in (set(cuts_a) | set(cuts_b)) if cuts_a[c] != cuts_b[c]}
    anchor_cuts = _extract_clinical_cutoffs(anchor_text)
    if any(c in anchor_cuts for c in diff_cuts):
        return True
    anchor_toks = set(content_tokens(anchor_text))
    diff_ctx: set[str] = set()
    for c, ctx in items_a + items_b:
        if c in diff_cuts:
            diff_ctx |= ctx
    return bool(anchor_toks & diff_ctx)


def _pair_is_distinguished_by_clinical_cutoffs(t_tz: dict, d_tz: dict, anchor_text: str) -> bool:
    """Compare caption_title clinical cutoffs separately from caption_body clinical cutoffs so a shared
    caption_body listing both strata (e.g. 'Prespecified age strata: <65 and >65 years') never erases
    distinct titles, while distinct caption_body clinical qualifiers still work when titles match."""
    t_title = t_tz.get("caption_title", "")
    d_title = d_tz.get("caption_title", "")
    if _has_distinct_clinical_cutoffs(t_title, d_title, anchor_text=anchor_text):
        return True
    t_body = t_tz.get("caption_body", "")
    d_body = d_tz.get("caption_body", "")
    return _has_distinct_clinical_cutoffs(t_body, d_body, anchor_text=anchor_text)


def content_tokens(masked_text: str) -> list[str]:
    clean = re.sub(r"\[(?:XREF|CITE|NUM|LABEL|REF|PTR)\]", " ", _preserve_clinical_operators(masked_text))
    toks = re.findall(r"op_(?:lt|gt|le|ge)|[a-z][a-z0-9\-]{2,}", clean)
    return [t for t in toks if t not in ANCHOR_STOPWORDS]


def _norm_alnum_sig(text: str) -> str:
    """Cosmetic-punctuation-invariant signature preserving clinical comparison operators (<, >, <=, >=) (S1/P2-1)."""
    clean = re.sub(r"\[(?:XREF|CITE|NUM|LABEL|REF|PTR)\]", " ", _preserve_clinical_operators(text))
    return " ".join(re.findall(r"op_(?:lt|gt|le|ge)|[a-z0-9]+", clean))


def _normalized_table_signature(unit: dict) -> str:
    """Canonical punctuation-invariant masked content signature of a table for post-mask indistinguishability checks."""
    tz = unit.get("table_zones") or {}
    parts = [
        tz.get("caption_title", ""),
        tz.get("caption_body", ""),
        " ".join(tz.get("column_header_paths", [])),
        " ".join(r.get("row_text", "") for r in tz.get("body_rows", [])),
    ]
    return _norm_alnum_sig(" ".join(p for p in parts if p))


def select_first_recoverable_results_anchor(parsed: dict) -> dict:
    """Walk Results paragraphs in natural XML order; log disposition for EVERY skipped paragraph and
    pick the FIRST paragraph whose full target set P_q* is text/table-decidable, non-ambiguous under
    masking (no identical/indistinguishable distractor in D_q), and semantically recoverable."""
    if not parsed["has_body"] or not parsed["has_results_section"]:
        return {
            "status": "unresolved_no_results_or_body",
            "selected_anchor_uid": None,
            "target_uids": [],
            "candidate_type_gate": None,
            "rejected_candidates": [],
        }

    unit_by_uid = {u["uid"]: u for u in parsed["units"]}
    all_tables = [u["uid"] for u in parsed["units"] if u["kind"] == "table"]
    table_sigs = {uid: _normalized_table_signature(unit_by_uid[uid]) for uid in all_tables}
    table_toks_map = {uid: set(content_tokens(unit_by_uid[uid]["masked_text"])) for uid in all_tables}
    results_paras = [u for u in parsed["units"] if u["kind"] == "paragraph" and u["in_results"]]
    rejected: list[dict] = []
    saw_any_xref = False
    saw_figure_only = False
    saw_mask_unrecoverable = False

    for p in results_paras:
        raw_xrefs = p["xrefs"]
        if not raw_xrefs:
            rejected.append({"uid": p["uid"], "reason": "no_internal_xref"})
            continue
        saw_any_xref = True
        targets = p["resolved_target_uids"]
        if p["unresolved_rids"]:
            rejected.append(
                {
                    "uid": p["uid"],
                    "reason": "has_unresolved_supplementary_or_external_rid",
                    "unresolved_rids": p["unresolved_rids"],
                    "resolved_target_uids": targets,
                }
            )
            continue
        if not targets:
            rejected.append({"uid": p["uid"], "reason": "unresolvable_rid", "unresolved_rids": p["unresolved_rids"]})
            continue

        target_kinds = [unit_by_uid[t]["kind"] for t in targets]
        if any(k == "figure" for k in target_kinds):
            saw_figure_only = True
            rejected.append({"uid": p["uid"], "reason": "target_includes_unreadable_figure_U_fig", "target_uids": targets, "target_kinds": target_kinds})
            continue
        if not all(k == "table" for k in target_kinds):
            rejected.append({"uid": p["uid"], "reason": "non_table_mixed_target", "target_uids": targets, "target_kinds": target_kinds})
            continue

        # Post-mask semantic recoverability check 1: anchor & target non-empty masked content
        anchor_toks = set(content_tokens(p["masked_text"]))
        clean_anchor_len = len(re.sub(r"\[(?:XREF|CITE|NUM|LABEL|REF|PTR)\]|\s+", " ", p["masked_text"]).strip())
        if clean_anchor_len < 40 or len(anchor_toks) < 4:
            saw_mask_unrecoverable = True
            rejected.append({"uid": p["uid"], "reason": "anchor_boilerplate_unrecoverable_U_mask", "n_tokens": len(anchor_toks)})
            continue

        empty_targets = [t for t in targets if len(table_toks_map.get(t, set())) < 3]
        if empty_targets:
            saw_mask_unrecoverable = True
            rejected.append({"uid": p["uid"], "reason": "target_table_empty_U_mask", "empty_targets": empty_targets})
            continue

        # Post-mask recoverability check 2: anti-ambiguity — NO distractor in D_q \ P_q* may be
        # text-identical or indistinguishable (Jaccard >= 0.98 with identical caption/headers) to any target!
        target_set = set(targets)
        ambiguous_pairs: list[dict] = []
        for t in targets:
            t_sig = table_sigs[t]
            t_toks = table_toks_map[t]
            for d in all_tables:
                if d in target_set:
                    continue
                d_sig = table_sigs[d]
                if t_sig == d_sig:
                    ambiguous_pairs.append({"target": t, "distractor": d, "kind": "identical_masked_content"})
                    continue
                d_toks = table_toks_map[d]
                jacc = len(t_toks & d_toks) / max(1, len(t_toks | d_toks))
                t_tz = unit_by_uid[t].get("table_zones") or {}
                d_tz = unit_by_uid[d].get("table_zones") or {}
                t_cap_raw = t_tz.get("caption_title", "")
                d_cap_raw = d_tz.get("caption_title", "")
                if _pair_is_distinguished_by_clinical_cutoffs(t_tz, d_tz, p["masked_text"]):
                    continue
                t_cap = _norm_alnum_sig(t_cap_raw)
                d_cap = _norm_alnum_sig(d_cap_raw)
                t_cap_toks = set(t_cap.split())
                d_cap_toks = set(d_cap.split())
                cap_jacc = (
                    len(t_cap_toks & d_cap_toks) / max(1, len(t_cap_toks | d_cap_toks))
                    if (t_cap_toks or d_cap_toks)
                    else 1.0
                )
                if jacc >= 0.95 and (t_cap == d_cap or cap_jacc >= 0.90):
                    ambiguous_pairs.append({"target": t, "distractor": d, "kind": "near_identical_caption_and_body"})
        if ambiguous_pairs:
            saw_mask_unrecoverable = True
            rejected.append(
                {
                    "uid": p["uid"],
                    "reason": "ambiguous_indistinguishable_distractor_U_mask",
                    "target_uids": targets,
                    "ambiguous_pairs": ambiguous_pairs,
                }
            )
            continue

        # Post-mask recoverability check 3: verify positive masked lexical/domain alignment between anchor+section and EVERY target
        anchor_context_toks = anchor_toks | set(content_tokens(p.get("masked_section", "")))
        unaligned_targets = [t for t in targets if len(anchor_context_toks & table_toks_map[t]) == 0]
        if unaligned_targets:
            saw_mask_unrecoverable = True
            rejected.append(
                {
                    "uid": p["uid"],
                    "reason": "zero_masked_lexical_grounding_U_mask",
                    "target_uids": targets,
                    "unaligned_targets": unaligned_targets,
                }
            )
            continue

        assert target_set.issubset(set(all_tables))
        return {
            "status": "decidable",
            "selected_anchor_uid": p["uid"],
            "selected_anchor_section": p["masked_section"],
            "target_uids": targets,
            "n_targets": len(targets),
            "candidate_type_gate": "table",
            "gate_pool_uids": all_tables,
            "gate_pool_size": len(all_tables),
            "rejected_candidates": rejected,
        }

    if not saw_any_xref:
        status = "verified_no_qualifying_structure"
    elif saw_mask_unrecoverable:
        status = "unresolved_mask_U_mask"
    elif saw_figure_only:
        status = "unresolved_figure_only_U_fig"
    else:
        status = "unresolved_xml_or_non_table_ref"

    return {
        "status": status,
        "selected_anchor_uid": None,
        "target_uids": [],
        "candidate_type_gate": None,
        "rejected_candidates": rejected,
    }


def collect_all_recoverable_results_anchors(parsed: dict) -> list[dict]:
    """Return ALL post-mask-recoverable, anti-ambiguity-verified Results paragraphs in natural XML order.
    Uses the exact same recoverability, lexical grounding, and post-mask indistinguishability rules
    as select_first_recoverable_results_anchor (so element [0] is identically the Gate 1A anchor!).
    """
    if not parsed.get("has_body") or not parsed.get("has_results_section"):
        return []
    unit_by_uid = {u["uid"]: u for u in parsed["units"]}
    all_tables = [u["uid"] for u in parsed["units"] if u["kind"] == "table"]
    if len(all_tables) < 2:
        return []
    table_sigs = {uid: _normalized_table_signature(unit_by_uid[uid]) for uid in all_tables}
    table_toks_map = {uid: set(content_tokens(unit_by_uid[uid]["masked_text"])) for uid in all_tables}
    results_paras = [u for u in parsed["units"] if u["kind"] == "paragraph" and u["in_results"]]

    valid_anchors: list[dict] = []
    for p in results_paras:
        if not p["xrefs"] or p["unresolved_rids"] or not p["resolved_target_uids"]:
            continue
        targets = p["resolved_target_uids"]
        if not all(t in unit_by_uid and unit_by_uid[t]["kind"] == "table" for t in targets):
            continue
        anchor_toks = set(content_tokens(p["masked_text"]))
        clean_anchor_len = len(re.sub(r"\[(?:XREF|CITE|NUM|LABEL|REF|PTR)\]|\s+", " ", p["masked_text"]).strip())
        if clean_anchor_len < 40 or len(anchor_toks) < 4:
            continue
        if any(len(table_toks_map.get(t, set())) < 3 for t in targets):
            continue
        target_set = set(targets)
        ambiguous = False
        for t in targets:
            t_sig = table_sigs[t]
            t_toks = table_toks_map[t]
            t_cap = _norm_alnum_sig((unit_by_uid[t].get("table_zones") or {}).get("caption_title", ""))
            for d in all_tables:
                if d in target_set:
                    continue
                if t_sig == table_sigs[d]:
                    ambiguous = True
                    break
                d_toks = table_toks_map[d]
                jacc = len(t_toks & d_toks) / max(1, len(t_toks | d_toks))
                t_tz = unit_by_uid[t].get("table_zones") or {}
                d_tz = unit_by_uid[d].get("table_zones") or {}
                t_cap_raw = t_tz.get("caption_title", "")
                d_cap_raw = d_tz.get("caption_title", "")
                if _pair_is_distinguished_by_clinical_cutoffs(t_tz, d_tz, p["masked_text"]):
                    continue
                d_cap = _norm_alnum_sig(d_cap_raw)
                t_cap_toks = set(t_cap.split())
                d_cap_toks = set(d_cap.split())
                cap_jacc = (
                    len(t_cap_toks & d_cap_toks) / max(1, len(t_cap_toks | d_cap_toks))
                    if (t_cap_toks or d_cap_toks)
                    else 1.0
                )
                if jacc >= 0.95 and (t_cap == d_cap or cap_jacc >= 0.90):
                    ambiguous = True
                    break
            if ambiguous:
                break
        if ambiguous:
            continue
        anchor_context_toks = anchor_toks | set(content_tokens(p.get("masked_section", "")))
        if any(len(anchor_context_toks & table_toks_map[t]) == 0 for t in targets):
            continue
        valid_anchors.append(
            {
                "anchor_uid": p["uid"],
                "anchor_section": p["masked_section"],
                "target_uids": targets,
                "n_targets": len(targets),
                "gate_pool_uids": all_tables,
                "gate_pool_size": len(all_tables),
            }
        )
    return valid_anchors


# ---------------------------------------------------------------------------
# 4. Non-Circular A-Priori h_Rel(q, d) (Query-Only Parser + Candidate-Only Parser)
# ---------------------------------------------------------------------------
QUERY_STOP = ANCHOR_STOPWORDS | {
    "which", "table", "tables", "profiles", "profile", "shows", "reports", "presents",
    "provides", "gives", "contains", "distinct", "separate", "rather", "instead",
    "clinical", "trial", "study", "patients", "participants", "group", "groups",
    "analysis", "results", "data", "values", "compared", "comparison", "across",
    "between", "among", "during", "within", "primary", "secondary", "baseline",
    "characteristics", "outcomes", "outcome", "model", "models",
}


def _norm_tokens(text: str) -> set[str]:
    clean = re.sub(r"\[(?:XREF|CITE|NUM|LABEL|REF|PTR)\]", " ", text.lower())
    return {t for t in re.findall(r"[a-z][a-z0-9\-]{2,}", clean) if t not in ANCHOR_STOPWORDS}


def parse_query_role_contract(query_text: str) -> dict:
    """QUERY-ONLY PARSER: sees ONLY query_text (zero access to candidates or gold labels).

    Extracts:
      - target_zone_requirement: 'primary_subject' (table caption/header/row, excluding footnote-only)
      - positive_clause: main positive query span before explicit contrast ('as distinct from', 'rather than', 'not')
      - negative_contrast_clause: explicit exclusion span if present
      - required_role_slots: list of slot token-sets that must co-occur within ONE primary tuple
      - excluded_role_slots: slot token-sets from contrast clause that disqualify a candidate's primary title
    """
    q_masked = mask_text(query_text)
    contrast_split = re.split(
        r"\b(?:as distinct from|rather than|as opposed to|instead of|excluding|not the separate)\b",
        q_masked,
        maxsplit=1,
        flags=re.I,
    )
    pos_clause = contrast_split[0].strip()
    neg_clause = contrast_split[1].strip() if len(contrast_split) > 1 else ""

    # Detect explicit subject/method vs outcome binding phrases in positive clause
    # e.g. "Bayesian model table profiles perceived overall video quality across rater groups"
    # e.g. "adverse events for intervention arm at 12 weeks"
    role_slots: list[dict] = []

    # 1. Method / model / table-type slot if explicitly specified
    method_patterns = [
        r"\b(bayesian\s+model|logistic\s+regression|cox\s+(?:proportional\s+hazards?|regression)|"
        r"linear\s+mixed|mixed[- ]effects?|kaplan[- ]meier|anova|ancova|multivariate\s+regression|"
        r"subgroup\s+analysis|sensitivity\s+analysis|adverse\s+events?|safety\s+outcomes?|"
        r"baseline\s+characteristics?|demographic\s+characteristics?|primary\s+outcomes?|"
        r"secondary\s+outcomes?|efficacy\s+outcomes?|intention[- ]to[- ]treat|per[- ]protocol)\b"
    ]
    method_tokens: set[str] = set()
    for pat in method_patterns:
        for m in re.finditer(pat, pos_clause, re.I):
            toks = _norm_tokens(m.group(0))
            if toks:
                role_slots.append({"slot": "method_or_frame", "phrase": m.group(0).strip(), "tokens": sorted(toks)})
                method_tokens |= toks

    # 2. Explicit modeled-subject / outcome phrase after verbs ('profiles', 'modeling', 'models', 'evaluates', 'for', 'of')
    subject_match = re.search(
        r"\b(?:profiles|profile|modeling|models|evaluat(?:es?|ing)|assess(?:es?|ing)|measur(?:es?|ing)|"
        r"report(?:s|ing)|compar(?:es?|ing)|shows?|presents?|summariz(?:es?|ing)|for|of)\s+"
        r"([A-Za-z0-9\-\s]{4,80}?)(?:\s+(?:across|between|among|in|at|by|versus|vs\.?)\b|[,.?]|$)",
        pos_clause,
        re.I,
    )
    subject_tokens: set[str] = set()
    if subject_match:
        cand_toks = _norm_tokens(subject_match.group(1)) - method_tokens - {"the", "perceived", "overall", "table", "tables", "profiles", "profile"}
        # Keep meaningful multi-token core (e.g. {"video", "quality"})
        if cand_toks:
            role_slots.append({"slot": "modeled_subject", "phrase": subject_match.group(1).strip(), "tokens": sorted(cand_toks)})
            subject_tokens |= cand_toks

    # 3. Treatment arm / comparator group slot if explicitly named in positive clause
    arm_tokens: set[str] = set()
    for m in re.finditer(r"\b(placebo|sham|vehicle|untreated|treated|intervention|control\s+arm|control\s+group|active\s+arm|standard\s+care)\b", pos_clause, re.I):
        toks = _norm_tokens(m.group(0)) - {"arm", "group"}
        if toks:
            role_slots.append({"slot": "arm_or_group", "phrase": m.group(0).strip().lower(), "tokens": sorted(toks)})
            arm_tokens |= toks

    # 4. Timepoint / dose binding if present in positive clause (e.g., "12 weeks", "6 months", "50 mg")
    for m in re.finditer(r"\b(\d+(?:\.\d+)?\s*(?:mg|mcg|ug|ml|g|iu|days?|weeks?|months?|years?|hours?|min(?:utes?)?))\b", pos_clause, re.I):
        role_slots.append({"slot": "dose_or_timepoint", "phrase": m.group(1).lower().strip(), "tokens": [m.group(1).lower().strip()]})

    # 5. Remaining salient content tokens as fallback binding if no explicit slots extracted
    if not role_slots:
        salient = [t for t in re.findall(r"[a-z][a-z0-9\-]{2,}", pos_clause.lower()) if t not in QUERY_STOP]
        if salient:
            role_slots.append({"slot": "salient_core", "phrase": " ".join(salient[:5]), "tokens": sorted(set(salient[:5]))})

    # Deduplicate identical slot token sets while preserving order
    dedup_slots: list[dict] = []
    seen_s: set[tuple[str, tuple[str, ...]]] = set()
    for s in role_slots:
        sk = (s["slot"], tuple(s["tokens"]))
        if sk not in seen_s:
            seen_s.add(sk)
            dedup_slots.append(s)
    role_slots = dedup_slots

    # Contrast exclusion tokens unique to negative contrast clause
    pos_all_toks = _norm_tokens(pos_clause)
    neg_unique_toks = sorted(_norm_tokens(neg_clause) - pos_all_toks - {"separate", "table", "model"}) if neg_clause else []

    return {
        "query_masked": q_masked,
        "positive_clause": pos_clause,
        "negative_contrast_clause": neg_clause,
        "requires_primary_zone_binding": True,
        "required_role_slots": role_slots,
        "excluded_contrast_tokens": neg_unique_toks,
        "has_explicit_role_binding": len(role_slots) >= 2 or bool(neg_unique_toks),
    }


def extract_candidate_role_tuples(unit: dict) -> list[dict]:
    """CANDIDATE-ONLY PARSER: sees ONLY one masked candidate unit (zero access to query or gold).

    Preserves cell-to-column-header bindings cleanly: NEVER concatenates distinct column headers
    together into one tuple, preventing cross-column role misbinding (e.g. 'placebo at 24 weeks'
    + 'treated at 12 weeks' cannot falsely bind 'placebo at 12 weeks').
    """
    tuples: list[dict] = []
    sec = unit.get("masked_section", "")
    if unit.get("kind") == "table":
        tz = unit.get("table_zones") or {}
        cap_title = tz.get("caption_title", "")
        cap_body = tz.get("caption_body", "")
        col_headers = tz.get("column_header_paths") or (tz.get("header_rows")[-1] if tz.get("header_rows") else [])

        # Primary tuple 1: Table caption + section ONLY (zero cross-column header concatenation!)
        caption_subject_text = " ".join(x for x in (cap_title, cap_body, sec) if x).strip()
        tuples.append(
            {
                "zone": "table_caption_subject",
                "is_primary": True,
                "text": caption_subject_text,
                "supporting_span": caption_subject_text[:280],
                "caption_title_text": cap_title,
                "tokens": sorted(_norm_tokens(caption_subject_text)),
                "caption_title_tokens": sorted(_norm_tokens(cap_title)),
            }
        )
        # Primary tuples 2..C: Individual column headers bound to table caption (no cross-column mixing!)
        for c_idx, col_h in enumerate(col_headers):
            if not col_h:
                continue
            col_text = " ".join(x for x in (cap_title, cap_body, col_h) if x).strip()
            tuples.append(
                {
                    "zone": f"table_col_header_{c_idx}",
                    "is_primary": True,
                    "text": col_text,
                    "supporting_span": f"{cap_title} :: {col_h}"[:280],
                    "caption_title_text": cap_title,
                    "tokens": sorted(_norm_tokens(col_text)),
                    "caption_title_tokens": sorted(_norm_tokens(cap_title)),
                }
            )
        # Primary tuples (per-cell): Each body cell bound strictly to ITS OWN column header + row label + group header + caption!
        for row in tz.get("body_rows", []):
            r_idx = row["row_index"]
            grp = row.get("group_header", "")
            r_lbl = row.get("row_label", "")
            cells = row.get("cells") or []
            if cells:
                for c_idx, pc in enumerate(cells):
                    val = pc.get("value", "")
                    col_h = pc.get("header", "")
                    if not val and not col_h:
                        continue
                    cell_text = " ".join(x for x in (cap_title, grp, r_lbl, col_h, val) if x).strip()
                    tuples.append(
                        {
                            "zone": f"table_row_{r_idx}_col_{c_idx}",
                            "is_primary": True,
                            "text": cell_text,
                            "supporting_span": f"{r_lbl} | {col_h}: {val}"[:280],
                            "caption_title_text": cap_title,
                            "tokens": sorted(_norm_tokens(cell_text)),
                            "caption_title_tokens": sorted(_norm_tokens(cap_title)),
                        }
                    )
            else:
                # Fallback if row has no parsed cells list
                comb = " ".join(x for x in (cap_title, grp, row.get("row_text", "")) if x).strip()
                tuples.append(
                    {
                        "zone": f"table_row_{r_idx}",
                        "is_primary": True,
                        "text": comb,
                        "supporting_span": comb[:280],
                        "caption_title_text": cap_title,
                        "tokens": sorted(_norm_tokens(comb)),
                        "caption_title_tokens": sorted(_norm_tokens(cap_title)),
                    }
                )
        # Footnote tuple: explicitly marked is_primary=False!
        foot = tz.get("table_foot", "")
        if foot:
            tuples.append(
                {
                    "zone": "table_foot",
                    "is_primary": False,
                    "text": foot,
                    "supporting_span": foot[:280],
                    "caption_title_text": "",
                    "tokens": sorted(_norm_tokens(foot)),
                    "caption_title_tokens": [],
                }
            )
    else:
        for s_idx, sent in enumerate(unit.get("sentences") or split_sentences(unit.get("masked_text", ""))):
            comb = f"{sec} {sent}".strip()
            tuples.append(
                {
                    "zone": f"sentence_{s_idx}",
                    "is_primary": True,
                    "text": comb,
                    "supporting_span": sent[:280],
                    "caption_title_text": sec,
                    "tokens": sorted(_norm_tokens(comb)),
                    "caption_title_tokens": sorted(_norm_tokens(sec)),
                }
            )
    return tuples


def evaluate_h_rel_apriori(query_contract: dict, candidate_tuples: list[dict]) -> dict:
    """Pure deterministic a-priori h_Rel(q, d) evaluator over isolated query & candidate outputs."""
    slots = query_contract["required_role_slots"]
    if not slots:
        return {"pred": 0, "matched_zone": None, "reason": "unparseable_empty_query_slots"}

    primary_tuples = [t for t in candidate_tuples if t["is_primary"]]
    if not primary_tuples:
        return {"pred": 0, "matched_zone": None, "reason": "no_primary_tuples"}

    excluded = set(query_contract["excluded_contrast_tokens"])
    # Check primary subject exclusion on caption_title first (e.g., T027 title explicitly says 'Video Utility')
    if excluded:
        cap_toks = set(primary_tuples[0].get("caption_title_tokens", []))
        if cap_toks and (cap_toks & excluded):
            # Only disqualify if caption_title matches the contrasted topic rather than positive subject
            pos_subject_slots = [s for s in slots if s["slot"] == "modeled_subject"]
            pos_subject_hit_in_title = all(
                set(s["tokens"]).issubset(cap_toks) for s in pos_subject_slots
            ) if pos_subject_slots else False
            if not pos_subject_hit_in_title:
                return {
                    "pred": 0,
                    "matched_zone": None,
                    "reason": f"excluded_contrast_in_primary_title:{sorted(cap_toks & excluded)}",
                }

    for tup in primary_tuples:
        t_toks = set(tup["tokens"])
        t_lower = tup["text"].lower()
        all_slots_matched = True
        for slot in slots:
            if slot["slot"] == "dose_or_timepoint":
                if slot["phrase"] not in t_lower:
                    all_slots_matched = False
                    break
            else:
                req_toks = set(slot["tokens"])
                # Require full co-occurrence of slot tokens inside this single primary tuple
                if not req_toks.issubset(t_toks):
                    all_slots_matched = False
                    break
        if all_slots_matched:
            return {
                "pred": 1,
                "matched_zone": tup["zone"],
                "supporting_span": tup.get("supporting_span", tup["text"][:200]),
                "reason": "matched_primary_tuple",
            }

    return {"pred": 0, "matched_zone": None, "supporting_span": "", "reason": "no_single_primary_tuple_binds_all_slots"}


# ---------------------------------------------------------------------------
# 5. Symmetric 5-Rule In-Gate Compatibility Evaluator (Gate 1A)
# ---------------------------------------------------------------------------
def evaluate_symmetric_five_rules(
    *,
    gate_uids: list[str],
    gold_target_uids: set[str],
    atom_vectors: dict[str, list[int]],
    h_rel_preds: dict[str, int],
) -> dict:
    """Evaluate H_q = {h_type, {h_atom_j}, h_OR, h_AND, h_Rel} identically over gate D_q.

    Reports exact OR FP/FN decomposition, full compatible rule list H_q*, in-pool OR-compatible,
    and uniquely identifiable OR (both with and without h_type; ties remain ambiguous).
    """
    n_atoms = len(next(iter(atom_vectors.values()), []))
    compatible: list[str] = []

    # 1. h_type: predicts 1 for all d in D_q
    if all((u in gold_target_uids) for u in gate_uids):
        compatible.append("h_type")

    # 2. Single atoms h_atom_j
    for j in range(n_atoms):
        pred_set = {u for u in gate_uids if atom_vectors[u][j] == 1}
        if pred_set == gold_target_uids:
            compatible.append(f"h_atom_{j}")

    # 3. h_OR (disjunction over all atoms) + exact FP/FN breakdown
    or_pred = {u for u in gate_uids if any(atom_vectors[u])}
    or_fp = sorted(or_pred - gold_target_uids)
    or_fn = sorted(gold_target_uids - or_pred)
    if or_pred == gold_target_uids:
        compatible.append("h_OR")

    # 4. h_AND (conjunction over all atoms)
    and_pred = {u for u in gate_uids if n_atoms > 0 and all(atom_vectors[u])}
    if and_pred == gold_target_uids:
        compatible.append("h_AND")

    # 5. a-priori h_Rel (scored strictly before seeing gold_target_uids!)
    rel_pred = {u for u in gate_uids if h_rel_preds.get(u, 0) == 1}
    rel_fp = sorted(rel_pred - gold_target_uids)
    rel_fn = sorted(gold_target_uids - rel_pred)
    if rel_pred == gold_target_uids:
        compatible.append("h_Rel")

    compat_no_type = [r for r in compatible if r != "h_type"]
    return {
        "gate_size": len(gate_uids),
        "n_targets": len(gold_target_uids),
        "n_atoms": n_atoms,
        "compatible_rules": compatible,
        "or_fp_uids": or_fp,
        "or_fn_uids": or_fn,
        "rel_fp_uids": rel_fp,
        "rel_fn_uids": rel_fn,
        "in_pool_or_compatible": "h_OR" in compatible,
        "uniquely_identifiable_or_with_type": compatible == ["h_OR"],
        "uniquely_identifiable_or_without_type": compat_no_type == ["h_OR"],
        "multi_target_or": (compat_no_type == ["h_OR"]) and (len(gold_target_uids) >= 2),
        "uniquely_identifiable_rel_without_type": compat_no_type == ["h_Rel"],
    }


def run_pmc04_regression_test() -> None:
    """Verify non-circular a-priori h_Rel separates PMC-04 (PMC12228595 T025 vs T027) from raw JATS XML."""
    xml_path = pathlib.Path("/Users/yurui/Desktop/phd-compositional-evidence/先导/raw/pmc/PMC12228595.xml")
    if not xml_path.exists():
        raise FileNotFoundError(f"Missing PMC-04 raw XML for regression test: {xml_path}")

    parsed = parse_pmc_xml_bytes("PMC12228595", xml_path.read_bytes())
    tables = [u for u in parsed["units"] if u["kind"] == "table"]
    assert len(tables) >= 3, f"Expected >=3 tables in PMC12228595, got {len(tables)}"

    query = (
        "Which Bayesian model table profiles perceived overall video quality across rater groups, "
        "as distinct from the separate Bayesian model table for video utility for trainees?"
    )
    # 1. Query-only parser (zero access to tables!)
    q_contract = parse_query_role_contract(query)
    # 2. Candidate-only parser + deterministic matcher on ALL tables BEFORE checking gold!
    preds: dict[str, dict] = {}
    for t in tables:
        tuples = extract_candidate_role_tuples(t)
        preds[t["uid"]] = {
            "caption_title": t["table_zones"]["caption_title"],
            **evaluate_h_rel_apriori(q_contract, tuples),
        }

    # Verify T025-equivalent ("Bayesian Model for Video Quality") is 1 and T027-equivalent ("Video Utility") is 0!
    quality_tables = [uid for uid, p in preds.items() if "video quality" in p["caption_title"].lower() and "bayesian" in p["caption_title"].lower()]
    utility_tables = [uid for uid, p in preds.items() if "video utility" in p["caption_title"].lower()]
    assert len(quality_tables) == 1, f"Expected 1 Bayesian Video Quality table, got {preds}"
    assert len(utility_tables) == 1, f"Expected 1 Video Utility table, got {preds}"
    assert preds[quality_tables[0]]["pred"] == 1, f"Expected pred=1 on {quality_tables[0]}: {preds}"
    assert preds[utility_tables[0]]["pred"] == 0, f"Expected pred=0 on {utility_tables[0]}: {preds}"
    assert sum(p["pred"] for p in preds.values()) == 1, f"Expected unique match, got {preds}"

    # Verify strict leak detector catches ALL Astra pointer leak probes (incl. Table ( II ), Table (IIa), Figure no. 2)
    for bad in (
        "See Fig. 2 for details",
        "Check Fig.2 immediately",
        "Refer to Table II in the paper",
        "Refer to Table (II) in the appendix",
        "Refer to Table ( II ) and Table (IIa) in results",
        "See Figure no. 2 and Figure ( 2b ) for trends",
        "Listed in S1 Table and Table S1",
        "Available in Supplemental Material 2",
        "Download Supplementary file1 (PDF 479 KB) and Table1",
        "Check <xref rid='t1'>1</xref>",
    ):
        try:
            assert_zero_stream_leaks({"probe": bad}, "self-test")
            raise AssertionError(f"Leak detector failed to catch {bad!r}")
        except AssertionError as exc:
            assert "ZERO_LEAK_VIOLATION" in str(exc)
        # Also verify mask_text eliminates every single one cleanly!
        masked_bad = mask_text(bad)
        if "<xref" not in bad:
            assert_zero_stream_leaks({"masked_probe": masked_bad}, "self-test-postmask")

    # Verify clinical doses/timepoints/phases/cross-sectional survive masking cleanly
    clin = mask_text("In a cross-sectional study, Phase II Stage III patients received 50 mg daily for 12 weeks (Table 2; Fig.2; Table II; S1 Table; Supplemental Material 2; Supplementary file1; p = 0.004, Arm A n = 120).")
    assert "cross-sectional" in clin and "50 mg" in clin and "12 weeks" in clin and "Arm A" in clin and "0.004" in clin and "Phase II" in clin and "Stage III" in clin
    assert_zero_stream_leaks({"clinical_ok": clin}, "self-test")

    # Verify Astra's cross-column role-binding counterexample:
    # Query asks for placebo adverse events at 12 weeks; table has 'placebo at 24 weeks' and 'treated at 12 weeks' -> MUST be 0!
    q_cross = parse_query_role_contract("Which table reports placebo adverse events at 12 weeks?")
    fake_cross_table = {
        "uid": "T999",
        "kind": "table",
        "masked_section": "Results",
        "table_zones": {
            "caption_title": "Adverse events by study group",
            "caption_body": "",
            "header_rows": [["Event", "Placebo at 24 weeks", "Treated at 12 weeks"]],
            "column_header_paths": ["Event", "Placebo at 24 weeks", "Treated at 12 weeks"],
            "body_rows": [
                {
                    "row_index": 0,
                    "group_header": "",
                    "row_label": "Headache",
                    "cells": [
                        {"col_index": 0, "header": "Event", "value": "Headache"},
                        {"col_index": 1, "header": "Placebo at 24 weeks", "value": "5 (4.2%)"},
                        {"col_index": 2, "header": "Treated at 12 weeks", "value": "3 (2.5%)"},
                    ],
                    "row_text": "Event: Headache | Placebo at 24 weeks: 5 (4.2%) | Treated at 12 weeks: 3 (2.5%)",
                }
            ],
            "table_foot": "",
        },
    }
    res_cross_neg = evaluate_h_rel_apriori(q_cross, extract_candidate_role_tuples(fake_cross_table))
    assert res_cross_neg["pred"] == 0, f"Cross-column role misbinding leaked! {res_cross_neg}"
    # Now match column cleanly ('Placebo at 12 weeks') -> MUST be 1!
    fake_cross_table["table_zones"]["column_header_paths"][1] = "Placebo at 12 weeks"
    fake_cross_table["table_zones"]["body_rows"][0]["cells"][1]["header"] = "Placebo at 12 weeks"
    res_cross_pos = evaluate_h_rel_apriori(q_cross, extract_candidate_role_tuples(fake_cross_table))
    assert res_cross_pos["pred"] == 1, f"True cell-header binding failed! {res_cross_pos}"

    # Verify Astra's 2-row <th rowspan="2"> JATS XML fixture (S2):
    # Row 1: <th rowspan="2">Event</th><th>Placebo</th><th>Treated</th>
    # Row 2: <th>24 weeks</th><th>12 weeks</th>
    # Must produce headers ["Event", "Placebo | 24 weeks", "Treated | 12 weeks"] (NEVER "Placebo | 12 weeks"!)
    rowspan_xml = b"""<article><front><article-meta><title-group><article-title>Rowspan Test</article-title></title-group>
    <permissions><license license-type="open-access" xlink:href="https://creativecommons.org/licenses/by/4.0/" xmlns:xlink="http://www.w3.org/1999/xlink"><license-p>CC BY 4.0</license-p></license></permissions>
    </article-meta></front><body><sec><title>Results</title><p>Adverse events are summarized in <xref ref-type="table" rid="t1">Table 1</xref>.</p>
    <table-wrap id="t1"><label>Table 1</label><caption><title>Adverse events by study group</title></caption>
    <table><thead>
      <tr><th rowspan="2">Event</th><th>Placebo</th><th>Treated</th></tr>
      <tr><th>24 weeks</th><th>12 weeks</th></tr>
    </thead><tbody>
      <tr><td>Headache</td><td>5 (4.2%)</td><td>3 (2.5%)</td></tr>
    </tbody></table></table-wrap></sec></body></article>"""
    p_rowspan = parse_pmc_xml_bytes("PMC_ROWSPAN_TEST", rowspan_xml)
    t_rs = next(u for u in p_rowspan["units"] if u["kind"] == "table")
    hdr_paths = t_rs["table_zones"]["column_header_paths"]
    assert hdr_paths == ["Event", "Placebo | 24 weeks", "Treated | 12 weeks"], f"Rowspan header shift bug: {hdr_paths}"
    res_rs = evaluate_h_rel_apriori(q_cross, extract_candidate_role_tuples(t_rs))
    assert res_rs["pred"] == 0, f"Rowspan false-positive leaked! {res_rs}"

    # Verify strict CC-BY license predicate blocks ASCII AND Unicode-hyphen CC BY-NC / ND / SA (E4 / P1-9)
    for bad_lic in (
        "This article is distributed under the terms of CC BY NC 4.0.",
        "Licensed under CC BY ND 4.0 International.",
        "Distributed under CC BY SA 4.0.",
        "Licensed under CC BY\u2011NC\u2011ND 4.0.",
        "Licensed under CC BY\u2013NC 4.0.",
        "Licensed under CC BY\u00ad-NC 4.0.",
        "Licensed under CC BY\u200b-ND 4.0.",
        "Licensed under CC BY<italic>-XX</italic> 4.0.",
        "CC BY 4.0<break/>Non-commercial use only.",
        "Creative Commons Attribution Non-Commercial 4.0 License.",
        "Creative Commons Attribution-NoDerivatives 4.0.",
    ):
        bad_xml = (
            f'<article><front><article-meta><title-group><article-title>Lic</article-title></title-group>'
            f'<permissions><license><license-p>{bad_lic}</license-p></license></permissions>'
            f'</article-meta></front><body><sec><title>Results</title><p>Text.</p></sec></body></article>'
        ).encode("utf-8")
        lic_res = parse_pmc_xml_bytes("PMC_LIC_BAD", bad_xml)["license"]
        assert lic_res["is_strict_cc_by"] is False, f"Restricted license bypassed CC-BY quarantine: {bad_lic!r} -> {lic_res}"
    # Verify standalone <sub-article> without a main <article> fails closed (Round-5 P2-6)
    standalone_sub = (
        b'<sub-article><front-stub><article-id pub-id-type="pmc">9999999</article-id>'
        b'<permissions><license><license-p>CC BY 4.0</license-p></license></permissions></front-stub>'
        b'<body><sec><title>Results</title><p>Text.</p></sec></body></sub-article>'
    )
    try:
        parse_pmc_xml_bytes("PMC9999999", standalone_sub)
        raise AssertionError("Standalone <sub-article> should have raised JATS_MISSING_MAIN_ARTICLE!")
    except ValueError as exc:
        assert "JATS_MISSING_MAIN_ARTICLE" in str(exc)
    good_xml = (
        b'<article><front><article-meta><article-id pub-id-type="pmc">9999999</article-id><title-group><article-title>Lic</article-title></title-group>'
        b'<permissions><license><license-p>Open access under CC BY 4.0.</license-p></license></permissions>'
        b'</article-meta></front><body><sec><title>Results</title><p>Text.</p></sec></body></article>'
    )
    assert parse_pmc_xml_bytes("PMC9999999", good_xml)["license"]["is_strict_cc_by"] is True
    # Verify OAI-PMH GetRecord and ListRecords wrappers work cleanly (Round-6 P2-7)
    for oai_wrap in (
        b'<OAI-PMH><GetRecord><record><metadata>' + good_xml + b'</metadata></record></GetRecord></OAI-PMH>',
        b'<OAI-PMH><ListRecords><record><metadata>' + good_xml + b'</metadata></record></ListRecords></OAI-PMH>',
    ):
        oai_parsed = parse_pmc_xml_bytes("PMC9999999", oai_wrap)
        assert oai_parsed["xml_declared_pmcid"] == "PMC9999999" and oai_parsed["license"]["is_strict_cc_by"] is True
    # Verify JATS <article-id> PMCID mismatch raises ValueError (P1-8)
    try:
        parse_pmc_xml_bytes("PMC1111111", good_xml)
        raise AssertionError("JATS_PMCID_MISMATCH failed to raise!")
    except ValueError as exc:
        assert "JATS_PMCID_MISMATCH" in str(exc)
    # Verify nested <sub-article> PMCID is NEVER mistaken for the main article's PMCID (Round-4 P1-8)
    sub_art_xml = (
        b'<article><front><article-meta><title-group><article-title>Main Without ID</article-title></title-group>'
        b'<permissions><license><license-p>CC BY 4.0</license-p></license></permissions></article-meta></front>'
        b'<body><sec><title>Results</title><p>Main body.</p></sec></body>'
        b'<sub-article><front-stub><article-id pub-id-type="pmc">9999999</article-id></front-stub></sub-article></article>'
    )
    assert parse_pmc_xml_bytes("PMC9999999", sub_art_xml)["xml_declared_pmcid"] is None, "Nested sub-article PMCID leaked!"

    # Verify missing table cell occupancy (P2-2): Headache only under Treated; Placebo at 12 weeks only on Nausea row -> pred=0!
    missing_cell_xml = b"""<article><front><article-meta><title-group><article-title>Occ</article-title></title-group>
    <permissions><license><license-p>CC BY 4.0</license-p></license></permissions></article-meta></front>
    <body><sec><title>Results</title><p>Events in <xref ref-type="table" rid="t1">Table 1</xref>.</p>
    <table-wrap id="t1"><label>Table 1</label><caption><title>Adverse events</title></caption>
    <table><thead><tr><th>Event</th><th>Treated at 24 weeks</th><th>Placebo at 12 weeks</th></tr></thead>
    <tbody>
      <tr><td>Headache</td><td>4 (3%)</td></tr>
      <tr><td>Nausea</td><td>1 (1%)</td><td>7 (6%)</td></tr>
    </tbody></table></table-wrap></sec></body></article>"""
    p_occ = parse_pmc_xml_bytes("PMC_OCC", missing_cell_xml)
    t_occ = next(u for u in p_occ["units"] if u["kind"] == "table")
    q_headache = parse_query_role_contract("Which table reports headache for placebo at 12 weeks?")
    assert evaluate_h_rel_apriori(q_headache, extract_candidate_role_tuples(t_occ))["pred"] == 0, "Missing cell leaked positive prediction!"

    # Verify rowspan="33" is honored across all 33 rows without capping at 32 (P2-3)!
    rows_33 = "".join(
        f'<tr>{"<td rowspan=\"33\">Placebo</td>" if i == 0 else ""}<td>Row{i}</td></tr>'
        for i in range(33)
    )
    rs33_xml = (
        f'<article><front><article-meta><title-group><article-title>RS33</article-title></title-group>'
        f'<permissions><license><license-p>CC BY 4.0</license-p></license></permissions></article-meta></front>'
        f'<body><sec><title>Results</title><p>Data <xref ref-type="table" rid="t1">Table 1</xref>.</p>'
        f'<table-wrap id="t1"><label>Table 1</label><caption><title>Long table</title></caption>'
        f'<table><thead><tr><th>Arm</th><th>Metric</th></tr></thead><tbody>{rows_33}</tbody></table>'
        f'</table-wrap></sec></body></article>'
    ).encode("utf-8")
    p_rs33 = parse_pmc_xml_bytes("PMC_RS33", rs33_xml)
    t_rs33 = next(u for u in p_rs33["units"] if u["kind"] == "table")
    last_row_cells = {c["header"]: c["value"] for c in t_rs33["table_zones"]["body_rows"][-1]["cells"]}
    assert last_row_cells == {"Arm": "Placebo", "Metric": "Row32"}, f"rowspan=33 shifted column 33: {last_row_cells}"

    # Verify clinical comparison operators (<65 vs >65) stay distinct even on long captions with identical bodies (Round-4 P2-4)!
    op_xml = b"""<article><front><article-meta><title-group><article-title>Age Ops</article-title></title-group>
    <permissions><license><license-p>CC BY 4.0</license-p></license></permissions></article-meta></front>
    <body><sec><title>Results</title>
    <p>Adverse events stratified for participants with age &lt;65 years are reported in <xref ref-type="table" rid="t1">Table 1</xref>.</p>
    <table-wrap id="t1"><label>Table 1</label><caption><title>Summary of treatment-emergent adverse events across all enrolled clinical trial participants stratified by subgroup age &lt;65 years during follow-up</title></caption>
    <table><thead><tr><th>Event</th><th>Count</th></tr></thead><tbody><tr><td>Headache</td><td>5</td></tr><tr><td>Nausea</td><td>3</td></tr><tr><td>Fatigue</td><td>2</td></tr></tbody></table></table-wrap>
    <table-wrap id="t2"><label>Table 2</label><caption><title>Summary of treatment-emergent adverse events across all enrolled clinical trial participants stratified by subgroup age &gt;65 years during follow-up</title></caption>
    <table><thead><tr><th>Event</th><th>Count</th></tr></thead><tbody><tr><td>Headache</td><td>5</td></tr><tr><td>Nausea</td><td>3</td></tr><tr><td>Fatigue</td><td>2</td></tr></tbody></table></table-wrap>
    </sec></body></article>"""
    p_op = parse_pmc_xml_bytes("PMC_OPS", op_xml)
    sel_op = select_first_recoverable_results_anchor(p_op)
    assert sel_op["status"] == "decidable", f"Clinical operators <65 vs >65 falsely collapsed as ambiguous: {sel_op}"

    # Round-6 P2-6a: Shared caption_body listing BOTH strata ('Prespecified age strata: <65 and >65 years')
    # must NOT erase distinct titles in EITHER select_first_recoverable_results_anchor OR collect_all_recoverable_results_anchors!
    op_shared_body_xml = b"""<article><front><article-meta><title-group><article-title>Age Ops Shared Body</article-title></title-group>
    <permissions><license><license-p>CC BY 4.0</license-p></license></permissions></article-meta></front>
    <body><sec><title>Results</title>
    <p>Adverse events stratified for participants with age &lt;65 years are reported in <xref ref-type="table" rid="t1">Table 1</xref>.</p>
    <table-wrap id="t1"><label>Table 1</label><caption><title>Summary of treatment-emergent adverse events across all enrolled clinical trial participants stratified by subgroup age &lt;65 years during follow-up</title><p>Prespecified age strata: &lt;65 and &gt;65 years.</p></caption>
    <table><thead><tr><th>Event</th><th>Count</th></tr></thead><tbody><tr><td>Headache</td><td>5</td></tr><tr><td>Nausea</td><td>3</td></tr><tr><td>Fatigue</td><td>2</td></tr></tbody></table></table-wrap>
    <table-wrap id="t2"><label>Table 2</label><caption><title>Summary of treatment-emergent adverse events across all enrolled clinical trial participants stratified by subgroup age &gt;65 years during follow-up</title><p>Prespecified age strata: &lt;65 and &gt;65 years.</p></caption>
    <table><thead><tr><th>Event</th><th>Count</th></tr></thead><tbody><tr><td>Headache</td><td>5</td></tr><tr><td>Nausea</td><td>3</td></tr><tr><td>Fatigue</td><td>2</td></tr></tbody></table></table-wrap>
    </sec></body></article>"""
    p_opsb = parse_pmc_xml_bytes("PMC_OPSB", op_shared_body_xml)
    assert select_first_recoverable_results_anchor(p_opsb)["status"] == "decidable"
    assert len(collect_all_recoverable_results_anchors(p_opsb)) == 1

    # Round-6 P2-6b: Changing ONLY a caption_body significance threshold (p < 0.05 vs p < 0.01)
    # must NOT make an unqualified falls anchor decidable!
    pval_only_xml = b"""<article><front><article-meta><title-group><article-title>Pval Only</article-title></title-group>
    <permissions><license><license-p>CC BY 4.0</license-p></license></permissions></article-meta></front>
    <body><sec><title>Results</title>
    <p>Falls occurred across the trial arms during follow-up as summarized in <xref ref-type="table" rid="t1">Table 1</xref>.</p>
    <table-wrap id="t1"><label>Table 1</label><caption><title>Summary of falls across randomized clinical trial arms during follow-up</title><p>Statistical significance was defined as p &lt; 0.05.</p></caption>
    <table><thead><tr><th>Event</th><th>Count</th></tr></thead><tbody><tr><td>Falls</td><td>12</td></tr><tr><td>Fractures</td><td>3</td></tr><tr><td>Hospitalizations</td><td>2</td></tr></tbody></table></table-wrap>
    <table-wrap id="t2"><label>Table 2</label><caption><title>Summary of falls across randomized clinical trial arms during follow-up</title><p>Statistical significance was defined as p &lt; 0.01.</p></caption>
    <table><thead><tr><th>Event</th><th>Count</th></tr></thead><tbody><tr><td>Falls</td><td>12</td></tr><tr><td>Fractures</td><td>3</td></tr><tr><td>Hospitalizations</td><td>2</td></tr></tbody></table></table-wrap>
    </sec></body></article>"""
    p_pval = parse_pmc_xml_bytes("PMC_PVAL", pval_only_xml)
    assert select_first_recoverable_results_anchor(p_pval)["status"] != "decidable", "p < 0.05 vs p < 0.01 falsely made unqualified falls anchor decidable!"
    assert len(collect_all_recoverable_results_anchors(p_pval)) == 0

    # Round-5 P2-5 regression: distinct age cutoff in caption_body when anchor mentions age <65 MUST remain decidable!
    body_age_xml = b"""<article><front><article-meta><title-group><article-title>Body Age</article-title></title-group>
    <permissions><license><license-p>CC BY 4.0</license-p></license></permissions></article-meta></front>
    <body><sec><title>Results</title>
    <p>Falls in older trial participants stratified by age &lt;65 years are summarized in <xref ref-type="table" rid="t1">Table 1</xref>.</p>
    <table-wrap id="t1"><label>Table 1</label><caption><title>Summary of falls across randomized clinical trial arms during follow-up</title><p>Subgroup analysis for participants with age &lt;65 years.</p></caption>
    <table><thead><tr><th>Event</th><th>Count</th></tr></thead><tbody><tr><td>Falls</td><td>12</td></tr><tr><td>Fractures</td><td>3</td></tr><tr><td>Hospitalizations</td><td>2</td></tr></tbody></table></table-wrap>
    <table-wrap id="t2"><label>Table 2</label><caption><title>Summary of falls across randomized clinical trial arms during follow-up</title><p>Subgroup analysis for participants with age &gt;65 years.</p></caption>
    <table><thead><tr><th>Event</th><th>Count</th></tr></thead><tbody><tr><td>Falls</td><td>12</td></tr><tr><td>Fractures</td><td>3</td></tr><tr><td>Hospitalizations</td><td>2</td></tr></tbody></table></table-wrap>
    </sec></body></article>"""
    p_body_age = parse_pmc_xml_bytes("PMC_BODY_AGE", body_age_xml)
    assert select_first_recoverable_results_anchor(p_body_age)["status"] == "decidable"
    assert len(collect_all_recoverable_results_anchors(p_body_age)) == 1

    # Verify Astra's identical-distractor AND trailing-period near-duplicate decidability probes on PMC11356300 (S1)
    pmc11356300_xml = pathlib.Path("/Users/yurui/Desktop/phd-compositional-evidence/wing2-pmc/dev50/raw_xml/PMC11356300.xml")
    if pmc11356300_xml.exists():
        import copy
        p_real = parse_pmc_xml_bytes("PMC11356300", pmc11356300_xml.read_bytes())
        sel_real = select_first_recoverable_results_anchor(p_real)
        assert sel_real["status"] == "decidable"
        tgt_uid = sel_real["target_uids"][0]
        p_dup = copy.deepcopy(p_real)
        tgt_copy = copy.deepcopy(next(u for u in p_dup["units"] if u["uid"] == tgt_uid))
        tgt_copy["uid"] = "T999"
        p_dup["units"].append(tgt_copy)
        sel_dup = select_first_recoverable_results_anchor(p_dup)
        assert sel_dup["selected_anchor_uid"] != sel_real["selected_anchor_uid"], (
            f"Identical distractor was NOT flagged ambiguous: {sel_dup}"
        )
        assert any(r["reason"] == "ambiguous_indistinguishable_distractor_U_mask" for r in sel_dup["rejected_candidates"])

        # Astra's trailing-period probe on cloned caption_title: MUST STILL be rejected as ambiguous!
        p_dup_dot = copy.deepcopy(p_real)
        tgt_dot = copy.deepcopy(next(u for u in p_dup_dot["units"] if u["uid"] == tgt_uid))
        tgt_dot["uid"] = "T998"
        tgt_dot["table_zones"]["caption_title"] = tgt_dot["table_zones"]["caption_title"].rstrip(".") + "."
        tgt_dot["masked_text"] = tgt_dot["masked_text"] + " ."
        p_dup_dot["units"].append(tgt_dot)
        sel_dot = select_first_recoverable_results_anchor(p_dup_dot)
        assert sel_dot["selected_anchor_uid"] != sel_real["selected_anchor_uid"], (
            f"Trailing-period cloned distractor bypassed ambiguity check: {sel_dot}"
        )
        assert any(r["reason"] == "ambiguous_indistinguishable_distractor_U_mask" for r in sel_dot["rejected_candidates"])

    # Also verify contrast-free PMC-04 query (NO "as distinct from..." clause!) STILL uniquely selects T025
    # and rejects T027 because T027 only mentions "video quality" inside table_foot (is_primary=False)!
    query_no_contrast = "Which Bayesian model table profiles perceived overall video quality across rater groups?"
    q_nc = parse_query_role_contract(query_no_contrast)
    preds_nc = {t["uid"]: evaluate_h_rel_apriori(q_nc, extract_candidate_role_tuples(t)) for t in tables}
    assert preds_nc[quality_tables[0]]["pred"] == 1, f"Contrast-free PMC-04 failed on T025: {preds_nc}"
    assert preds_nc[utility_tables[0]]["pred"] == 0, f"Contrast-free PMC-04 leaked footnote on T027: {preds_nc}"
    assert sum(p["pred"] for p in preds_nc.values()) == 1, f"Contrast-free PMC-04 not unique: {preds_nc}"

    print("=== PMC-04 + CROSS-COLUMN h_Rel + IDENTICAL-DISTRACTOR + FULL-STREAM ZERO-LEAK REGRESSION PASSED ===")
    print("  Query contract:", json.dumps(q_contract, ensure_ascii=False))
    for uid, p in preds.items():
        print(f"  {uid}: pred={p['pred']} ({p['reason']}) | title={p['caption_title']!r}")


if __name__ == "__main__":
    run_pmc04_regression_test()
