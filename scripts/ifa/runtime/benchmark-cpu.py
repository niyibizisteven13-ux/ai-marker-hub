#!/usr/bin/env python3
"""Read-only CPU sizing and live inference benchmark; never modifies the service."""
import argparse, json, os, pathlib, subprocess, time, urllib.request

p = argparse.ArgumentParser()
p.add_argument("--benchmark", action="store_true", help="Run only during a quiet maintenance window")
args = p.parse_args()
unit = "ifa-afrique.service"
def prop(key):
    return subprocess.check_output(["systemctl","show",unit,"-p",key,"--value"], text=True).strip()
pid = int(prop("MainPID"))
if pid <= 0:
    raise SystemExit("IFA is not running")
cpus = len(os.sched_getaffinity(pid))
quota = prop("CPUQuotaPerSecUSec")
print(json.dumps({"available_logical_cpus":cpus,"cpu_quota":quota,
                  "cpu_weight":prop("CPUWeight"),"memory_high":prop("MemoryHigh"),
                  "memory_max":prop("MemoryMax")},indent=2))
# Report current thread arguments without printing the entire process command line.
argv = pathlib.Path(f"/proc/{pid}/cmdline").read_bytes().decode().split("\0")
for flag in ("-t","--threads","-tb","--threads-batch"):
    if flag in argv and argv.index(flag)+1<len(argv):
        print(flag, argv[argv.index(flag)+1])
print("Candidate thread counts (before quota adjustment):", sorted({1,max(1,cpus//2),min(4,cpus)}))
if args.benchmark:
    base = "http://127.0.0.1:18080"
    with urllib.request.urlopen(base+"/v1/models",timeout=5) as r:
        model=json.load(r)["data"][0]["id"]
    for i in range(3):
        body={"model":model,"messages":[{"role":"user","content":"Explain photosynthesis in simple English in five sentences."}],"max_tokens":96,"temperature":0,"cache_prompt":False}
        req=urllib.request.Request(base+"/v1/chat/completions",data=json.dumps(body).encode(),headers={"Content-Type":"application/json"})
        start=time.monotonic()
        with urllib.request.urlopen(req,timeout=180) as r:
            result=json.load(r)
        print(json.dumps({"trial":i+1,"wall_seconds":round(time.monotonic()-start,2),"timings":result.get("timings"),"usage":result.get("usage")}))
