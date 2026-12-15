"""Closed, surface-based features. No IDs, labels, unquoted passage text or model logits."""
import re
import math
import unicodedata


STOP=frozenset("a an the who where when which whose how what of is and on off be to did do were was for in has that with by from are does as been it at s about there what".split())
NEG=re.compile(r"\b(?:not|never|no|without|neither|except|nor|excluding)\b|n't",re.I)
ORD=re.compile(r"\b(?:first|second|third|last|earliest|latest|\d+(?:st|nd|rd|th))\b",re.I)


def norm(s):
    return " ".join(unicodedata.normalize("NFC",s).casefold().split())


def keys(s):
    return {w for w in re.findall(r"[^\W_]+",norm(s)) if w not in STOP}


def trigrams(s):
    value=norm(s)
    return {value[i:i+3] for i in range(max(0,len(value)-2))}


def coverage(a,b):
    return len(a&b)/max(1,len(a))


def restore(text,values):
    def replace(m):
        j=int(m[1])-1
        return values[j] or "" if 0<=j<len(values) else ""
    return re.sub(r"#(\d+)",replace,text)


def names(locations):
    return " ".join(v[4] for v in locations)


def anchor_features(pins,refs):
    subject=pins["subject"][0]
    pred=pins["relation"][0]
    val=pins["value"]

    def gap(x,y):
        if x[:2]!=y[:2]:
            return 0
        return max(x[2]-y[3],y[2]-x[3],0)

    def clause_gap(x,y):
        if x[:2]!=y[:2]:
            return True
        l,h=sorted([x[2],y[2]])
        return any(re.search(r"[.!?;](?:\s|$)",raw[max(0,l-a):max(0,min(h,b)-a)])
                   for p,f,a,b,raw in refs if [p,f]==x[:2] and b>l and a<h)
    return dict(
        subject_is_title=float(subject[1]=="title"),value_is_title=float(val[1]=="title"),
        predicate_before_subject=float(subject[:2]==pred[:2] and pred[2]<subject[2]),
        value_before_subject=float(subject[:2]==val[:2] and val[2]<subject[2]),
        value_before_predicate=float(pred[:2]==val[:2] and val[2]<pred[2]),
        different_clause=float(clause_gap(pred,val)),different_source=float(pred[0]!=val[0]),
        predicate_value_gap=math.log1p(gap(pred,val)),subject_predicate_gap=math.log1p(gap(subject,pred)),
        scope_other_clause=float(any(clause_gap(s,pred) for s in pins["scope"])),
        repeated_occurrence=float(sum(q[4].count(val[4]) for q in refs)>1),
        subject_value_overlap=float(subject[:2]==val[:2] and subject[2]<val[3] and val[2]<subject[3]))


def vector(case,j,claim,prior):
    step=case["steps"][j]
    deps=[int(i)-1 for i in re.findall(r"#(\d+)",step)]
    values=[None if c is None else c["pins"]["value"][4] for c in prior]
    parents=[i for i in deps if 0<=i<len(prior) and prior[i] is not None]
    upstream=" ".join(values[k] for k in parents)
    p=claim["pins"]
    v=p["value"][4]
    subj,rel,scope=(names(p[k]) for k in ("subject","relation","scope"))
    text=names(claim["refs"])
    question=case["question"]
    literal=restore(step,values)
    core=keys(literal)
    queries=keys(question)
    source=keys(text)
    a,b,c=keys(subj),keys(rel),keys(scope)
    condition=keys(upstream)
    basis=keys(step)|queries
    nums=lambda t:set(re.findall(r"\b\d+(?:[.,]\d+)*\b",t))
    predicates=lambda t:bool(NEG.search(t))
    number=lambda t:bool(nums(t))
    pred_parent=[names(prior[k]["pins"]["relation"]) for k in parents]
    subj_parent=[names(prior[k]["pins"]["subject"]) for k in parents]
    p_step=[case["steps"][k] for k in parents]
    result = anchor_features(p,claim["refs"])
    result.update(
        dependent=float(bool(deps)),missing_prior=float(len(parents)!=len(deps)),
        has_scope=float(bool(scope)),resolved_condition=float(bool(parents) and norm(upstream)==norm(scope)),
        resolved_subject=float(bool(parents) and norm(upstream)==norm(subj)),
        upstream_covered=coverage(condition,c|a),upstream_mentioned=coverage(condition,source),
        upstream_in_scope=coverage(condition,c),condition_in_upstream=coverage(c,condition),
        previous_subject_match=coverage(keys(" ".join(subj_parent)),keys(" ".join(p_step))),
        previous_predicate_match=coverage(keys(" ".join(pred_parent)),keys(" ".join(p_step))),
        has_complement=float(bool(parents) and not condition.isdisjoint(keys(v))),
        subject_in_step=coverage(a,core),subject_in_question=coverage(a,queries),
        predicate_in_step=coverage(b,core),predicate_in_question=coverage(b,queries),
        predicate_tri=coverage(trigrams(rel),trigrams(literal)),
        subject_tri=coverage(trigrams(subj),trigrams(literal)),
        scope_match=coverage(c,core),scope_in_question=coverage(c,queries),
        value_in_step=coverage(keys(v),core),value_in_question=coverage(keys(v),queries),
        evidence_step=coverage(core,source),evidence_question=coverage(queries,source),
        role_coverage=coverage(core,a|b|c),role_coverage_ngram=coverage(
            trigrams(literal),trigrams(subj+" "+rel+" "+scope)),
        predicate_negation=float(predicates(rel)),
        polarity_difference=float(predicates(step)!=predicates(rel)),
        ordinal_difference=float({m.casefold() for m in ORD.findall(step)}-
                                 {m.casefold() for m in ORD.findall(scope+" "+rel)}!=set()),
        passive_marker=float("by" in norm(rel).split()),direction_marker=float("by" in norm(step).split()),
        explicit_number_match=coverage(nums(literal),nums(scope+" "+subj+" "+rel)),
        scope_number=float(number(scope)),answer_number=float(number(v)),
        year_requested=float(bool(re.search(r"\b(?:year|when)\b",step,re.I))),
        answer_year=float(bool(re.search(r"\b[12]\d{3}\b",v))),
        answer_has_unit=float(number(v) and bool(re.search(r"[^\d\s.,-]",v))),
        extra_query_tokens=float(len(basis-source))/max(1,len(basis)),
        n_subject=math.log1p(len(subj)), n_predicate=math.log1p(len(rel)),
        n_value=math.log1p(len(v)), n_scope=math.log1p(len(scope)), n_display=math.log1p(len(text)),
        n_fragments=math.log1p(len(claim["refs"])))
    return result


def features_for(world,event):
    return vector(world["case"],event["step"],event["claim"],event["prior"])


def table(items):
    if not items or not items[0]:
        raise ValueError("feature vectors required")
    columns=sorted(items[0])
    if any(sorted(row)!=columns for row in items):
        raise ValueError("feature mismatch")
    return columns,[[row[col] for col in columns] for row in items]
