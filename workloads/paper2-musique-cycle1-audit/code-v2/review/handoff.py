"""Two different exports. Only the first export is for the independent initial reading."""
from io import BytesIO
from zipfile import ZipFile, ZIP_DEFLATED, ZipInfo
from locked import CODE, HERE, digest, pack, require
from intake import audit, decode
from packet import INSTRUCTIONS


def bundle(root, members):
    members["integrity.sha256"] = "".join(
        digest(raw) + "  " + name + "\n" for name, raw in sorted(members.items())
    ).encode()
    stream = BytesIO()
    with ZipFile(stream, "w") as z:
        for name, raw in sorted(members.items()):
            item = ZipInfo(root+"/"+name, date_time=(2026,12,14,0,0,0))
            item.external_attr = 0o600 << 16
            z.writestr(item, raw, compress_type=ZIP_DEFLATED)
    return stream.getvalue()


def materials(cases):
    items = {s:(CODE/s).read_bytes() for s in ("measurement.py","check.py","reader_tool.py")}
    items["reader.md"] = (HERE/"protocol/reader.md").read_bytes()
    require(bool(cases), "empty cases")
    for n, uid in enumerate(sorted(cases), 1):
        c = cases[uid]
        require(set(c) == {"id", "question", "steps", "pool"} and c["id"] == uid,
                "outside source fields")
        require(all(set(p) == {"title","body"} for p in c["pool"].values()), "outside source fields")
        items[f"cases/{n:02d}.json"] = (pack(c) + "\n").encode()
    return items


def blind_packet(cases):
    items = materials(cases)
    intro = """Adjudicator · Independent pass

Read each context on its own evidence. Other contexts cannot supply missing facts.
Record a separate decision and reason for every step, including every negative.
Do not look at reader answers until this file has been returned and preserved.
Keep your initial submission unchanged. The later comparison uses a different folder.

"""
    items["start-here.txt"] = (intro + INSTRUCTIONS).encode()
    return bundle("independent", items)


def final_packet(cases, initial, panels, committed_digest):
    """The caller must independently verify the archived comparison and human authority."""
    import json
    from pathlib import Path
    require(digest(panels) == committed_digest, "changed comparison")
    require(audit(initial, cases)["complete"], "initial decisions missing or unusable")
    listed = decode(panels)
    index = {row["case"]["id"]:row for row in listed}
    require(set(cases) == set(index) and len(listed) == len(cases), "wrong comparison scope")
    items = materials(cases)
    items["responses.jsonl"] = initial
    items["conclude.py"] = Path(__file__).with_name("conclude.py").read_bytes()
    for n, uid in enumerate(sorted(cases), 1):
        row = index[uid]
        require(row["case"] == cases[uid], "source drift")
        display = [f"Item {n:02}    {uid}", cases[uid]["question"]]
        for key, label in (("first", "Submission A"), ("second", "Submission B")):
            item = row[key]
            require(item["id"] == uid, "wrong source")
            display.extend([label, json.dumps(item["steps"], ensure_ascii=False, indent=2)])
        items[f"comparisons/{n:02}.txt"] = ("\n\n".join(display)+"\n").encode()
        items[f"reasons/{n:02}.txt"] = b""
    intro = """Adjudicator · Comparison and final decisions

Use only this new folder. Never edit or replace the independent submission.
This folder includes a working copy of your independent decisions.
Use Python 3.10 or later. Open a terminal here and run

    python3 -B reader_tool.py

The reader may initially show all items as saved. Follow the review link.
For each number, inspect the original text and the two submitted judgments in
comparisons/NN.txt. They are suggestions. Resolve each item independently
on the sources, including agreements and negatives. Never import evidence
from another row, an official answer or an external source. Leave unresolved
issues explicit. If revising a record, save it in this local working copy.
Write the source-based reason for keeping or changing each decision in the
corresponding reasons/NN.txt as UTF-8 plain text. Even unchanged judgments
require this reason. Read all entries before closing the browser and stopping
the tool with Control-C. The original guide describes the evidence standard.
In this phase the two supplied submissions may be consulted and the return
file is decisions.jsonl. Disregard the initial-return instructions in the app.

Once finished run

    python3 -B conclude.py

Return only decisions.jsonl through the agreed private channel. Keep your
initial and final versions separate. No information is sent automatically.

"""
    items["start-here.txt"] = (intro + INSTRUCTIONS[INSTRUCTIONS.index("Source credit."):]).encode()
    return bundle("final", items)
