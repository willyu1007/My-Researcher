"""Structural frequencies on the pinned NQ training data, no scoring or reader access."""
from collections import Counter,defaultdict
import os,re,sys
from pathlib import Path
import queries
from public_sample import require
from collect import audited

RUN=r"(?:1[5-9][0-9]{2}|20[0-9]{2})"
REGEX={True:re.compile(r"(?<!\w)"+RUN+r"(?!\w)"),
       False:re.compile(r"(?<![0-9])"+RUN+r"(?![0-9])")}
DIGITS="0123456789"


def norm(s):
    return " ".join(s.casefold().split())


def occurrences(s,tight):
    return REGEX[tight].findall(s)


def by_hand(s,tight):
    years=[]
    k=0
    while k<len(s):
        if s[k] not in DIGITS:
            k+=1
            continue
        j=k+1
        while j<len(s) and s[j] in DIGITS:
            j+=1
        if j==k+4 and "1500"<=s[k:j]<="2099":
            borders=(s[k-1] if k else "",s[j] if j<len(s) else "")
            if not tight or not any(x.isalnum() or x=="_" for x in borders):
                years.append(s[k:j])
        k=j
    return years


def category(v):
    n=len(set(v))
    if n==0:
        return "none"
    if n==1:
        return "one" if len(v)==1 else "one_repeated"
    if n==2:
        return "two" if len(v)==2 else "two_repeated"
    return "many"


def group(d):
    names=set()
    q=set()
    groups=0
    for k,v in d.items():
        if len(v)>1:
            names.add(k[0])
            q.update(v)
            groups+=1
    return dict(titles=len(names),groups=groups,requests=len(q))


class Audit:
    def __init__(self,tight):
        self.tight=tight
        self.q={}
        self.raw=Counter()
        self.ids=Counter()
        self.titles=set()
        self.dates=set()
        self.one=defaultdict(set)
        self.two=defaultdict(set)

    def take(self,q,title,doc):
        v=occurrences(q,self.tight)
        require(v==by_hand(q,self.tight),"digit mismatch")
        z=category(v)
        self.raw[z]+=1
        normalized=norm(q)
        require(self.q.setdefault(normalized,z)==z,"normalization mismatch")
        if title and z in ("one","two"):
            mask=norm(REGEX[self.tight].sub("{}",q))
            require(mask.count("{}")==len(v),"ambiguous mask")
            if z=="one":
                self.one[title,mask].add(normalized)
            else:
                self.two[title,mask,tuple(sorted(v))].add(normalized)
        if z=="two":
            pair=tuple(sorted(v))
            self.dates.add(pair)
            self.ids["exact_dates"]+=int(pair==("2021","2023"))
            if title:
                self.titles.add(title)
                self.ids["with_title"]+=1
            self.ids["two_in_document"]+=int(set(v).issubset(occurrences(doc,self.tight)))
        return set(v)

    def finish(self):
        u=Counter(self.q.values())
        require(all(n<=self.raw[k] for k,n in u.items()),"duplicate error")
        return dict(self.ids,raw=self.raw,unique=u,titles=len(self.titles),dates=len(self.dates),
                    one_slot=group(self.one),two_slots=group(self.two))


def account(rows):
    word,digit=Audit(True),Audit(False)
    headers=Counter()
    for q,doc in rows:
        h,sep,body=doc.partition("<H1>")
        t=""
        for s in (" - Wikipedia"," - wikipedia"):
            if sep and h.rstrip().endswith(s):
                t=norm(h.rstrip()[:-len(s)])
                headers[s]+=1
                break
        else:
            headers["other"]+=1
        a=word.take(q,t,body)
        b=digit.take(q,t,body)
        require(a.issubset(b),"date monotonicity")
    n=sum(headers.values())
    require(n==word.raw.total()==digit.raw.total() and len(word.q)==len(digit.q),"different totals")
    return dict(records=n,headers=headers,word=word.finish(),digit=digit.finish(),source=queries.PIN)


if __name__=="__main__":
    mode,=sys.argv[1:]
    require(mode in ("record","check"),"mode")
    root=Path(os.environ["P516_SUPPLY"])
    d=account(queries.archive(root/"private/nq/train.jsonl.gz"))
    require(d["records"]==307373,"source loss")
    audited(root/"checks/calendar.json",d,mode=="record")
    print(d)
