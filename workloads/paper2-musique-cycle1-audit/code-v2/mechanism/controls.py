"""Wholly invented cases, with isolated review. No natural data or labels."""
from pathlib import Path
import os
import sys

import registry
import reader
from adjudicate import issue_judges, receive, chain, verify_manifest
from reader import assertion as b, support


def out(c, pair):
    return dict(id=c["id"], inspected=list(c["pool"]), selected=list(c["pool"]),
                claims=[dict(x,step=n) if x else dict(step=n,abstain=True)
                        for n,x in enumerate(pair,1)])


def scenario(key, question, steps, passages):
    return dict(id=key, question=question, steps=steps,
                pool={f"p{i:02}":dict(title=t,body=body) for i,(t,body) in enumerate(passages,1)})


def reference(c, *groups):
    return dict(id=c["id"],groups=[dict(step=i,accepted=a,incompatible=x)
                                   for i,(a,x) in enumerate(groups,1)])


def award():
    text="Nela won the Galen Cup in 2018. Nela won the Galen Cup in 2019. Enid won the Galen Cup in 2017."
    birth="Nela was born in Ivo."
    c=scenario("award","Where was the 2018 Galen Cup winner born?",
               ["Who won the Galen Cup in 2018?","Where was #1 born?"],
               [("Galen Cup results",text),("Players",birth)])
    a=lambda i,rel,year:b(c,1,("Galen Cup",i),rel,("Nela",i),text,year)
    x=a(1,("won",1),"2018")
    y=a(1,"won the Galen Cup in 2018","in 2018")
    wrong=b(c,1,("Galen Cup",3),("won",3),"Enid",text,"2017")
    bio=b(c,2,"Nela","was born in","Ivo",birth)
    book=reference(c,([x,y],[wrong]),([bio],[]))
    probes=dict(registered=x, boundary=y, splice=a(1,("won",1),"in 2018"),
                scope_swap=a(1,("won",1),"2019"), occurrence=a(2,("won",2),"2019"), rival=wrong)
    return c,book,{k:(v,bio) for k,v in probes.items()}

def transit():
    crew="The Kestrel crew operates the Blue Line."
    doc="The Blue Line ends at Alder. The Red Line ends at Alder. Alder is the terminus of the Blue Line."
    c=scenario("transit","At which station does the line run by the Kestrel crew end?",
               ["Which line does the Kestrel crew operate?","At which station does #1 end?"],
               [("Assignments",crew),("Lines",doc)])
    x=b(c,1,"Kestrel crew","operates","Blue Line",crew)
    y=b(c,2,("Blue Line",1),("ends at",1),("Alder",1),doc)
    split=b(c,2,("Blue Line",1),("ends at",1),("Alder",1),["The Blue Line en","ds at Alder. The Red Line ends at Alder. Alder is the terminus of the Blue Line."])
    alt=b(c,2,("Blue Line",2),"is the terminus of",("Alder",3),doc)
    owner=b(c,2,"Red Line",("ends at",1),("Alder",1),doc)
    wrong=b(c,2,"Red Line",("ends at",2),("Alder",2),doc)
    book=reference(c,([x],[]),([y],[]))
    probes=dict(registered=y,split=split,repeat_valid=alt,owner_swap=owner,same_name=wrong,missing=None)
    return c,book,{k:(x,v) for k,v in probes.items()}


def office():
    fig="Lio designed the Mero clock."
    doc="Pia was, during the exhibition, supervised by Lio. Lio was supervised by Mara. Mara supervised Tia."
    c=scenario("office","Who supervised the designer of the Mero clock?",
               ["Who designed the Mero clock?","Who supervised #1?"],
               [("Mero exhibit",fig),("Staff roles",doc)])
    x=b(c,1,"Mero clock","designed","Lio",fig)
    good=b(c,2,("Lio",2),"was supervised by",("Mara",1),doc)
    split=b(c,2,("Lio",2),[("was",2),("supervised by",2)],("Mara",1),doc)
    reverse=b(c,2,("Lio",1),("supervised by",1),"Pia",doc)
    other=b(c,2,"Tia",("supervised",3),("Mara",2),doc)
    thin=b(c,2,("Lio",2),("was",2),("Mara",1),doc)
    mixed=b(c,2,("Lio",2),("supervised",3),("Mara",1),doc)
    book=reference(c,([x],[]),([good,split],[]))
    probes=dict(registered=good,relation_parts=split,reversed=reverse,other_person=other,
                missing_predicate=thin,relation_swap=mixed)
    return c,book,{k:(x,v) for k,v in probes.items()}

def construct():
    cases,meta,tasks,raw,books,probes={},{},{},{},{},{}
    acceptable={"registered","boundary","splice","split","repeat_valid","relation_parts"}
    for setup in (award,transit,office):
        c,book,examples=setup()
        k=c["id"]
        cases[k]=c
        meta[k]=dict(links=[k])
        books[k]=book
        for name,pair in examples.items():
            t=k+"/"+name
            tasks[t]=(k,sorted(c["pool"]))
            raw[t]=reader.record(c,[support("probe",v) if v else reader.unsupported(c,"M","probe")
                                    for v in pair])
            probes[t]=dict(intent=name in acceptable,draft=out(c,pair))
    return cases,meta,tasks,raw,books,probes


if __name__=="__main__":
    root=Path(os.environ["P516_MECHANISM"])
    for phase in ("blind","controls"):
        verify_manifest(root/"protocol"/(phase+".sha256"))
    cases,meta,tasks,raw,books,probes=construct()
    if sys.argv[1:]==["issue"]:
        chain.write(root/"private/probes.json",dict(cases=cases,books=books,probes=probes))
        print(sorted(issue_judges(root,"control",cases,meta,tasks,raw,516121403)["inputs"]))
    elif sys.argv[1:]==["check"]:
        print(len(receive(root,"control",cases,tasks,raw,write=True)))
    else:
        raise ValueError("use issue or check")
