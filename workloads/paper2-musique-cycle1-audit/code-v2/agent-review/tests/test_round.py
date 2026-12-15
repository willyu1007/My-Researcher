"""Hermetic rehearsal with fictional inputs only, in a disposable tree."""
import io,json,unittest,sys,os
from contextlib import redirect_stdout
from tempfile import TemporaryDirectory
from pathlib import Path
from test_reader import C,ROW
import layout,reader,chain
os.environ.setdefault('P516_AGENT_STUDY','.')
import study

class Run(unittest.TestCase):
    def test_fictional_chain_refuses_premature_release_and_replays_both_reports(self):
        original=[study.D,study.P,study.H,study.F,study.PIN]
        try:
            with TemporaryDirectory() as td,redirect_stdout(io.StringIO()):
                root=study.D=Path(td)
                study.P=root/'private'
                study.H=root/'checks'
                study.F=root/'protocol'
                study.PIN=study.F/'before.json'
                for folder in (study.P,study.H,study.F):folder.mkdir()
                for name in ("reader.md","review.md"):
                    (study.F/name).write_text("Fictional test")
                # Keep the actual frame and all real receipts outside this test.
                cases,rows,packets={},{},{}
                for i in range(112):
                    k=f"f{i}"
                    c=cases[k]=dict(C,id=k)
                    s="XY"[i%2]
                    rows[k]=dict(side=s,pair=i//2+1,stratum=int(i>=48),links=[k],swap=i%2,
                                 sub=i//2,largest_source=True,prior_text=False,hops=2)
                    for z in ("a","b","j"):
                        name=s+z+str(i//28)
                        base=packets.setdefault(name,dict(role=z,side=s,keys=[],order={}))
                        base["keys"].append(k)
                        base["order"][k]=sorted(c["pool"])
                chain.write(study.PIN,dict(allocation=layout.ALLOC,sizes=layout.SIZES,
                          package=chain.hashes(root,[study.F/"reader.md"])))
                chain.write(study.P/"plan.json",dict(rows=rows,packets=packets))
                chain.write(study.P/"selected.json",cases)
                docs=[study.PIN,study.P/"plan.json",study.P/"selected.json"]
                chain.write(study.H/"draw.json",dict(hashes=chain.hashes(root,docs)))
                with self.assertRaises(FileNotFoundError):study.packets("independent")
                for phase in ("initial","independent","review"):
                    study.packets(phase)
                    for uid,pkt in study.todo(dict(packets=packets),phase).items():
                        path=study.location(phase,uid)
                        src=""
                        for j,k in enumerate(pkt["keys"],1):
                            if phase=="review":
                                src+=f"decide({j},'because {k}','VVXVVX')\n"
                            else:
                                src+=ROW.replace("put(1,",f"put({j},").replace("Named passenger",uid+k)+"\n"
                        (path/"work.txt").write_text(src)
                        reader.run(path,["seal"])
                        study.preserved(phase,uid,"reader_"+uid,layout.digest((path/"return.jsonl").read_bytes()),"synthetic")
                    study.collect(phase)
                    if phase!="independent":
                        study.report(phase)
                        study.report(phase,True)
                self.assertEqual(study.read(study.H/"post.json")["yield_by_reader"]["f"]["pair_sample_range"],[56,56])
                with self.assertRaises(ValueError):study.packets("review")
        finally:
            study.D,study.P,study.H,study.F,study.PIN=original
