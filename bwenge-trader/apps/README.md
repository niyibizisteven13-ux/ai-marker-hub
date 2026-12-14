
### 1-minute chart

M1 now sits with the other timeframes (M1, M5, M15, H1, H4, D1; also on the phone layout and for the agent's `set_view`). It is offered on live data only (demo and file replays are built from 5-minute candles). The 1-minute candles are fetched once when you choose M1 (500 candles, about 8 hours), then built from the live ticks: the server forms the real 1-minute candle from the trades (`candle1`) and sends it with every tick, so the chart moves exactly like a 5-minute one and the countdown runs from 01:00. Without live ticks (no Finnhub key for gold) M1 is re-fetched every minute while it is selected, which uses one vendor request a minute; with ticks it uses none.

### Auto now draws too

Auto (next to Analyse) used to give only the verdict. Now, when a new signal appears, it gives the verdict **and** asks the agent to draw the key zones and levels around the signal and show its entry, stop and targets (the agent works from its measured tools; the risk checker still vets the plan). The answer appears in the chat tagged "Auto · new signal" (no made-up question from you), and the drawings join the AI layer. It runs once per signal, only while the market is open and the page is open, and uses credits for both calls. It works even if the chat is in plain (non-agent) mode.
