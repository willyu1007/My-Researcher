"""Check the finite disjunction independently of how any obstruction was found."""
from itertools import combinations
from cuts import ACTIVE, STRINGS, color, require

BITS = {s:1<<i for i,s in enumerate(STRINGS)}


def relabelings(orders):
    return {sum(BITS[o.translate(table)] for o in orders)
            for table in (str.maketrans("01234",s) for s in STRINGS)}


def last_steps(masks):
    # For each motif F and e in F, F - {e} in the prefix makes e a closing choice.
    finish = {}
    for motif in masks:
        left = motif
        while left:
            bit = left & -left
            left ^= bit
            rest = motif ^ bit
            finish[rest] = finish.get(rest,0) | bit
    return finish


def cover(proofs):
    banned = set()
    for orders in proofs:
        banned.update(relabelings(orders))
    bad = last_steps(banned)
    useful = last_steps(relabelings(ACTIVE))
    buckets = {c:sum(BITS[o] for o in STRINGS if color(o)==c)
               for c in combinations("01234",2)}
    require(all(mask.bit_count()==12 for mask in buckets.values()), "order domain")
    first = BITS["01234"]
    buckets.pop(color("01234"))
    visits = excluded = forced = 0

    def walk(parts, left, no, yes):
        nonlocal visits, excluded, forced
        visits += 1
        require(bool(left), "uncovered terminal")
        # Choose any undecided query. This choice affects speed and counts, not coverage.
        current = min(left, key=lambda group:(group & ~no).bit_count())
        tail = tuple(g for g in left if g!=current)
        factor = 12**len(tail)
        excluded += (current & no).bit_count()*factor
        current &= ~no
        forced += (current & yes).bit_count()*factor
        current &= ~yes
        while current:
            choice = current & -current
            current ^= choice
            added = [s|choice for s in parts]
            x,y = no,yes
            for s in added:
                x |= bad.get(s,0)
                y |= useful.get(s,0)
            walk(parts+added, tail, x, y)

    # Any selected order can be relabeled 01234. The ten queries then permute.
    require(all(len(s)>=2 for s in proofs), "unexpected singleton")
    walk([0,first],tuple(buckets.values()),bad.get(first,0),useful.get(first,0))
    require(excluded+forced==12**9, "branch accounting")
    return dict(normalized=12**9,excluded=excluded,forced=forced,
                visited=visits,obstruction_images=len(banned))
