"""Real 15-minute candles from Binance's public market-data host: python candles.py out_dir. One file for each market: time, open, high, low, close, volume."""
import json, sys, time, urllib.request, struct, os
from concurrent.futures import ThreadPoolExecutor
OUT = sys.argv[1]; STEP = 900_000; START = 1577836800000; NOW = int(time.time() * 1000)
SYM = "BTCUSDT ETHUSDT BNBUSDT XRPUSDT ADAUSDT LTCUSDT LINKUSDT SOLUSDT DOGEUSDT AVAXUSDT DOTUSDT TRXUSDT ATOMUSDT BCHUSDT NEARUSDT EURUSDT GBPUSDT PAXGUSDT".split()
def page(sym, t):
    for k in range(6):
        try:
            with urllib.request.urlopen(f"https://data-api.binance.vision/api/v3/klines?symbol={sym}&interval=15m&limit=1000&startTime={t}", timeout=30) as r: return json.load(r)
        except Exception as e: err = e; time.sleep(2 ** k)
    raise err
def one(sym):
    t, rows = START, []
    while t < NOW:
        p = page(sym, t)
        if not p: break
        rows += [(k[0], *map(float, k[1:6])) for k in p if k[6] < NOW]; t = p[-1][0] + STEP
        if len(p) < 1000: break
    with open(f"{OUT}/{sym}.bin", "wb") as f:
        for r in rows: f.write(struct.pack("<6d", *r))
    print(sym, len(rows), time.strftime("%Y-%m-%d", time.gmtime(rows[0][0] / 1000)), time.strftime("%Y-%m-%d", time.gmtime(rows[-1][0] / 1000)), flush=True)
with ThreadPoolExecutor(6) as ex: list(ex.map(one, SYM))
