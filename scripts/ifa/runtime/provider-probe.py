"""Operator-only live smoke test; never calls a paid model or executes a real tool."""
import json,time,urllib.request,sys
URL="http://127.0.0.1:18080"
def get(path):
    with urllib.request.urlopen(URL+path,timeout=5) as r:return json.load(r)
models=get("/v1/models")["data"]
model=models[0]["id"]
assert model.startswith("ifa-afrique-4b"),model
def run(prompt,tools=None,messages=None):
    body={"model":model,"messages":messages or [{"role":"system","content":"You are IFA, a concise assistant. Use tools only when asked."},{"role":"user","content":prompt}],"max_tokens":128,"stream":True,"temperature":0,"stream_options":{"include_usage":True}}
    if tools:body.update(tools=tools,tool_choice="auto")
    request=urllib.request.Request(URL+"/v1/chat/completions",data=json.dumps(body).encode(),headers={"Content-Type":"application/json"})
    start=time.monotonic();first=None;answer="";calls={};usage={};done=False;finish=None
    with urllib.request.urlopen(request,timeout=180) as r:
        for line in r:
            if not line.startswith(b"data: "):continue
            raw=line[6:].strip()
            if raw==b"[DONE]":done=True;break
            d=json.loads(raw)
            assert not d.get("error"),d.get("error")
            if d.get("usage"):usage=d["usage"]
            for c in d.get("choices",[]):
                delta=c.get("delta",{});token=delta.get("content")
                if token:
                    if first is None:first=time.monotonic()-start
                    answer+=token
                for tc in delta.get("tool_calls",[]):
                    if first is None:first=time.monotonic()-start
                    row=calls.setdefault(tc.get("index",0),{"id":"","name":"","args":""})
                    row["id"]+=tc.get("id") or ""
                    row["name"]+=(tc.get("function") or {}).get("name") or ""
                    row["args"]+=(tc.get("function") or {}).get("arguments") or ""
                finish=c.get("finish_reason") or finish
    assert done and finish and (answer.strip() or calls),"Incomplete stream"
    result={"answer":answer,"calls":list(calls.values()),"usage":usage,"first_token_seconds":round(first-start,2) if first else None,"seconds":round(time.monotonic()-start,2),"finish":finish}
    print(json.dumps(result,ensure_ascii=False),flush=True);return result
print("Model:",model)
run("Muraho! Sobanura icyo IFA ari cyo mu magambo make.")
run("Explain photosynthesis in two sentences.")
tools=[{"type":"function","function":{"name":"create_text_file","description":"Create a downloadable text file when the user explicitly requests it.","parameters":{"type":"object","properties":{"fileName":{"type":"string"},"content":{"type":"string"}},"required":["fileName","content"]}}}]
prompt="Create a downloadable text file called hello.txt containing exactly Hello IFA. Call create_text_file now."
r=run(prompt,tools)
assert len(r["calls"])==1,"Tool calling not verified"
c=r["calls"][0];assert c["id"] and c["name"]=="create_text_file"
assert json.loads(c["args"])=={"fileName":"hello.txt","content":"Hello IFA"},"Unexpected arguments"
# Simulate a successful observation. No file writes or actions are performed.
messages=[{"role":"system","content":"Use the tool only as requested; report its actual result."},{"role":"user","content":prompt},{"role":"assistant","content":r["answer"] or None,"tool_calls":[{"id":c["id"],"type":"function","function":{"name":c["name"],"arguments":c["args"]}}]},{"role":"tool","tool_call_id":c["id"],"name":c["name"],"content":"Successfully created hello.txt (simulated probe result)."}]
final=run("",tools,messages)
assert final["answer"].strip() and not final["calls"],"Agent did not stop after tool result"
print("PASS: native streaming + one synthetic function call + tool observation. No paid API calls or actual tool actions.")
