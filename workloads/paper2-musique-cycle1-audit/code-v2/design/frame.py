"""Aggregate metadata only. No sampling, labelling, distribution or scoring."""
from collections import Counter, defaultdict
import json
from pathlib import Path
import re
from statistics import mean, median
import sys

CUE = re.compile(r"\b(?:before|after|during|until|since|between|as of|at the time|formerly|former|current|then|1\d{3}|20\d{2}|\d{1,2}(?:st|nd|rd|th)|first|second|third|last|earliest|latest|highest|lowest|largest|smallest|most|least|next|previous|president|mayor|governor|capital|county|state|province|district|region|administrative|territorial)\b", re.I)


def classify(question, steps):
    return "cue" if any(CUE.search(t) for t in (question, *steps)) else "other"


def components(groups, previous):
    parent = {q: q for q in groups}

    def root(q):
        while q != parent[q]:
            parent[q] = parent[parent[q]]
            q = parent[q]
        return q

    first, counts = {}, Counter()
    for q, items in groups.items():
        for item in set(items):
            counts[item] += 1
            parent[root(q)] = root(first.setdefault(item, q))
    sizes = Counter(root(q) for q in groups)
    return dict(component_sizes=dict(Counter(sizes.values())),
                largest=max(sizes.values(), default=0), components=len(sizes),
                sharing_questions=sum(v for v in sizes.values() if v > 1),
                touch_prior=sum(bool(set(v) & previous) for v in groups.values()),
                features=len(counts), shared_features=sum(c > 1 for c in counts.values()))


def overlap_bound(pools):
    """Saturation-degree coloring and independent lower certificate via one shared source."""
    from itertools import combinations
    occurrence = defaultdict(set)
    for q, pool in pools.items():
        for f in pool:
            occurrence[f].add(q)
    neighbors = {q: set() for q in pools}
    for touched in occurrence.values():
        for i, j in combinations(touched, 2):
            neighbors[i].add(j)
            neighbors[j].add(i)
    nodes, colors = sorted(pools), {}
    avoid = {i: set() for i in nodes}
    while len(colors) < len(nodes):
        v = max((i for i in nodes if i not in colors),
                key=lambda i: (len(avoid[i]), len(neighbors[i])))
        c = next(i for i in range(len(nodes)) if i not in avoid[v])
        colors[v] = c
        for u in neighbors[v]:
            avoid[u].add(c)
    # A different pass verifies that no feature is used twice in a color.
    if any(len({colors[q] for q in s}) != len(s) for s in occurrence.values()):
        raise ValueError("source collision inside a color")
    n_comp = components(pools, set())["components"]
    return dict(size=len(nodes), edges=sum(map(len, neighbors.values()))//2,
                max_occurrence=max(map(len, occurrence.values())),
                max_neighbors=max(map(len, neighbors.values())),
                color_count=len(set(colors.values())),
                colors=sorted(Counter(colors.values()).values(), reverse=True),
                mean_inverse_closed_degree=mean(1/(1+len(neighbors[i])) for i in nodes),
                cycle_rank=sum(map(len, occurrence.values()))-len(nodes)-len(occurrence)+n_comp)


def describe(twins, old, pilot):
    if not old.isdisjoint(pilot) or not (old | pilot) <= twins.keys():
        raise ValueError("invalid historical frame")
    for contexts in twins.values():
        if len(contexts) != 2 or contexts[0]["steps"] != contexts[1]["steps"]:
            raise ValueError("unpaired or changed decomposition")

    def subs(q):
        return {i for i, _ in twins[q][0]["steps"]}

    def passages(q):
        return {k for side in twins[q] for k in side["sources"]}

    excluded = old | pilot
    prior_steps = {x for q in excluded for x in subs(q)}
    prior_texts = {x for q in excluded for x in passages(q)}
    frame = [q for q in twins if q not in excluded and not (subs(q) & prior_steps)]
    steps = {q: subs(q) for q in frame}
    sources = {q: passages(q) for q in frame}
    labels = {q: classify(q, [s for _, s in twins[q][0]["steps"]]) for q in frame}
    words = [sum(len(body.split()) for _, body in side["sources"])
             for q in frame for side in twins[q]]
    contexts = {(q, j): set(pool) for q in frame
                for j, pool in enumerate(sorted(sorted(s["sources"]) for s in twins[q]))}
    if sum(map(len, contexts.values())) != sum(len(s["sources"]) for q in frame for s in twins[q]):
        raise ValueError("repeated source in one context")
    return dict(pairs=len(frame), contexts=len(words),
                question_graph=overlap_bound(sources), context_graph=overlap_bound(contexts),
                paragraphs_per_context=dict(Counter(len(side["sources"])
                                  for q in frame for side in twins[q])),
                hops=dict(Counter(len(twins[q][0]["steps"]) for q in frame)),
                strata=dict(Counter(labels.values())),
                stratum_counts={label: dict(hops=dict(Counter(len(twins[q][0]["steps"])
                     for q in frame if labels[q] == label)),
                     touch_prior=sum(bool(sources[q] & prior_texts)
                                     for q in frame if labels[q] == label))
                     for label in sorted(set(labels.values()))},
                body_words=dict(mean=round(mean(words), 3), median=median(words), maximum=max(words)),
                subquestion=components(steps, prior_steps),
                source=components(sources, prior_texts),
                both=components({q: steps[q] | sources[q] for q in frame},
                                prior_steps | prior_texts))


def metadata():
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    import sample
    seen = json.loads(sample.pinned(sample.OLD, sample.OLDHASH))
    prior_ids = {row["case_uid"] for row in seen}
    twins, matched, old = defaultdict(list), set(), set()
    for line in sample.pinned(sample.Q, sample.QHASH).splitlines():
        row = json.loads(line)
        q = row["question"].strip().lower()
        # ID used for opaque historical exclusion only. No source, side or ID in output.
        if row["case_uid"] in prior_ids:
            old.add(q)
            matched.add(row["case_uid"])
        twins[q].append(dict(steps=tuple((x["id"], x["question"]) for x in row["sub_questions"]),
                             sources=tuple((x["title"], x["paragraph_text"]) for x in row["paragraphs"])))
    if matched != prior_ids:
        raise ValueError("historical exclusion mismatch")
    prior = {i for q in old for r in twins[q] for i, _ in r["steps"]}
    first = [q for q in twins if q not in old
             and all(i not in prior for r in twins[q] for i, _ in r["steps"])]
    pilot = set(sorted(first, key=lambda q: sample.h("pair", q))[:24])
    report = describe(twins, old, pilot)
    # Cross-check the reconstruction with the saved algorithm, not new human submissions.
    if {r["question"].strip().lower() for r in sample.prepare()[0].values()} != pilot:
        raise ValueError("previously studied questions changed")
    report.update(corpus_sha256=sample.QHASH, old_sha256=sample.OLDHASH,
                  cue_expression=CUE.pattern, cue_case_insensitive=True,
                  earlier=dict(pair_count=len(twins), old=len(old), after_old=len(first),
                               model_pilot=len(pilot),
                               newly_excluded_by_shared_steps=len(first)-len(pilot)-report["pairs"]))
    return report


if __name__ == "__main__":
    print(json.dumps(metadata(), indent=2, sort_keys=True))
