"""Optional consented ASR/TTS voice bridge; no second LLM or external inference."""
import json,os,sys,urllib.request
from pathlib import Path
sys.path.insert(0,os.environ["IFA_VOICE_CODE_DIR"])
from studio_voice_turn import run_turn
from studio_playground import evaluate

def evaluator(mode,path,question="",audio=None,voice="mugisha",history=None):
    if mode!="Text":return evaluate(mode,path,question=question,audio=audio,voice=voice,history=history)
    model=os.environ.get("IFA_LOCAL_MODEL_ID","ifa-afrique-4b")
    messages=[{"role":"system","content":"Uri IFA, umufasha wakozwe na Bwenge. Witwa IFA. Answer naturally in the user's language, briefly for speech."}]
    for row in history or []:messages.extend([{"role":"user","content":row["user"]},{"role":"assistant","content":row["assistant"]}])
    messages.append({"role":"user","content":question})
    req=urllib.request.Request("http://127.0.0.1:18080/v1/chat/completions",data=json.dumps({"model":model,"messages":messages,"stream":False,"max_tokens":160}).encode(),headers={"Content-Type":"application/json"})
    with urllib.request.urlopen(req,timeout=75) as response:result=json.load(response)
    if result.get("model")!=model:raise ValueError("Unexpected model")
    return {"answer":result["choices"][0]["message"]["content"]},None
if __name__=="__main__":
    try:
        asr=Path(os.environ["IFA_VOICE_ASR_CHECKPOINT"]);tts=Path(os.environ["IFA_VOICE_TTS_CHECKPOINT"])
        if not all(p.is_absolute() and p.is_file() for p in (asr,tts)):raise ValueError("Missing approved checkpoints")
        result=run_turn(json.loads(sys.stdin.buffer.read(5*1024*1024+1)),asr,os.environ.get("IFA_LOCAL_MODEL_ID","ifa-afrique-4b"),tts,evaluator)
        print(json.dumps(result,ensure_ascii=False))
    except Exception:
        print(json.dumps({"error":"Voice bridge failed; verify approved ASR/TTS and local language service"}));sys.exit(1)
