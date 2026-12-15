"""Local tools for the coordinator only. No inference, enrolment, transmission or approvals."""
import argparse
import json
import os
from collections import defaultdict
from pathlib import Path

from locked import HERE, READERS, sources, digest, require, pack
import human_round
from handoff import blind_packet, final_packet
from intake import audit, decode, fingerprint, diagnostics


def check_input(inbox, cases, packets, model_digests):
    """Structural receipt only. Temporarily set aside potential whole-file copies for review."""
    require(inbox.is_dir(), "missing inbox")
    missing, receipts = [], {}
    seen = defaultdict(list)
    for name, ids in packets.items():
        path = inbox/(name+".jsonl")
        require(not path.is_symlink(), "archive original bytes, not links")
        if not path.is_file():
            missing.append(name)
            continue
        data = path.read_bytes()
        report = audit(data, {i:cases[i] for i in ids})
        receipts[name] = report
        if report["complete"]:
            seen[fingerprint(data)].append(name)
    reuse = sorted(name for key, names in seen.items() if key in model_digests or len(names)>1 for name in names)
    ready = bool(receipts) and not missing and not reuse and all(x["complete"] for x in receipts.values())
    return dict(missing=missing, receipts=receipts, reuse_caution=reuse,
                ready_for_comparison=ready, human_provenance_verified=False)


def record(root, members):
    """No overwrite. An incomplete directory without a matching inventory is unusable."""
    root.mkdir(mode=0o700, exist_ok=False)
    for name, raw in members.items():
        path = root/name
        path.parent.mkdir(mode=0o700, exist_ok=True)
        with path.open("xb") as f:
            f.write(raw)
    lines = "".join(f"{digest(body)}  {name}\n" for name, body in sorted(members.items()))
    with (root/"sha256.txt").open("x") as f:
        f.write(lines)
    return verify_snapshot(root)


def verify_snapshot(root):
    index = (root/"sha256.txt").read_bytes()
    actual = {}
    for f in root.rglob("*"):
        require(not f.is_symlink(), "unexpected link")
        if f.is_file() and f != root/"sha256.txt" and f.name != ".DS_Store":
            actual[f.relative_to(root).as_posix()] = digest(f.read_bytes())
    expected = "".join(f"{sha}  {name}\n" for name, sha in sorted(actual.items())).encode()
    require(actual and index == expected, "changed snapshot")
    return digest(index)


def encode(obj):
    return (pack(obj)+"\n").encode()


def snapshot(root, cases, inbox, observation, stats, panel, first_receipt=None):
    require(observation["ready_for_comparison"], "incomplete or held receipts")
    result = json.loads(stats)
    receipts = observation["receipts"]
    require({k:v["sha256"] for k,v in receipts.items()} == result["commitments"],
            "changed returns")
    before = result["statistics"]["Q"]
    summary = diagnostics(before, list(receipts.values()))
    members = {"comparison/pre-review.json":stats.encode(),
               "comparison/review-input.jsonl":panel.encode(),
               "intake.json":encode(observation),
               "diagnostics.json":encode(summary),
               "independent.zip":blind_packet(cases)}
    for name, stamp in receipts.items():
        content = (inbox/(name+".jsonl")).read_bytes()
        require(digest(content)==stamp["sha256"], "changed return")
        members["returned/"+name+".jsonl"] = content
    if first_receipt is not None:
        first_inbox, first = first_receipt
        require(not first["missing"], "preserve original submissions")
        members["original-intake.json"] = encode(first)
        for name, stamp in first["receipts"].items():
            content = (first_inbox/(name+".jsonl")).read_bytes()
            require(digest(content)==stamp["sha256"], "changed original")
            members["original/"+name+".jsonl"] = content
    return record(root, members)


def release(first, second, cases, initial):
    first_stamp = verify_snapshot(first)
    panels = (first/"comparison/review-input.jsonl").read_bytes()
    expected = {line.split("  ",1)[1]:line[:64] for line in
                (first/"sha256.txt").read_text().splitlines()}
    raw = final_packet(cases, initial, panels, expected["comparison/review-input.jsonl"])
    return record(second, {"initial.jsonl":initial,"final.zip":raw,
                           "prior.sha256":(first_stamp+"\n").encode()})


def validate_chain(first, second):
    s1, s2 = verify_snapshot(first), verify_snapshot(second)
    require((second/"prior.sha256").read_text().strip() == s1, "wrong comparison")
    return s2


def forbid_reuse(raw, cases, blocked):
    require(audit(raw, cases)["complete"], "incomplete independent reading")
    require(fingerprint(raw) not in blocked, "reuse caution")


def recheck(first):
    verify_snapshot(first)
    stats, inputs = human_round.comparison(first/"returned")
    for expected, name in ((stats,"pre-review.json"), (inputs,"review-input.jsonl")):
        require((first/"comparison"/name).read_bytes() == expected.encode(), "changed comparison")


def verify_independent(first, raw, cases, packets, blocked):
    forbid_reuse(raw, cases, blocked)
    initial = {r["id"]:r for r in decode(raw)}
    old = {fingerprint((first/"returned"/(r+".jsonl")).read_bytes()) for r in packets}
    for ids in packets.values():
        portion = b"".join(encode(initial[i]) for i in sorted(ids))
        forbid_reuse(portion, {i:cases[i] for i in ids}, old | blocked)


def finish(first, second, raw, dest):
    import tempfile
    stamp = validate_chain(first, second)
    rows = decode(raw)
    require(all(isinstance(r,dict) and isinstance(r.get("record"),dict) for r in rows),
            "wrong decision format")
    initial = {r["id"]:r for r in decode((second/"initial.jsonl").read_bytes())}
    with tempfile.TemporaryDirectory() as tmp:
        decisions = Path(tmp)/"decisions.jsonl"
        decisions.write_bytes(raw)
        out = Path(tmp)/"result"
        human_round.collect_review(first/"returned", first/"comparison", decisions, out)
        changed = [r["record"]["id"] for r in rows if r["record"] != initial[r["record"]["id"]]]
        return record(dest, {"decisions.jsonl":raw,"prior.sha256":(stamp+"\n").encode(),
                             "summary.json":(out/"summary.json").read_bytes(),
                             "resolved.jsonl":(out/"resolved.jsonl").read_bytes(),
                             "changed-record-ids.json":encode(sorted(changed))})


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_subparsers(dest="action",required=True)
    for name in ("check","compare"):
        p = modes.add_parser(name)
        p.add_argument("inbox",type=Path)
        if name=="compare":
            p.add_argument("dest",type=Path)
            p.add_argument("--originals",type=Path,
                           help="First raw submissions if the inbox holds authorized repairs")
    for name in ("release","finish"):
        p = modes.add_parser(name)
        p.add_argument("first",type=Path)
        if name=="finish":
            p.add_argument("second",type=Path)
        p.add_argument("file",type=Path,help="Independent responses for release, decisions for finish")
        p.add_argument("dest",type=Path)
    args = parser.parse_args()
    data, _, packets = sources()
    blocked = {fingerprint((HERE/"private/pilot"/r/"responses.jsonl").read_bytes()) for r in READERS}
    if args.action in ("check", "compare"):
        view = check_input(args.inbox, data, packets, blocked)
        if args.action == "check":
            print(json.dumps(view, indent=2))
            return
        require(view["ready_for_comparison"], "insufficient or held submissions, use check")
        originals = None
        if args.originals:
            orig = check_input(args.originals, data, packets, blocked)
            require(not orig["missing"] and not orig["reuse_caution"], "check original provenance")
            originals = args.originals, orig
        stats, panel = human_round.comparison(args.inbox)
        key = snapshot(args.dest, data, args.inbox, view, stats, panel, originals)
    else:
        recheck(args.first)
        raw = args.file.read_bytes()
        if args.action == "release":
            verify_independent(args.first, raw, data, packets, blocked)
            key = release(args.first, args.dest, data, raw)
        else:
            validate_chain(args.first, args.second)
            verify_independent(args.first, (args.second/"initial.jsonl").read_bytes(), data, packets, blocked)
            key = finish(args.first, args.second, raw, args.dest)
    print(json.dumps(dict(index_sha256=key, human_provenance_verified=False,
                          note="Retain the digest separately and verify provenance manually.")))


if __name__ == "__main__":
    main()
