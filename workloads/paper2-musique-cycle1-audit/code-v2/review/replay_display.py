"""Post-lock display stress test, original model drafts and Q2.0 grader only."""
import json
from locked import HERE, digest, require, sources, pack
from presentation import NAMES, extra_width, survives, variants, combine
from measurement import score
from analysis_q2 import load_submissions, assertions, as_submission, tag


def evaluate(case, label, prepared, plans):
    def checks(draft):
        out = score(case, label, draft)
        require(not out["invalid_query"], "fixture outside original envelope")
        return [g == ["accepted"] for g in out["groups"]]
    orig, split = prepared["original"], prepared["split"]
    ok = {key:checks(val) for key,val in prepared.items()}
    widths = []
    for i, group in enumerate(label["groups"]):
        claim = orig["claims"][i]
        expected = survives(claim, split["claims"][i], plans[i], group)
        require(expected==ok["split"][i], "split certificate mismatch")
        dist = extra_width(claim,group)
        widths.append(dist)
        for key in NAMES:
            if key in ("split","duplicate"):
                continue
            pad = (0 if key=="original" else float("inf") if key=="whole" else int(key.split("_")[1]))
            require(ok[key][i] == (dist is not None and dist<=pad), "padding certificate mismatch")
    require(ok["original"]==ok["duplicate"]==checks(combine(case,split,plans)), "failed negative control")
    require(all(not b or a for a,b in zip(ok["original"],ok["split"])), "split improved containment")
    return {"ok":ok,"min_extra_characters_per_end":widths}


def summarize(rows):
    def counts(name):
        return [sum(sum(r["ok"][name]) for r in rows),sum(all(r["ok"][name]) for r in rows)]
    def sets(filtered):
        return {"pairs":len({r["pair"] for r in filtered}),"contexts":len({r["row"] for r in filtered}),
                "directions":len(filtered)}
    exposed = [r for r in rows if any(r["split_ref_counts"])]
    losses = [r for r in rows if r["ok"]["original"] != r["ok"]["split"]]
    changed = [r for r in losses if all(r["ok"]["original"])]
    return sets(rows) | {"groups":sum(len(r["ok"]["original"]) for r in rows),
            "success":{k:counts(k) for k in NAMES},
            "splittable_groups":sum(n>0 for r in rows for n in r["split_ref_counts"]),
            "splittable_original_hits":sum(bool(n and a) for r in rows for a,n in
                                           zip(r["ok"]["original"],r["split_ref_counts"])),
            "splittable_refs":sum(sum(r["split_ref_counts"]) for r in rows),
            "all_refs":sum(r["all_refs"] for r in rows),
            "body_refs":sum(r["body_refs"] for r in rows),
            "splittable":sets(exposed),"at_least_one_lost_group":sets(losses),
            "whole_pass_lost":sets(changed),
            "whole_pass_gained_with_full_fields":sets([r for r in rows if all(r["ok"]["whole"])
                                                      and not all(r["ok"]["original"])])}


def replay():
    sources()
    data, links, _, pairs, _ = load_submissions()
    prior = (HERE/"results/cross-readers.json").read_bytes()
    require(digest(prior)=="253a6979deaf2b27cd28f4a622ffbe478a80576819de1c64e7ea1c24737b2435",
            "old score output changed")
    baseline = {(r["row"],r["direction"]):r["fidelity"] for r in json.loads(prior)["rows"]}
    names = ("neither_Q","one_Q","both_Q")
    records = []
    for u, labels in sorted(pairs.items(),key=lambda kv:tag(links,kv[0])):
        if not all(row["complete"] for row in labels):
            continue
        case, row = data[u], tag(links,u)
        category = names[sum(r["qualified"] for r in labels)]
        for i, reader in enumerate(labels):
            draft = as_submission(case,assertions(reader))
            prepared, plans = variants(case,draft)
            refs = [v for c in draft["claims"] for v in c["refs"]]
            info = {"row":row,"pair":links[u]["pair"],"category":category,
                    "display_digest":digest(pack(prepared).encode()),
                    "split_ref_counts":[ns.count(2) for ns in plans],"all_refs":len(refs),
                    "body_refs":sum(r[1]=="body" for r in refs)}
            for mode, j in (("cross",1-i), ("self",i)):
                direction = ("first","second")[i] + "_to_" + ("first","second")[j]
                obs = evaluate(case,labels[j],prepared,plans)
                if mode=="cross":
                    x = obs["ok"]["original"]
                    require(sum(x)/len(x)==baseline.pop((row,direction)), "historical score mismatch")
                records.append(info | {"analysis":mode,"direction":direction} | obs)
    require(not baseline, "missing rows")
    result = {"scope":"Prior development model pilot. Diagnostic only. No human or selector data.",
              "old_score_sha256":digest(prior), "all_contexts":len(data),
              "paired_questions":len({v["pair"] for v in links.values()}),
              "not_jointly_complete":sum(not (a["complete"] and b["complete"]) for a,b in pairs.values()),
              "success_columns":["passing_groups","all_groups_pass_directions"],"records":records}
    for mode in ("cross","self"):
        result[mode] = {name:summarize([r for r in records if r["analysis"]==mode and
                                        (name=="all" or r["category"]==name)]) for name in ("all",*names)}
    return result


if __name__ == "__main__":
    print(json.dumps(replay(), ensure_ascii=False, indent=2, sort_keys=True))
