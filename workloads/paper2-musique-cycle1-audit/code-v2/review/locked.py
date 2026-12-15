"""Read the existing development record. Never create, resample, or dispatch a packet."""
import json
import sys
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile

CODE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(CODE))
import sample
from sample import HERE, READERS, pack
from analysis_q2 import verify

LOCKS = {
    "protocol/lock.sha256": "eddc59bd658b3899b4a5f7a29c014e16957b5708185ba14b588e40b29c3f221e",
    "protocol/review-lock.sha256": "f141523bcbea438b9ff8a3352cfb5f6e246a9e1db5e726e761abe5ab0272991d",
    "private/receipts.sha256": "1317d7f04203d4994fe7edd8b0c24d0d64768f773c02c7af4ab37c30e467f807",
}
ARCHIVES = {
    "cedar": "50b1dae088b95b0f71bd12fb5e1198042c212d4b2dbe05009728b5e4d208afdc",
    "maple": "45afadffe22ec20c002131ec1271afaaa549b138254849e908de654a028af1f1",
    "birch": "f8fb52e19314793d654d595b8dddda1bd6e3919f101786dd4723806490d76803",
    "elm": "bf8168d137536ba47e55c5d760df25dcc4a4b5d427cd3ba873e097395acad58c",
}
TOOLS = {
    "reader_tool.py": "0b98cb771b225b4587bd3159c5819ec32ed15d74e1d0187d3275657fa93b1242",
    "analysis_q2.py": "c13b9604f62a64f9c183e13a9b29ca0171af2ee2f62c4bbb367c3766578bed68",
    "human_round.py": "9a1de1bda0a58b4a74a775eafc4ff4280d56b51349fec8d4907aed5ede9fe041",
    "measurement.py": "aca71fedbdecaef8cf0fbea4b5825758fb6974983e139814f98e592ef7e6d896",
    "check.py": "177e95ff8137de74e66fd0699b5be25985afa75582cc5f88a8496aad6b41c185",
}


def digest(data):
    return sha256(data).hexdigest()


def require(ok, why):
    if not ok:
        raise ValueError(why)


def sources():
    for name, expected in LOCKS.items():
        verify(name, expected)
    for name, expected in TOOLS.items():
        for root in (CODE, HERE):
            require(digest((root/name).read_bytes()) == expected, f"changed tool {name}")
    require(digest((CODE/"sample.py").read_bytes()) ==
            "4c5169b26c2a5865412c61e7fcd45823f35b269dda9c2a5761b770ad7f224482", "changed sampling code")
    data, links, _ = sample.prepare()
    require(links == json.loads((HERE/"private/key.json").read_bytes()), "changed allocation")
    packets = {}
    for name, side in READERS.items():
        path = HERE/"packets"/(name + ".zip")
        require(digest(path.read_bytes()) == ARCHIVES[name], "changed reader archive")
        expected = {i for i, v in links.items() if v["side"] == side}
        with ZipFile(path) as packet:
            require(packet.testzip() is None and len(packet.namelist()) == 30, "bad archive")
            index = packet.read(name + "/integrity.sha256").decode().splitlines()
            require(len(index) == 29, "bad internal index")
            for line in index:
                wanted, member = line.split("  ", 1)
                content = packet.read(name + "/" + member)
                require(digest(content) == wanted, "unexpected inner file")
            rows = [json.loads(packet.read(f"{name}/cases/{j:02d}.json")) for j in range(1, 25)]
            ids = {r["id"] for r in rows}
            require(len(ids) == 24 and ids == expected and all(data[r["id"]] == r for r in rows),
                    "unexpected archive cases")
            packets[name] = ids
    return data, links, packets
