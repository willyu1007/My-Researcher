"""Strong returns under common readout labels on an ordered list of active sets."""
from collections import defaultdict
from fractions import Fraction


def advance(state, row, labels):
    if state < 3 and all(labels[v] == (state != 1) for v in row):
        return state + 1
    return state


def event(rows, labels):
    """Strong success, forced failure, strong success under one fixed assignment."""
    state = 0
    for row in rows:
        state = advance(state, row, labels)
    return state == 3


def positions(rows, known):
    where = defaultdict(list)
    for i,row in enumerate(rows):
        for x in row:
            if x not in known:
                where[x].append(i)
    return where


def intervals(where):
    return {x for x,loc in where.items() if loc[-1]-loc[0]+1 == len(loc)}


def outer(rows, fixed, connected):
    # For disconnected occurrences test both sides against each single centre.
    allow = [i for i,r in enumerate(rows) if not any(fixed.get(x) is False for x in r)]
    if len(allow)<2:
        return None, False
    lo, hi = allow[0], allow[-1]
    extremes = rows[lo] | rows[hi]
    possible = False
    for j in range(lo+1, hi):
        if any(fixed.get(x) is True for x in rows[j]):
            continue
        possible = True
        if rows[j].isdisjoint(extremes):
            return (lo,j,hi), True
        if not connected:
            a = next((i for i in allow if i<j and rows[i].isdisjoint(rows[j])),None)
            if a is not None:
                b = next((i for i in reversed(allow) if i>j and rows[i].isdisjoint(rows[j])),None)
                if b is not None:
                    return (a,j,b), True
    return None, possible


def eliminate(rows, fixed):
    """For the universal question only, remove any contiguous unknowns."""
    layers = []
    while True:
        where = positions(rows, fixed)
        gone = intervals(where)
        if not gone:
            return rows, where, layers
        layers.append((rows,gone))
        rows = [r for r in rows if r.isdisjoint(gone)]


def restore(layers, labels):
    # Within a deleted gap, keep the greedy subsequence state unchanged.
    for rows, gone in reversed(layers):
        state = 0
        for r in rows:
            dropping = r & gone
            if dropping:
                for v in dropping:
                    labels[v] = state == 1
            else:
                state = advance(state,r,labels)
    return labels


def search_windows(rows, fixed, limit):
    """Find a contiguous window containing all positive atoms and no negative atom."""
    constants = [i for i,r in enumerate(rows) if all(fixed.get(x) is True for x in r)]
    if not constants:
        return 'exact',{x:fixed.get(x,False) for r in rows for x in r},0
    l,r = constants[0], constants[-1]
    blocked = [i for i,row in enumerate(rows) if all(fixed.get(x) is False for x in row)]
    if any(l<i<r for i in blocked):
        return 'exact',None,0
    a = max((i for i in blocked if i<l), default=-1)
    b = min((i for i in blocked if i>r), default=len(rows))
    order = {x:j for j,x in enumerate(sorted({x for row in rows for x in row},key=repr))}
    count = 0
    for i in range(l,a,-1):
        for j in range(r,b):
            if count == limit:
                return 'capped',None,count
            count += 1
            # Inside: at least one positive. Outside: at least one negative.
            cnf = [(tuple(sorted(s,key=order.get)),i<=k<=j) for k,s in enumerate(rows)]
            stack = [dict(fixed)]
            while stack:
                if count == limit:
                    return 'capped',None,count
                count += 1
                proposal = stack.pop()
                best = None
                for clause, sign in cnf:
                    if any(proposal.get(x) is sign for x in clause):
                        continue
                    remain = [x for x in clause if x not in proposal]
                    if not remain:
                        best = ()
                        break
                    if best is None or len(remain)<best[0]:
                        best = len(remain),remain[0],sign
                if best is None:
                    return 'exact',proposal,count
                if best:
                    size,x,sign = best
                    if size>1:
                        stack.append(proposal|{x:not sign})
                    stack.append(proposal|{x:sign})
    return 'exact',None,count


def avoid(rows, fixed, where, max_states, method):
    from itertools import product
    core, active, layers = eliminate(rows, fixed)
    report = dict(width=0, retained_atoms=len(core), layers=len(layers),
                  states=0, status='exact', unavoidable=False, avoid=None, method='connected')
    if not active:
        if event(core, fixed):
            return dict(report,unavoidable=True)
        report['avoid'] = restore(layers,dict.fromkeys(where,False)|fixed)
        return report

    start = defaultdict(list)
    ends = defaultdict(int)
    for v,at in active.items():
        start[at[0]].append(v)
        ends[at[-1]] += 1
    width = estimated = 0
    for i in range(len(core)):
        width += len(start[i])
        report['width'] = max(report['width'],width)
        estimated += 1 << min(max_states.bit_length(),width)
        width -= ends[i]
    if method=='windows' or (method=='auto' and estimated>max_states):
        status,p,n = search_windows(core,fixed,max_states)
        report.update(method='windows',status=status,states=n,
                      unavoidable=(p is None) if status=='exact' else None)
        if p is not None:
            report['avoid']=restore(layers,dict.fromkeys(where,False)|fixed|p)
        return report
    report['method']='frontier'
    # The surviving variables keep one fixed order, even across a gap.
    frontier = []
    states = {():0}
    history = []
    for i,r in enumerate(core):
        new = start[i]
        live = frontier + new
        keep = [j for j,x in enumerate(live) if active[x][-1] > i]
        report['width'] = max(report['width'],len(live))
        needed = len(states) << len(new)
        if needed > max_states-report['states']:
            return dict(report, status='capped', unavoidable=None)
        report['states'] += needed
        next_states, previous = {}, {}
        const = {x:fixed[x] for x in r if x in fixed}
        for old,progress in states.items():
            for values in product((False,True),repeat=len(new)):
                all_bits = old+values
                now = advance(progress,r,const|dict(zip(live,all_bits)))
                key = tuple(all_bits[k] for k in keep)
                # A shorter greedy prefix dominates a longer one for avoidance.
                if now < next_states.get(key,3):
                    next_states[key] = now
                    previous[key] = (old,values)
        if not next_states:
            return dict(report,unavoidable=True)
        history.append((previous,new))
        states, frontier = next_states, [live[j] for j in keep]
    labels = dict.fromkeys(where,False)|fixed
    key = ()
    for previous,new in reversed(history):
        key,values = previous[key]
        labels.update(zip(new,values))
    report['avoid'] = restore(layers,labels)
    return report


def bounds(rows, fixed, *, max_states=100000, method='auto'):
    """Only equal-label constraints. Return witnesses and flag a capped calculation."""
    rows = [frozenset(r) for r in rows]
    if not rows or not all(rows) or any(type(b) is not bool for b in fixed.values()):
        raise ValueError('nonempty active sets and binary fixed labels required')
    if type(max_states)!=int or max_states<1:
        raise ValueError('positive state limit required')
    if method not in ('windows','frontier','auto'):
        raise ValueError('bad avoidance method')
    where = positions(rows,fixed)
    connected = len(intervals(where))==len(where)
    triple, relaxed = outer(rows, fixed, connected)
    out = avoid(rows, fixed, where, max_states, method)
    out.update(possible=triple is not None, triplet=triple, pointwise_possible=relaxed,
               pointwise_certain=event([r for r in rows if r <= fixed.keys()],fixed),
               disconnected=len(where)-len(intervals(where)))
    if out['avoid'] is not None and event(rows,out['avoid']):
        raise ArithmeticError('inconsistent avoidance witness')
    if triple is not None:
        a,j,b = triple
        witness = {x:x in rows[a] or x in rows[b] for x in where}
        out['attain'] = fixed|witness
        if not event(rows,out['attain']):
            raise ArithmeticError('inconsistent return witness')
    else:
        out['attain'] = None
    return out

def _trace():
    # The query scores and the original source identities never get merged.
    import sys
    from pathlib import Path
    root = str(Path(__file__).resolve().parents[1]/'free-witness')
    if root not in sys.path:
        sys.path.insert(0,root)
    import trace_bounds
    return trace_bounds


def requests(entries, classes, domain, eta, margin):
    """Minimum nonadaptive class requests when no class label is known a priori."""
    if set(classes) != set(entries):
        raise ValueError('expected exactly one readout class per candidate')
    prior = _trace().reference_cores(entries,domain,eta,margin)
    ans = dict(response=set(), fixed=set(), segments=[])
    for r in prior['segments']:
        # A fixed witness requires projection BEFORE minimising again.
        projected = {frozenset(classes[s] for s in clause) for clause in r['minimal']}
        minimal = tuple(c for c in projected if not any(d<c for d in projected))
        # A responsive witness requires projection AFTER unprojected intersection.
        need = frozenset(classes[s] for s in r['core'])
        ans['response'].update(need)
        ans['fixed'].update(*minimal)
        ans['segments'].append(dict(band=r['band'],minimal=minimal,core=need))
    return ans


def word(entries, classes, domain, eta, margin):
    """Small exact rational list. Keep open cells and singleton endpoints."""
    if set(classes)!=set(entries):
        raise ValueError('missing or extra class')
    bands = _trace().near_list(entries,domain,eta,margin)
    knots = sorted({p for b in bands.values() for p in (b.lo,b.hi)} | set(map(Fraction,domain)))
    times = []
    for i,x in enumerate(knots):
        if i:
            times.append((knots[i-1]+x)/2)
        times.append(x)
    rows = [frozenset(classes[s] for s,b in bands.items() if b.has(t)) for t in times]
    if not all(rows):
        raise ArithmeticError('empty active set')
    return dict(times=times,rows=rows,bands=bands)
