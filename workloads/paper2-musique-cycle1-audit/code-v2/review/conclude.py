"""Run inside the separate adjudication packet, after the reviewer has finished."""
import json
from pathlib import Path
from check import cases, check

ROOT = Path(__file__).resolve().parent


def main():
    rows = cases()
    path = ROOT/"responses.jsonl"
    if not rows or check(path, rows):
        raise SystemExit("Complete all items first.")
    index = {r["id"]:r for r in map(json.loads, path.read_text(encoding="utf8").splitlines())}
    full = []
    for n, item in enumerate(rows,1):
        why = (ROOT/"reasons"/f"{n:02}.txt").read_text(encoding="utf8").strip()
        if not why:
            raise SystemExit(f"Record the reason in reasons/{n:02}.txt.")
        full.append({"record":index[item["id"]], "rationale":why})
    raw = "".join(json.dumps(row, ensure_ascii=False) + "\n" for row in full)
    with (ROOT/"decisions.jsonl").open("x", encoding="utf8") as output:
        output.write(raw)
    print(f"Created decisions.jsonl with {len(rows)} decisions. Retain originals.")


if __name__ == "__main__":
    main()
