"""Only structural, dependency, substring and offset checks. Does not display gold, prior answers or summary rates."""
from pathlib import Path
from measurement import adjudicable
import json, sys


def cases():
    return [json.loads(f.read_text()) for f in sorted((Path(__file__).parent/"cases").glob("*.json"))]


def check(submission,rows):
    ids=set()
    source={r["id"]:r for r in rows}
    if len(source)!=len(rows):
        raise ValueError("duplicate item")
    for n,line in enumerate(submission.read_text().splitlines(),1):
        try:
            x=json.loads(line)
            if x["id"] in ids:
                raise ValueError("duplicate response")
            adjudicable(source[x["id"]],x)
            ids.add(x["id"])
        except Exception as e:
            raise ValueError(f"line {n}: {e}") from e
    return len(rows)-len(ids)


if __name__=="__main__":
    path=Path(__file__).parent/"responses.jsonl"
    n=check(path,cases())
    print(f"Structural checks passed. {n} remaining.")
    if n and "--partial" not in sys.argv:
        sys.exit(1)
