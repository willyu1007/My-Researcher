"""Explicit 3-CNF to ordered strong-return instance. Synthetic mathematics only."""
from collections import defaultdict
from fractions import Fraction as F
from itertools import product


def encode(cnf):
    """A token per literal occurrence, including the copy-cycle clauses."""
    if not cnf or any(not 1<=len(row)<=3 or any(type(x)!=int or x==0 for x in row)
                      for row in cnf):
        raise ValueError('nonempty clauses of at most three signed nonzero indices')
    by_var = defaultdict(list)
    clauses = []
    n = 0
    for clause in cnf:
        new = []
        for x in clause:
            n += 1
            by_var[abs(x)].append(n)
            new.append(n if x>0 else -n)
        clauses.append(new)
    for copies in by_var.values():
        if len(copies)>1:
            for v,w in zip(copies,copies[1:]+copies[:1]):
                clauses.append([-v,w])
    occurrence = defaultdict(list)
    middle = []
    for j,clause in enumerate(clauses):
        tokens = set()
        for k,s in enumerate(clause):
            occurrence[s].append((j,k))
            tokens.add((j,k))
        middle.append(frozenset(tokens))
    first = [frozenset({x,y}) for v in range(1,n+1)
             for x,y in product(occurrence[v],occurrence[-v])]
    fixed = {'stop':False,'left':True,'right':True}
    rows = first+[{'stop'},{'left'}]+middle+[{'right'}]
    return list(map(frozenset,rows)), fixed


def slopes(rows):
    """One distinct affine item per run. Item 0 anchors the two-item budget."""
    runs = []
    for i,row in enumerate(rows):
        for x in sorted(row):
            if i and x in rows[i-1]:
                continue
            double = i+1<len(rows) and x in rows[i+1]
            j = i+1
            a,c = (4*(2*j+1),-4*j*(j+1)) if double else (8*j,-4*j*j)
            runs.append((x,a,c))
    z = len(rows)
    items = [(0,4*z*z+12)]
    labels = {}
    for u,(x,a,c) in enumerate(runs,1):
        items.append((a+F(u,8*len(runs)*z),c))
        labels[0,u]=x
    return items,labels
