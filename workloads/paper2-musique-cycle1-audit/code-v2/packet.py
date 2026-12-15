"""Export clean offline packets. No network access, distribution or participant assignment."""
from analysis_q2 import verify
from sample import CODE,HERE,READERS
from pathlib import Path
from zipfile import ZipFile,ZIP_DEFLATED,ZipInfo
from hashlib import sha256

INSTRUCTIONS="""Source audit Q2.0

Work only with this packet. Read reader.md in full before starting.
Keep the directory together. On a machine with Python 3.10 or later, open Terminal
in the unzipped folder and run

    python3 -B reader_tool.py

The browser connects only to a temporary local port on this machine. If the page
does not open, use the address printed in Terminal. Read all sources and answer
every step. Use one line per excerpt beginning with its ID, for example

    p01 | exact unique body excerpt
    p01 title | exact title

The optional alternate-witness field takes a JSON list of value and refs pairs
in the notation of reader.md. Leave all optional fields empty when not used.
Save each complete item before navigating. The record is stored locally in
responses.jsonl, next to this file. Restart the same command to resume.
Use a single browser tab and instance. After the last record, close the page
and press Control-C. Check the packet using

    python3 -B check.py

Return only the final responses.jsonl through the agreed private study channel.
The program never sends it. No external search, AI assistance or discussion with
other readers. Tell the coordinator outside the answers if any item is familiar.

Source credit. Trivedi, Balasubramanian, Khot and Sabharwal, MuSiQue (TACL 2022).
https://aclanthology.org/2022.tacl-1.31/
Local dataset policy records CC BY 4.0, https://creativecommons.org/licenses/by/4.0/
Source mirror https://huggingface.co/datasets/bdsaglam/musique .
The packet selects and shuffles development examples, removes original identifiers
and answer annotations, and preserves the supplied source titles and text.
Do not access source sites during the task.
"""


def distribute(dest):
    verify("protocol/lock.sha256","eddc59bd658b3899b4a5f7a29c014e16957b5708185ba14b588e40b29c3f221e")
    dest.mkdir(parents=True,exist_ok=True)
    paths=[]
    for reader in READERS:
        folder=HERE/"human"/reader
        names=["check.py","measurement.py","reader.md"]+[f"cases/{i:02d}.json" for i in range(1,25)]
        members={name:(folder/name).read_bytes() for name in names}
        members["start-here.txt"]=INSTRUCTIONS.encode()
        members["reader_tool.py"]=(CODE/"reader_tool.py").read_bytes()
        members["integrity.sha256"]="".join(sha256(b).hexdigest()+"  "+f+"\n" for f,b in sorted(members.items())).encode()
        path=dest/(reader+".zip")
        with ZipFile(path,"w") as z:
            for name,body in sorted(members.items()):
                z.writestr(ZipInfo(reader+"/"+name,date_time=(2026,12,13,0,0,0)),body,compress_type=ZIP_DEFLATED)
        paths.append(path)
    return paths


if __name__=="__main__":
    import argparse
    parser=argparse.ArgumentParser()
    parser.add_argument("--out",required=True,type=Path)
    target=parser.parse_args().out
    target.mkdir(parents=True,exist_ok=False)
    for path in distribute(target):
        print(sha256(path.read_bytes()).hexdigest(),path.name)
