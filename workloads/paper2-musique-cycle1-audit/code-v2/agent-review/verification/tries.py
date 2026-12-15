"""Intercept log diagnostic. Counts the first parseable appearance of each row."""
import ast
from collections import Counter
from pathlib import Path
import os,json,sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import reader

def unpack(case,line):
    # A row that parses in isolation is countable even when another row blocked a batch.
    call=ast.parse(line).body[0].value
    stats=Counter()
    def field(p,q,kind,single=False):
        valid=True
        for loc in ([q] if single else reader.aslist(q)):
            stats[kind]+=1
            try:
                reader.locate(case,p,loc)
            except (ValueError,TypeError) as e:
                v=str(e)
                if "absent or repeated" in v:
                    raw=str(loc) if isinstance(loc,str) else loc[-1]
                    if isinstance(loc,tuple) and len(loc)==3:
                        whole=case["pool"][reader.pid(loc[0])][loc[1]]
                    else:whole=case["pool"][reader.pid(p)]["body"]
                    label="unindexed_repeat" if raw in whole else "absent_literal"
                elif "occurrence" in v:label="wrong_index"
                else:label="other_locator"
                stats[label]+=1
                valid=False
            else:
                stats[kind+"_exact"]+=1
        return valid
    for step in call.args[1:]:
        if not isinstance(step,ast.Call):raise ValueError("not a step")
        name=step.func.id
        if name!="S":
            if len(step.args)==3:
                field(reader.evaluate(case,step.args[1]),reader.evaluate(case,step.args[2]),"display")
            continue
        ok=True
        count=0
        for node in ast.walk(step):
            if not isinstance(node,ast.Call) or node.func.id!="B":continue
            count+=1
            args={k:reader.evaluate(case,a) for k,a in zip(
                    ("p","subject","relation","value","quote","scope"),node.args)}
            args.update({a.arg:reader.evaluate(case,a.value) for a in node.keywords})
            for key in ("subject","relation","value","quote","scope"):
                if key=="scope" and key not in args:continue
                ok=field(args["p"],args[key],"display" if key=="quote" else "pins",key=="value") and ok
        stats["bundle_steps"]+=1
        stats["bundle_steps_exact"]+=bool(count and ok)
    try:
        # Evaluate only this row at its original ordinal.
        reader.parse([case]*call.args[0].value,line,partial=True)
    except ValueError:
        return stats,False
    return stats,True

def first(src):
    cases=json.loads((src/"cases.json").read_bytes())
    versions=sorted((src/"attempts").glob("*.txt"))
    seen={}
    failures=Counter()
    blocked=0
    for path in versions:
        if "error" in json.loads(path.with_suffix(".json").read_bytes()):blocked+=1
        try:
            tree=ast.parse(path.read_text())
        except SyntaxError:
            failures["syntax_attempts"]+=1
            continue
        for stmt in tree.body:
            try:
                k=stmt.value.args[0].value
                if type(k)!=int or not 1<=k<=len(cases):raise ValueError("invalid")
            except (AttributeError,ValueError,IndexError):
                failures["unassigned_attempt_commands"]+=1
                continue
            seen.setdefault(k,ast.unparse(stmt))
    stats=Counter()
    final={x.value.args[0].value:ast.unparse(x) for x in ast.parse((src/"work.txt").read_text()).body}
    for k,line in seen.items():
        stats["changed_since_first_syntax"]+=line!=final[k]
        try:
            a,success=unpack(cases[k-1],line)
        except (KeyError,IndexError,TypeError,ValueError,AttributeError):
            failures["unmeasurable_first_rows"]+=1
            continue
        stats.update(a)
        stats["rows_countable"]+=1
        stats["rows_accepted"]+=success
    return dict(stats,**failures,checked_versions=len(versions),intercepted_versions=blocked,
                  all_rows=len(cases),rows_seen=len(seen))

def run(root):
    result={}
    for phase in ("initial","independent"):
        assert (root/"checks"/("receipt-"+phase+".json")).is_file()
        group={src.name:first(src) for src in sorted((root/"private"/phase).iterdir()) if src.is_dir()}
        total=Counter()
        for g in group.values(): total.update(g)
        result[phase]=dict(packets=group,totals=total)
    return result

if __name__=="__main__":
    print(json.dumps(run(Path(os.environ["P516_AGENT_STUDY"])),indent=2,sort_keys=True))
