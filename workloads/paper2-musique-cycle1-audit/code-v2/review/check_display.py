"""Separate checker from the four pinned raw files, independent of both grader and edits."""
import json
from pathlib import Path
import sys
import unicodedata

from locked import sources, READERS, HERE, require


def canon(text):
    return " ".join(unicodedata.normalize("NFC", text).casefold().split())


def covers(text, quote):
    at = text.index(quote)
    require(text.rindex(quote)==at and quote.strip(), "ambiguous text")
    return frozenset(range(at,at+len(quote)))


def pieces(text, quote, literal):
    chunks = quote.split()
    possible = []
    cursor = 0
    for i, token in enumerate(chunks):
        l = quote.index(token, cursor)
        cursor = l + len(token)
        if i in (0,len(chunks)-1):
            continue
        left, right = quote[:cursor], quote[l:]
        if literal in quote and all(literal not in z for z in (left,right)):
            continue
        if any(text.find(z)!=text.rfind(z) for z in (left,right)):
            continue
        possible.append((abs(len(right)-len(left)), l, [left,right]))
    return min(possible)[2] if possible else [quote]


def edits(pool, claim, mode):
    value = claim["value"]
    lines = []
    count = 0
    for ref in claim["refs"]:
        p = ref[0]
        field = "body" if len(ref)==2 else ref[1]
        text, q = pool[p][field], ref[-1]
        source = covers(text,q)
        if mode=="duplicate":
            fragments = [source,source]
        elif mode=="split" and field=="body":
            substrings = pieces(text,q,value)
            fragments = [covers(text,v) for v in substrings]
            require(set().union(*fragments)==source,"lost or added coordinates")
            require(value not in q or any(value in v for v in substrings),"lost literal")
            count += int(len(fragments)==2)
        elif mode=="whole":
            fragments = [frozenset(range(len(text)))]
        elif mode.startswith("expand_"):
            pad = int(mode.split("_")[1])
            fragments = [frozenset(range(max(0,min(source)-pad),min(len(text),max(source)+pad+1)))]
        else:
            fragments = [source]
        lines.extend(((p,field),span) for span in fragments)
    return lines, count


def accepts(pool, refs, value, witness):
    if canon(value)!=canon(witness["value"]):
        return False
    for ref in witness["refs"]:
        p = ref[0]
        field = "body" if len(ref)==2 else ref[1]
        required = covers(pool[p][field],ref[-1])
        if not any(k==(p,field) and required<=coords for k,coords in refs):
            return False
    return True


def verify_display(result):
    data, key, _ = sources()
    initial = {}
    for reader in READERS:
        for line in (HERE/"private/pilot"/reader/"responses.jsonl").read_bytes().splitlines():
            r = json.loads(line)
            initial.setdefault(r["id"],[]).append(r["steps"])
    eligible = {f"{v['pair']:02}{v['side']}":u for u,v in key.items()
                if all(s["s"]=="S" for draft in initial[u] for s in draft)}
    modes = {"original","duplicate","split","whole",*(f"expand_{i}" for i in [1,2,4,8,16,32,64])}
    want = {(name,a,b) for name in eligible for a in (0,1) for b in (0,1)}
    flags = 0
    for row in result["records"]:
        a,b = [("first","second").index(x) for x in row["direction"].split("_to_")]
        uid = eligible[row["row"]]
        require((row["row"],a,b) in want, "missing or repeated direction")
        want.remove((row["row"],a,b))
        require((a==b)==(row["analysis"]=="self") and set(row["ok"])==modes, "wrong comparison")
        pool = data[uid]["pool"]
        for mode in modes:
            hits = []
            for j,(draft,ref) in enumerate(zip(initial[uid][a],initial[uid][b],strict=True)):
                refs, count = edits(pool, draft, mode)
                if mode=="split":
                    require(count==row["split_ref_counts"][j], "different intervention")
                hits.append(any(accepts(pool,refs,draft["value"],w) for w in [ref,*ref.get("alternatives",[])]))
                flags += 1
            require(hits==row["ok"][mode], "inconsistent flags")
    require(not want,"missing direction")
    return dict(group_flags=flags,contexts=len(eligible),modes=len(modes))


if __name__=="__main__":
    print(json.dumps(verify_display(json.loads(Path(sys.argv[1]).read_bytes())),sort_keys=True))
