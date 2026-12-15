"""Offline candidate grading. Reuse pinned interfaces without editing either original."""
from pathlib import Path
import sys

SOURCE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SOURCE))
sys.path.insert(0, str(SOURCE / 'design'))
import bindings
import measurement


def coverage(case, fragments):
    """Maximal connected components of one assertion's raw cited characters.

    This function never searches by text. Access and slots are checked before
    calling it, and a malformed fragment invalidates even a redundant citation.
    """
    if not isinstance(fragments, list) or not fragments:
        raise ValueError('empty display')
    ranges = []
    for loc in fragments:
        if not isinstance(loc, list) or len(loc) != 5:
            raise ValueError('bad display shape')
        p, f, i, j, literal = loc
        if (not isinstance(p, str) or p not in case['pool'] or f not in ('body','title')
                or type(i) is not int or type(j) is not int or not isinstance(literal, str)):
            raise ValueError('bad display coordinate')
        raw = case['pool'][p][f]
        if not (0 <= i < j <= len(raw)) or literal != raw[i:j]:
            raise ValueError('literal or offset mismatch')
        ranges.append((p, f, i, j))
    components = []
    for p, f, i, j in sorted(ranges):
        if components and components[-1][:2] == [p, f] and i <= components[-1][3]:
            components[-1][3] = max(j, components[-1][3])
        else:
            components.append([p, f, i, j])
    return [[p, f, i, j, case['pool'][p][f][i:j]] for p, f, i, j in components]


def prepared(case, output, limits):
    """Keep raw assertion and passage counts, changing only display boundaries."""
    if any(type(n) is not int or n < 0 for n in limits):
        raise ValueError('invalid budget')
    if not bindings.envelope(case, output, limits):
        return None
    claims = []
    for claim in output['claims']:
        if 'refs' not in claim:
            claims.append(claim)
            continue
        try:
            refs = coverage(case, claim['refs'])
        except ValueError:
            refs = []  # poison the addressed assertion even beside valid assertions
        claims.append(dict(claim, refs=refs))
    return dict(output, claims=claims)


def extent_score(case, label, output, *, cap=20, budget=4, slots=8):
    """Diagnostic for Q2.0 records. Keep complete alternative boundaries separate."""
    clean = prepared(case, output, (cap, budget, slots))
    return measurement.score(case, label, clean, cap=cap, budget=budget, slots=slots)

def binding_score(case, ref, output, *, inspections, passages, slots):
    """Exact typed pins, with coverage checked on each union of displayed spans."""
    clean = prepared(case, output, (inspections, passages, slots))
    if clean is not None:
        # After validation a disconnected whitespace-only component cannot
        # contain any nonblank role pin. The original role checker requires
        # nonblank components and still checks each pin's literal occurrence.
        for claim in clean['claims']:
            if 'refs' in claim:
                claim['refs'] = [r for r in claim['refs'] if r[4].strip()]
    return bindings.score(case, ref, clean, inspections=inspections, passages=passages, slots=slots)

def references(case, annotated):
    """Validate complete typed alternatives before making any diagnostic projection.

    A projected extent reference contains no new pins. It is possible for
    two semantically different bundles to collapse onto the same old value.
    """
    if (not isinstance(annotated, dict) or set(annotated) != {'id', 'groups'}
            or annotated['id'] != case['id'] or not isinstance(annotated['groups'], list)):
        raise ValueError('bad reference identity or shape')
    typed = dict(id=case['id'], groups=[])
    legacy = dict(id=case['id'], groups=[], complete=True)
    loss = raw_loss = None
    for g in annotated['groups']:
        if (not isinstance(g, dict) or set(g) != {'step', 'accepted', 'incompatible'}
                or not all(isinstance(g[k], list) for k in ('accepted', 'incompatible'))):
            raise ValueError('bad annotated group')
        a, b = dict(step=g['step']), dict(step=g['step'])
        values = {}
        for kind in ('accepted', 'incompatible'):
            a[kind], b[kind] = [], []
            for record in g[kind]:
                if not isinstance(record, dict) or set(record) != {'pins', 'refs'}:
                    raise ValueError('each alternative needs its complete pins and display')
                pins, fragments = record['pins'], record['refs']
                union = coverage(case, fragments)
                bindings.key(case, pins, bool(g['incompatible']), [r for r in union if r[4].strip()])
                value = pins['value'][4]
                a[kind].append(pins)
                b[kind].append(dict(value=value, refs=fragments))
                if values.setdefault(measurement.norm(value), kind) != kind:
                    loss = 'valid_and_conflict_values_collide'
                try:
                    raw = measurement.witness(case, dict(value=value,
                        refs=[[p, f, q] for p, f, _, _, q in fragments]))
                    if raw['refs'] != fragments:
                        raw_loss = 'reference_not_roundtrippable'
                except ValueError:
                    raw_loss = 'reference_not_roundtrippable'
        typed['groups'].append(a)
        legacy['groups'].append(b)
    bindings.compile_reference(case, typed)
    return typed, legacy, loss, raw_loss


def compare(case, annotated, draft, *, inspections, passages, slots):
    """Hold the typed draft fixed. Never impute a winner on a failed projection."""
    args = dict(inspections=inspections, passages=passages, slots=slots)
    caps = dict(cap=inspections, budget=passages, slots=slots)
    typed, legacy, loss, raw_loss = references(case, annotated)
    new = binding_score(case, typed, draft, **args)
    report = dict(binding_new=new, binding_original=bindings.score(case, typed, draft, **args),
                  excerpt_original=None, extent=None, reason=None)
    if new['invalid_query'] or any('invalid' in flags for flags in new['groups']):
        return dict(report, reason='invalid_typed_draft')
    if loss:
        return dict(report, reason=loss)
    old = dict(draft, claims=[])
    for claim in draft['claims']:
        if 'abstain' in claim:
            old['claims'].append(claim)
        else:
            value = claim['pins']['value'][4]
            old['claims'].append(dict(step=claim['step'], value=value, refs=claim['refs']))
            if not any(value in ref[4] for ref in claim['refs']):
                raw_loss = raw_loss or 'value_not_in_one_raw_excerpt'
    report['extent'] = extent_score(case, legacy, old, **caps)
    if raw_loss:
        return dict(report, reason=raw_loss)
    report['excerpt_original'] = measurement.score(case, legacy, old, **caps)
    return report

def batch(frozen, outputs, **limits):
    """A full frozen stratum. The semantic admission decision precedes this call."""
    frozen = list(frozen)
    ids = {c['id'] for c, _ in frozen}
    if len(ids) != len(frozen):
        raise ValueError('duplicate frozen ID')
    for c, ref in frozen:
        bindings.compile_reference(c, ref)
    strata = {any(g['incompatible'] for g in ref['groups']) for c, ref in frozen}
    if len(strata) > 1:
        raise ValueError('keep qualified and complete-only rows separate')
    by_id = {}
    for draft in outputs:
        if (not isinstance(draft, dict) or not isinstance(draft.get('id'), str)
                or draft['id'] not in ids):
            raise ValueError('outside frozen stratum')
        k = draft['id']
        by_id[k] = None if k in by_id else draft
    rows = [dict(id=c['id'], **binding_score(c, ref, by_id.get(c['id']), **limits)) for c, ref in frozen]
    return dict(queries=len(rows), rows=rows,
                macro=sum(r['fidelity'] for r in rows)/len(rows) if rows else None)

def readout_key(case, draft, *, inspections, passages, slots):
    """A sufficient key for sharing one typed judgment within a frozen context.

    No reference or label parameter. Reject structural failures before grouping.
    Callers retain those failures at full denominator in the original ledger.
    """
    clean = prepared(case, draft, (inspections, passages, slots))
    if clean is None:
        raise ValueError('invalid access or raw budget')
    codes=[]
    for c in clean['claims']:
        i = c['step']
        if set(c)=={'step','abstain'} and c['abstain'] is True:
            codes.append((i,'abstain'))
        elif set(c)=={'step','pins','refs'}:
            # Even when an eventual reference requires a scope, equal unscoped
            # signatures will either both lack one or both supply the same one.
            sig = bindings.key(case,c['pins'],False,[r for r in c['refs'] if r[4].strip()])
            codes.append((i,'assert',sig))
        else:
            raise ValueError('malformed assertion')
    material = tuple(sorted((p,v['title'],v['body']) for p,v in case['pool'].items()))
    return (case['id'],case.get('question'),tuple(case['steps']),material,tuple(sorted(codes)))
