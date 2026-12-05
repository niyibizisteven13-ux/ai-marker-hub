#!/usr/bin/env python3
"""Small reproducible exact-answer smoke benchmark, not a comprehensive intelligence score."""
import argparse
import json
import re
import statistics
import time
import unicodedata
import urllib.request

BASE = "http://127.0.0.1:18080"
CASES = [
    ("en-add", "en", "What is 37 + 48? Reply with the number only.", "85"),
    ("rw-add", "rw", "Bara 37 + 48. Subiza umubare gusa.", "85"),
    ("fr-add", "fr", "Calcule 37 + 48. Réponds uniquement par le nombre.", "85"),
    ("en-math", "en", "What is (12 + 8) / 4? Reply with the number only.", "5"),
    ("rw-math", "rw", "Bara (12 + 8) / 4. Subiza umubare gusa.", "5"),
    ("fr-math", "fr", "Calcule (12 + 8) / 4. Réponds uniquement par le nombre.", "5"),
    ("en-science", "en", "What is the chemical formula for water? Reply with the formula only.", "H2O"),
    ("rw-science", "rw", "Andika formule chimique y'amazi gusa.", "H2O"),
    ("fr-science", "fr", "Quelle est la formule chimique de l'eau ? Réponds uniquement par la formule.", "H2O"),
    ("en-follow", "en", "Repeat exactly the word KIVU, with no other text.", "KIVU"),
    ("rw-follow", "rw", "Andika ijambo KIVU gusa, nta kindi.", "KIVU"),
    ("fr-follow", "fr", "Écris exactement le mot KIVU, sans autre texte.", "KIVU"),
    ("en-logic", "en", "Every red box is closed. Box A is red. Is box A closed? Reply only YES or NO.", "YES"),
    ("rw-logic", "rw", "Agasanduku kose gatukura karafunze. Agasanduku A karatukura. Ese A karafunze? Subiza YEGO cyangwa OYA gusa.", "YEGO"),
    ("fr-logic", "fr", "Toutes les boîtes rouges sont fermées. La boîte A est rouge. Est-elle fermée ? Réponds uniquement OUI ou NON.", "OUI"),
    ("en-code", "en", "In Python, what does len([1, 2, 3]) return? Reply with the number only.", "3"),
    ("rw-code", "rw", "Muri Python, len([1, 2, 3]) isubiza iki? Andika umubare gusa.", "3"),
    ("fr-code", "fr", "En Python, que renvoie len([1, 2, 3]) ? Réponds uniquement par le nombre.", "3"),
    ("en-context", "en", "A fictional town called Luma has a library named Cedar. What is the library's name? Reply with the name only.", "Cedar"),
    ("rw-context", "rw", "Mu mujyi w'impimbano witwa Luma hari isomero ryitwa Cedar. Izina ry'isomero ni irihe? Subiza izina gusa.", "Cedar"),
    ("fr-context", "fr", "Dans la ville fictive Luma se trouve une bibliothèque appelée Cedar. Quel est son nom ? Réponds uniquement par le nom.", "Cedar"),
]
def normalize(s):
    return unicodedata.normalize("NFKC", s).strip().casefold().rstrip(".")
def read(path):
    with urllib.request.urlopen(BASE+path,timeout=10) as r:
        return json.load(r)
def evaluate(model, case):
    key,lang,prompt,expected=case
    body={"model":model,"messages":[{"role":"system","content":"Follow the user's requested format. Answer accurately."},{"role":"user","content":prompt}],"temperature":0,"max_tokens":64,"stream":True,"cache_prompt":False,"stream_options":{"include_usage":True}}
    request=urllib.request.Request(BASE+"/v1/chat/completions",data=json.dumps(body).encode(),headers={"Content-Type":"application/json"})
    start=time.monotonic(); first=None; answer=""; done=False; finish=None
    try:
        with urllib.request.urlopen(request,timeout=180) as response:
            for line in response:
                if not line.startswith(b"data:"):continue
                value=line[5:].strip()
                if value==b"[DONE]":done=True;break
                obj=json.loads(value)
                if obj.get("error"):raise RuntimeError("upstream error")
                for choice in obj.get("choices",[]):
                    token=choice.get("delta",{}).get("content") or ""
                    if token and first is None:first=time.monotonic()-start
                    answer+=token
                    finish=choice.get("finish_reason") or finish
        return {"id":key,"language":lang,"expected":expected,"answer":answer,"passed":done and finish=="stop" and normalize(answer)==normalize(expected),"first_seconds":first,"total_seconds":time.monotonic()-start,"finish":finish}
    except Exception as error:
        return {"id":key,"language":lang,"passed":False,"error":type(error).__name__}
def main():
    global BASE
    parser=argparse.ArgumentParser()
    parser.add_argument("--output",help="Optional local JSON report path")
    parser.add_argument("--port",type=int,default=18080,help="Loopback llama.cpp test port")
    parser.add_argument("--label",default="baseline",help="Operator-defined experiment label")
    args=parser.parse_args()
    if not 1024<=args.port<=65535:parser.error('Invalid loopback port')
    BASE=f'http://127.0.0.1:{args.port}'
    models=read("/v1/models")["data"]
    model=models[0]["id"]
    rows=[evaluate(model,c) for c in CASES]
    lat=[r["first_seconds"] for r in rows if r.get("first_seconds") is not None]
    summary={"passed":sum(r["passed"] for r in rows),"total":len(rows),"median_first_seconds":statistics.median(lat) if lat else None}
    summary["by_language"]={lang:{"passed":sum(r["passed"] for r in rows if r["language"]==lang),"total":sum(r["language"]==lang for r in rows)} for lang in ("en","rw","fr")}
    report={"experiment":args.label,"model":model,"scope":"21 public exact-answer smoke cases; not held-out training data or a frontier-model comparison","summary":summary,"cases":rows}
    value=json.dumps(report,ensure_ascii=False,indent=2)
    print(value)
    if args.output:
        with open(args.output,"w",encoding="utf-8") as f:f.write(value+"\n")
if __name__=="__main__":main()
