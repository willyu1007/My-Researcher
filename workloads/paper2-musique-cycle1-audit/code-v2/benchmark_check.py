"""One-way post-review check only. Never import into the reader, sampler or scorer."""
import json
from math import ceil,sqrt
from statistics import NormalDist
from analysis_q2 import HERE,load_submissions,verify,advisory,pack,preaudit,tag
from sample import W,pinned,prepare

PROXY_HASH="a967ec654cdb50933243297372a83dd2eff48ac3a6b6376e8f125b9b3feb2461"
MANIFEST_HASH="1c6b557f03b0e6b8f077313e62f33bd545c926568d0abdc98db70b1e6a5e6d29"
REVIEW_HASH="f141523bcbea438b9ff8a3352cfb5f6e246a9e1db5e726e761abe5ab0272991d"


def locked():
    verify("protocol/review-lock.sha256",REVIEW_HASH)
    data,key,notes,paired,counts=load_submissions()
    reviewed=json.loads((HERE/"results/source-review.json").read_text())
    if reviewed!=advisory(data,key,paired):
        raise ValueError("source review diverged")
    return key,reviewed


def diagnostic():
    key,reviewed=locked()
    proxy=json.loads(pinned(W/"data/corpus/support_label_proxy_reference.json",PROXY_HASH))
    bits={u:proxy[v["key"]]["musique_answerable"] for u,v in key.items()}
    if not all(type(v)==bool for v in bits.values()):
        raise ValueError("untyped proxy")
    pairs={}
    for u in sorted(key,key=lambda u:tag(key,u)):
        pairs.setdefault(key[u]["pair"],[]).append(u)
    if not all(len(us)==2 and sum(bits[u] for u in us)==1 for us in pairs.values()):
        raise ValueError("contexts do not form reference pairs")
    def hit(u):
        return bits[u]==reviewed[u]["complete"]
    return {"target":"C sufficiency diagnostic only, not Q, official joint score, annotation truth or a selector test",
            "rows":len(key),"pairs":len(pairs),"reference_positive":sum(bits.values()),
            "reference_negative":sum(not v for v in bits.values()),
            "complete_on_reference_positive":sum(bits[u] and hit(u) for u in key),
            "incomplete_on_reference_negative":sum(not bits[u] and hit(u) for u in key),
            "both_sides_classified":sum(all(hit(u) for u in us) for us in pairs.values()),
            "reviewed_Q_on_each_side":{"reference_positive":sum(bits[u] and reviewed[u]["qualified"] for u in key),
                                       "reference_negative":sum(not bits[u] and reviewed[u]["qualified"] for u in key)},
            "discordances":[{"case":tag(key,u),"reference_answerable":bits[u],"tier":reviewed[u]["tier"]} for u in key if not hit(u)]}


def planning():
    from scipy.stats import hypergeom
    key,reviewed=locked()
    split=json.loads(pinned(W/"data/corpus/split_manifest.json",MANIFEST_HASH))
    _,_,sample=prepare()
    z=NormalDist().inv_cdf(1-.05/16)
    n1=ceil(z*z/.05**2)
    n2=ceil(.5*z*z/.05**2)
    n=sample["pairs"]
    N=sample["eligible_questions"]
    rows=split["dev_sealed_eval_count"]
    clusters=split["distinct_questions"]-sample["question_count"]
    hits=len({key[u]["pair"] for u,r in reviewed.items() if r["qualified"]})
    tested=sum(r["qualified"] for r in reviewed.values())
    # One-sided exact inversion under a random-order model for the precommitted hash.
    upper=max(m for m in range(N+1) if hypergeom.cdf(hits,N,m,n)>=.05)
    return {"family":8,"alpha":.05,"delta":.05,"halfwidth":.05,"z":z,"n_worst":n1,"n_sensitivity":n2,
            "cluster_ceiling_from_manifest":clusters,"row_ceiling_from_manifest":rows,
            "halfwidth_all_clusters_perfect_within_pair_correlation_variance1":z/sqrt(clusters),
            "needed_fraction_row_iid_worst":n1/rows,"needed_fraction_row_iid_sensitivity":n2/rows,
            "pairs_with_Q":hits,"rows_Q":tested,"sample_pairs":n,"unseen_frame_pairs":N,
            "upper_pairs_srs95":upper,"optimistic_frame_rows_srs95":2*upper,
            "optimistic_any_pair_fraction_upper":upper/N,
            "illustration_only_rows_if_observed_Q_transported":rows*tested/(2*n),
            "illustration_only_rows_if_upper_pair_yield_and_both_sides_transported":rows*upper/N,
            "caution":"Hash rank exchangeability is a modeling assumption. Hypergeometric inversion pertains to the retained 300-pair development frame. No sealed counts, transportability, independence or human accuracy inferred."}

