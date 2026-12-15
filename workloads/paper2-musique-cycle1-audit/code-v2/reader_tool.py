"""Local-only, no-dependency reader for one anonymous packet. Never loads a reference key."""
from pathlib import Path
import json
from html import escape
from urllib.parse import parse_qs
from http.server import BaseHTTPRequestHandler,HTTPServer
import os,sys,webbrowser,secrets
from check import cases
from measurement import adjudicable

ROOT=Path(__file__).resolve().parent
STORE=ROOT/"responses.jsonl"
CODES={"":"Choose","S":"Supported","M":"Missing evidence","I":"Inapplicable only","A":"Ambiguous","D":"Blocked","U":"Cannot judge"}
CONTRAST=("cue","target","other","value","refs","why")


def format_refs(refs):
    return "\n".join(" ".join(r[:-1])+" | "+r[-1] for r in refs)


def parse_refs(text):
    refs=[]
    for line in text.splitlines():
        if not line.strip():
            continue
        head,sep,q=line.partition("|")
        if not sep:
            raise ValueError("Each excerpt needs a paragraph ID followed by | and the exact text.")
        refs.append(head.split()+[q.removeprefix(" ")])
    return refs


def form_fields(record):
    rendered={}
    for n,g in enumerate(record.get("steps",[]),1):
        for key,val in g.items():
            if key=="contrast":
                for k,v in val.items():
                    rendered[f"{n}_x_{k}"]=format_refs(v) if k=="refs" else v
            elif key=="refs":
                rendered[f"{n}_refs"]=format_refs(val)
            elif key=="alternatives":
                rendered[f"{n}_alts"]=json.dumps(val,ensure_ascii=False)
            else:
                rendered[f"{n}_{key}"]=val
    return rendered


def parse_form(case,values):
    steps=[]
    for n in range(1,len(case["steps"])+1):
        def val(k):
            return values.get(f"{n}_{k}","").replace("\r\n","\n")
        g={"s":val("s"),"why":val("why").strip()}
        if val("value"):
            g["value"]=val("value")
        if val("refs").strip():
            g["refs"]=parse_refs(val("refs"))
        if val("alts").strip():
            g["alternatives"]=json.loads(val("alts"))
        if any(val("x_"+k).strip() for k in CONTRAST):
            g["contrast"]={k:(parse_refs(val("x_refs")) if k=="refs" else val("x_"+k)) for k in CONTRAST}
        steps.append(g)
    rec={"id":case["id"],"steps":steps}
    adjudicable(case,rec)
    return rec


def saved(path):
    if not path.exists():
        return {}
    rows=[json.loads(l) for l in path.read_text().splitlines()]
    items={r["id"]:r for r in rows}
    if len(items)!=len(rows):
        raise ValueError("duplicate submissions")
    return items


def commit(path,rows,index,values):
    record=parse_form(rows[index],values)
    stored=saved(path)
    if not set(stored)<={r["id"] for r in rows}:
        raise ValueError("Responses and packet differ.")
    stored[record["id"]]=record
    tmp=path.with_suffix(".pending")
    with tmp.open("w",encoding="utf-8") as f:
        for item in rows:
            if item["id"] in stored:
                print(json.dumps(stored[item["id"]],ensure_ascii=False),file=f)
        f.flush()
        os.fsync(f.fileno())
    tmp.replace(path)


STYLE="""
*{box-sizing:border-box}html{font:16px/1.5 system-ui;color:#173143;background:#f5f6f4}
body{max-width:1580px;margin:auto}header,footer{padding:16px 24px;background:#153044;color:white}
nav{display:flex;flex-wrap:wrap;gap:5px;padding:12px 24px}nav a{border-radius:4px;background:white;color:#445562;padding:3px 7px;text-decoration:none;font-size:14px}nav a.checked{background:#ceebde;color:#0e5640}nav a.current{color:white;background:#113448}
h1{font-family:Georgia,serif;font-weight:normal;font-size:23px;line-height:1.32;padding:0 24px;margin:3px 0 16px}
main{display:grid;grid-template-columns:53% 47%;height:calc(100vh - 232px);min-height:420px}
section,form{overflow:auto;padding:0 15px 20px 22px}article,fieldset{border:1px solid #ccd7d9;background:white;border-radius:8px;padding:15px 18px;margin:0 0 14px;min-width:0}
article{font:17px/1.6 Georgia,serif;overflow-wrap:anywhere;white-space:pre-wrap}
h2,h3,legend{font:600 16px/1.4 system-ui;color:#07625b;padding:0;margin:0 0 10px}
small{font-size:13px}label{display:block;margin-top:10px;font-size:14px;font-weight:550}
input,textarea,select,button{font:inherit;color:inherit;width:100%;padding:7px;border-radius:5px;border:1px solid #b0c1ca;background:white}textarea{resize:vertical;min-height:62px}
button{background:#00685a;color:white;cursor:pointer;font-weight:650}summary{color:#00685a;cursor:pointer;margin:12px 0}aside{background:#ffe7de;color:#8e2917;padding:10px 24px;overflow-wrap:anywhere}
pre{white-space:pre-wrap;font:15px/1.55 system-ui;overflow-wrap:anywhere}
footer{font-size:13px}a{color:inherit}
@media(max-width:760px){main{display:block;height:auto}section{height:44vh;margin-bottom:12px}form{overflow:visible}h1{font-size:20px}}
"""


def page(rows,i,v,token,done=(),error=""):
    c=rows[i]
    nav=""
    for j,r in enumerate(rows):
        status="current" if j==i else "checked" if r["id"] in done else ""
        nav+=f'<a class="{status}" href="/{j+1}">{j+1:02}</a>'
    src="".join(f'<article><h3>{escape(p)}　 {escape(a["title"])}</h3>{escape(a["body"])}</article>' for p,a in c["pool"].items())
    blocks=""
    for n,step in enumerate(c["steps"],1):
        def widget(k,title,lines=0):
            name=f"{n}_{k}"
            value=escape(v.get(name,""))
            inp=(f'<textarea name="{name}" rows="{lines}" spellcheck="false">{value}</textarea>' if lines
                 else f'<input name="{name}" value="{value}" spellcheck="false">')
            return f"<label>{title}{inp}</label>"
        opts="".join(f'<option value="{s}" {"selected" if v.get(str(n)+"_s")==s else ""}>{s} {label}</option>' for s,label in CODES.items())
        opened="open" if any(v.get(f"{n}_x_{k}") for k in CONTRAST) else ""
        x="".join(widget("x_"+k,title,3 if k in ("why","refs") else 0)
                  for k,title in zip(CONTRAST,("Exact cue in question","Target condition","Other condition","Competing literal value","Competing excerpts","Why inapplicable")))
        blocks+=f"""<fieldset><h2>{n}. {escape(step)}</h2><select required name="{n}_s" aria-label="Decision {n}">{opts}</select>
        {widget('why','Reason for this decision',2)}{widget('value','Literal value for S')}
        {widget('refs','Excerpts · one per line',3)}
        <details {opened}><summary>Document a conditional contrast</summary>{x}</details>
        <details><summary>Alternative witness bundles</summary>{widget('alts','Optional JSON list. See reader instructions.',3)}</details></fieldset>"""
    warn=f"<aside>{escape(error)}</aside>" if error else ""
    return f"""<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Source audit · {i+1:02}</title><style>{STYLE}</style></head><body>
    <header><b>Source audit</b>　 /　 {len(done)} of {len(rows)} saved　 ·　 <a href="/guide" target="_blank">Reader instructions ↗</a></header>
    <nav>{nav}</nav>{warn}<h1>{escape(c['question'])}</h1><main>
    <section aria-label="Source pool">{src}</section>
    <form method="post" action="/{i+1}" autocomplete="off"><input type="hidden" name="token" value="{token}">
    <p><small>Copy exact text. Use <b>p01 | excerpt</b> or <b>p01 title | exact title</b>. Save before navigating.</small></p>
    {blocks}<button>Check, save and continue</button></form></main>
    <footer>Local copy only. Green numbers indicate saved records. Complete all records and return only responses.jsonl to the study coordinator.</footer></body></html>"""


def available(rows,done):
    return next((i+1 for i,c in enumerate(rows) if c["id"] not in done),None)


def selection(path,n):
    if path.startswith("/") and len(path)<6 and path[1:].isascii() and path[1:].isdigit() and 1<=int(path[1:])<=n:
        return int(path[1:])-1
    return None


def serve():
    rows=cases()
    secret=secrets.token_hex(24)
    if not rows:
        raise ValueError("No packet")
    class Reader(BaseHTTPRequestHandler):
        def log_message(self,*args):
            pass

        def render(self,body,code=200):
            self.send_response(code)
            b=body.encode()
            self.send_header("Content-Type","text/html; charset=utf-8")
            self.send_header("Content-Length",str(len(b)))
            self.send_header("Cache-Control","no-store")
            self.send_header("Content-Security-Policy","default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'")
            self.end_headers()
            self.wfile.write(b)

        def redirect(self,path):
            self.send_response(303)
            self.send_header("Location",path)
            self.end_headers()

        def do_GET(self):
            if self.headers.get("Host")!=host:
                return self.send_error(403)
            if self.path=="/guide":
                guide=escape((ROOT/"reader.md").read_text())
                return self.render('<!DOCTYPE html><html><head><meta charset="utf-8"><title>Reader instructions</title><style>'+STYLE+'</style></head><body><article style="max-width:800px;margin:20px auto"><pre>'+guide+'</pre></article></body></html>')
            done=saved(STORE)
            if self.path=="/":
                first=available(rows,done)
                if first:
                    return self.redirect("/"+str(first))
                return self.render('<!DOCTYPE html><html><head><meta charset="utf-8"><title>Complete</title><style>'+STYLE+'</style></head><body><article><h2>All items saved locally</h2>Return only responses.jsonl to the coordinator. <a href="/1">Review entries</a></article></body></html>')
            idx=selection(self.path,len(rows))
            if idx is None:
                return self.send_error(404)
            return self.render(page(rows,idx,form_fields(done.get(rows[idx]["id"],{})),secret,done))

        def do_POST(self):
            idx=selection(self.path,len(rows))
            if idx is None or self.headers.get("Host")!=host or self.headers.get("Origin",url)!=url:
                return self.send_error(403)
            size=self.headers.get("Content-Length","0")
            if not size.isdigit() or len(size)>7 or int(size)>1000000:
                return self.send_error(413)
            raw=self.rfile.read(int(size)).decode("utf8",errors="replace")
            data={k:v[0] for k,v in parse_qs(raw).items()}
            if not secrets.compare_digest(data.get("token","").encode(),secret.encode()):
                return self.send_error(403)
            try:
                commit(STORE,rows,idx,data)
            except (ValueError,TypeError,KeyError) as e:
                return self.render(page(rows,idx,data,secret,saved(STORE),str(e)),422)
            return self.redirect("/")

    with HTTPServer(("127.0.0.1",0),Reader) as server:
        host=f"127.0.0.1:{server.server_port}"
        url="http://"+host
        print(f"Open {url}/ in a browser. Press Ctrl+C to close.",flush=True)
        if "--no-browser" not in sys.argv:
            webbrowser.open(url+"/")
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__=="__main__":
    serve()
