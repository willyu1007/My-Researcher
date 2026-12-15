"""Standalone rational bracket. Standard library only. Reuses no functions from the main verifier."""
from itertools import permutations, combinations
from fractions import Fraction as F
from pathlib import Path
import json

CERT = (
    (".", [696816195518147,982951382578982,578560199713821,942644618394911,10**15]),
    ("20431",[1173949162626336,803560131378324,1276372159008623,978282693100677]),
    ("32014",[803333139884002,914940046447425,1490481027911458,1181825698188507]),
    ("23014",[701050476676003,848813442586046,1035986546451082,975036429921090]),
    ("04213",[1093576966179459,1027126240814304,1184703638039759,1467281877105507]),
    ("02341",[509309643700920,433234163434261,670571737221185,447377863109874]),
    ("04231",[694965230436467,1453768207380810,1025888668067840,1351717697608041]),
)
TRIANGLE = [
    237358342355741741,-169361580849991109,95231393650500138,-92867493427490207,33523011731228346,
    -133247879435442098,6155139633842420,-44008007864099915,18133206533340713,
    -89801849610623900,-175574345201760198]
SCALE = 10**15
SITES = [(2*j,j*j) for j in range(1,6)]
LABELS = "01234"


def check(cond):
    if not cond:
        raise ValueError("invalid five-item proof")


def dual(row):
    V = []
    gain = 0
    for order, y in row:
        check(all(type(a) is int for a in y))
        if order==".":
            check(len(y)==5)
            V.append(y)
        else:
            check(sorted(order)==list(LABELS) and len(y)==4 and min(y)>=0)
            weights = [a-b for a,b in zip([0]+y, y+[0])]
            V.append([weights[order.index(t)] for t in LABELS])
            for coords in zip(*SITES):
                gain += sum(a*b for a,b in zip(weights,coords))**2
    columns = list(zip(*V))
    total = sum(abs(sum(s*t for s,t in zip(a,b))) for a in columns for b in columns)
    return F(gain,total)


def pd(matrix):
    # Integer Schur elimination. Require a strict pivot every time.
    while matrix:
        r = matrix[0]
        check(r[0]>0)
        matrix = [[r[0]*v-u[0]*w for v,w in zip(u[1:],r[1:])] for u in matrix[1:]]


def bounds():
    L = dual(CERT)
    K = [[TRIANGLE[0] for _ in LABELS] for _ in LABELS]
    for (i,j),v in zip(combinations(range(5),2),TRIANGLE[1:],strict=True):
        K[i][j] = K[j][i] = v
    pd(K)
    family = [s for s,y in CERT if s!="."] + ["40213","32104","20341","02431"]
    check(len({frozenset(s[1::2]) for s in family})==10)
    for order in family:
        p = tuple(map(int, order))
        check(sorted(p)==list(range(5)))
        # Use differences from the FIRST document, not adjacent differences.
        def entry(i,j):
            a,b,c = p[i],p[j],p[0]
            need = sum((u-z)*(v-z) for u,v,z in zip(SITES[i],SITES[j],SITES[0]))
            return K[a][b]-K[a][c]-K[b][c]+K[c][c]-SCALE*need
        pd([[entry(i,j) for j in range(1,5)] for i in range(1,5)])
    U = F(K[0][0],SCALE)
    check(F("237.358342355741") < L < U < F("237.358342355742"))
    return L,U


def cuts():
    low,_ = bounds()
    out = []
    for line in Path(__file__).with_name("obstructions.jsonl").read_text().splitlines():
        row = json.loads(line)
        check(dual(row)>low)
        out.append({s for s,y in row if s!="."})
    return out


def walk_all(rows):
    # A bit represents an entire motif. Levels count how many of its orders are still missing.
    catalog = set()
    core = {s for s,y in CERT if s!="."}
    special = set()
    for mapping in permutations(LABELS):
        d = dict(zip(LABELS,mapping))
        def copy(row):
            return frozenset("".join(d[c] for c in s) for s in row)
        catalog.update(copy(row) for row in rows)
        special.add(copy(core))
    images = sorted(map(sorted,catalog)) + sorted(map(sorted,special))
    sep = (1<<len(catalog))-1
    orders = ["".join(p) for p in permutations(LABELS)]
    buckets = [[o for o in orders if set(o[1::2])==set(t)] for t in combinations(LABELS,2)]
    check(len(buckets)==10 and all(len(g)==12 for g in buckets))
    contains = {o:0 for o in orders}
    levels = [0]*(1+max(map(len,images)))
    for i, row in enumerate(images):
        levels[len(row)] |= 1<<i
        for o in row:
            contains[o] |= 1<<i
    # Once an order has been picked, incompatible motifs in its bucket cannot close.
    groups = [0]*len(buckets)
    for i,g in enumerate(buckets):
        for o in g:
            groups[i] |= contains[o]
    found = [0,0,0]

    def walk(todo, remaining):
        found[0] += 1
        check(bool(todo))
        pivot = min(todo,key=lambda i:sum(not (contains[o]&remaining[1]) for o in buckets[i]))
        tail = [i for i in todo if i!=pivot]
        for o in buckets[pivot]:
            subset = contains[o]
            ready = subset & remaining[1]
            if ready:
                found[1 if ready&sep else 2] += 12**len(tail)
                continue
            nxt = [0]*len(remaining)
            for d in range(1,len(remaining)):
                nxt[d] |= remaining[d] & ~groups[pivot]
                nxt[d-1] |= remaining[d] & subset
            walk(tail,nxt)
    walk(list(range(10)),levels)
    check(sum(found[1:])==12**10)
    return found


if __name__=="__main__":
    print(json.dumps(dict(bracket=list(map(str,bounds())),all_orders=walk_all(cuts()))))
