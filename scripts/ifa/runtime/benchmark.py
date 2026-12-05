"""Measure actual CPU inference using the active local model. No score simulation."""
import json,time,urllib.request,statistics
def get(path):
    with urllib.request.urlopen("http://127.0.0.1:18080"+path,timeout=10) as r:return json.load(r)
model=get("/v1/models")["data"][0]["id"]
questions=["Muraho! Witwa nde?","Sobanura icyo amazi amaze ku buzima.","Niba mfite amakaramu 7 nkongeraho 5, ngira angahe?","Explain photosynthesis in simple English.","Explique la différence entre un verbe et un nom."]
rows=[]
for q in questions:
    req=urllib.request.Request("http://127.0.0.1:18080/v1/chat/completions",data=json.dumps({"model":model,"stream":True,"messages":[{"role":"system","content":"Uri IFA, umufasha wa Bwenge. Witwa IFA. Respond in the user's language."},{"role":"user","content":q}],"max_tokens":128}).encode(),headers={"Content-Type":"application/json"})
    start=time.monotonic();first=None;answer="";speed=None;done=False
    with urllib.request.urlopen(req,timeout=180) as response:
        for line in response:
            if not line.startswith(b"data: "):continue
            data=line[6:].strip()
            if data==b"[DONE]":done=True;break
            obj=json.loads(data)
            if obj.get("timings"):speed=obj["timings"].get("predicted_per_second")
            for c in obj.get("choices",[]):
                token=c.get("delta",{}).get("content")
                if token:
                    if first is None:first=time.monotonic()-start
                    answer+=token
    if not done or not answer.strip():raise RuntimeError("Incomplete response")
    rows.append({"question":q,"answer":answer,"first_token_seconds":first,"elapsed_seconds":time.monotonic()-start,"tokens_per_second":speed})
print(json.dumps({"model":model,"tests":rows,"summary":{"median_first_token_seconds":statistics.median(row["first_token_seconds"] for row in rows),"median_elapsed_seconds":statistics.median(row["elapsed_seconds"] for row in rows),"samples":len(rows)},"scope":"latency and manual quality review; not accuracy benchmark"},ensure_ascii=False,indent=2))
