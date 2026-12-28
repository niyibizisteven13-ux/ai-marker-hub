// Runs the add-on. "test" plays both sides here; "live <address> <key> [real]" talks to a running Fidxtrade and prints what the pretend broker holds.
#include <functional>
Sim sim; S _Symbol = "XAUUSDm";
static std::function<std::string(const std::string&)> site; static int bad = 0;
static void ok(const char* what, bool yes, const std::string& more = "") { printf("%s %s %s\n", yes ? "PASS" : "FAIL", what, yes ? "" : more.c_str()); if (!yes) bad++; }
int WebRequest(const S&, const S& url, const S& headers, int, Arr<char>& data, Arr<char>& answer, S&) {
  std::string body(data.d.begin(), data.d.end()), out; 
  if (site) out = site(body); else {
    char f[] = "/tmp/fidxXXXXXX"; int fd = mkstemp(f); if (write(fd, body.data(), body.size()) < 0) return -1; close(fd); std::string auth = headers.v.substr(headers.v.find("Authorization")); auth = auth.substr(0, auth.find('\r'));
    std::string cmd = "curl -s -m 5 --noproxy '*' -H 'Content-Type: application/json' -H '" + auth + "' --data-binary @" + f + " '" + url.v + "'"; FILE* p = popen(cmd.c_str(), "r"); char b[4096]; size_t n; while ((n = fread(b, 1, 4096, p)) > 0) out.append(b, n); pclose(p); unlink(f);
  }
  if (out == "DOWN") return -1; answer.d.assign(out.begin(), out.end()); return 200;
}
static std::string last; static int serial = 0;
static std::string line(const std::string& what, const std::string& rest, const std::string& mark = Mark().v) { return "O|id" + std::to_string(++serial) + "|" + mark + "|" + what + "|XAUUSDm|" + rest + "\n"; }
/** Gives the add-on one line, then returns what it says back. */
static std::string play(const std::string& l) { last = ""; int k = 0; site = [&](const std::string& b) { if (++k == 1) return "OK|0\n" + l; last = b; return std::string("OK|0\n"); }; Sync(); Sync(); size_t i = last.find("\"did\""); return i == std::string::npos ? "" : last.substr(i, last.find(']', i) - i); }
static bool has(const std::string& s, const char* x) { return s.find(x) != std::string::npos; }
static std::string bot(const std::string& what, const std::string& rest, const std::string& tag, const std::string& more = "1", const std::string& mark = Mark().v) { return "P|id" + std::to_string(++serial) + "|" + mark + "|" + what + "|XAUUSDm|" + rest + "|" + tag + "|" + more + "\n"; }
static std::string tagFor(const char* kind, const char* id, char side, long minutes = 60) { return std::string(kind) + "-" + id + "-" + side + "-" + std::to_string(now() / 60 + minutes); }
static void fresh() { AllowBot = true; guarded = -100; beat += 10; std::string s = sim.sym; sim = Sim(); AllowTrading = true; }
static int test() {
  Key = "fdx_000000000000000000000000000000000000000000000000"; std::string r; const std::string buy = "B|0.1|4030.3|1|4020|4050|0";
  fresh(); AllowTrading = false; r = play(line("open", buy)); ok("off by default: nothing is sent", sim.sends == 0 && has(r, "Trading is off"), r);
  fresh(); sim.terminal = false; r = play(line("open", buy)); ok("needs MetaTrader's own switch", sim.sends == 0 && has(r, "Algo Trading"), r);
  fresh(); r = play(line("open", buy)); ok("opens with its stop and target", sim.pos.size() == 1 && sim.pos[0].sl == 4020 && sim.pos[0].tp == 4050 && has(r, "\"ok\":true") && has(r, "Bought 0.10 XAUUSDm at 4030.30"), r);
  { std::string l = line("open", buy); fresh(); play(l); play(l); ok("the same order never runs twice", sim.sends == 1); }
  fresh(); r = play(line("open", buy, "aaaaaaaaaaaaaaaaaaaaaaaa")); ok("another account is refused", sim.sends == 0 && has(r, "another account"), r);
  fresh(); r = play(line("open", "B|0.1|4030.3|1|0|0|0")); ok("no stop, no trade", sim.sends == 0 && has(r, "\"ok\":false"), r);
  fresh(); r = play(line("open", "B|0.1|4030.3|1|4040|0|0")); ok("a stop on the wrong side is refused", sim.sends == 0, r);
  fresh(); r = play(line("open", "B|0.5|4030.3|1|4020|0|0")); ok("too much risk is refused here too", sim.sends == 0 && has(r, "limit of 2.0%"), r);
  fresh(); sim.ask = 4032; r = play(line("open", buy)); ok("a price that moved is refused", sim.sends == 0 && has(r, "price moved"), r);
  fresh(); sim.deals.push_back({1, 2, true, false, 1, -600, now()}); sim.balance = 9400; r = play(line("open", buy)); ok("the day's loss limit holds", sim.sends == 0 && has(r, "loss limit"), r);
  fresh(); for (int i = 0; i < 5; i++) sim.pos.push_back({(unsigned long)i + 1, true, .01, 4030, 4000, 0, now()}); r = play(line("open", buy)); ok("the most open trades holds", sim.sends == 0 && has(r, "limit of 5"), r);
  fresh(); sim.hedging = false; sim.pos.push_back({9, true, .01, 4030, 4000, 0, now()}); r = play(line("open", "S|0.1|4030|1|4040|0|0")); ok("a netting account is not turned round", sim.sends == 0 && has(r, "one trade per market"), r);
  fresh(); sim.dropStop = true; r = play(line("open", buy)); ok("a stop the broker dropped is put back", sim.pos.size() == 1 && sim.pos[0].sl == 4020 && sim.sends == 2, r);
  fresh(); sim.silent = true; r = play(line("open", buy)); ok("no answer from the broker is said as not known", has(r, "\"sure\":false") && sim.sends == 1, r);
  fresh(); sim.refuse = 10019; r = play(line("open", buy)); ok("no money is said plainly", has(r, "Not enough free margin"), r);
  fresh(); play(line("open", buy)); { std::string t = std::to_string(sim.pos[0].ticket); r = play(line("change", "B|0.1|4030|0|4030.5|4060|" + t)); ok("moves the stop and target", sim.pos[0].sl == 4030.5 && sim.pos[0].tp == 4060, r); sim.pos[0].sl = 4000; for (int i = 0; i < 6; i++) sim.pos.push_back({(unsigned long)i + 1, true, .01, 4030, 4000, 0, now()}); r = play(line("close", "B|0.1|4030|8|0|0|" + t)); ok("closing works past every limit", sim.pos.size() == 6 && has(r, "Closed 0.10"), r); r = play(line("close", "B|0.1|4030|8|0|0|" + t)); ok("closing twice says it is closed", has(r, "no longer open"), r); }
  fresh(); { std::vector<std::string> got; int k = 0; std::string l = line("open", buy); site = [&](const std::string& b) { got.push_back(b); k++; return k == 1 ? "OK|0\n" + l : k == 2 ? std::string("DOWN") : std::string("OK|0\n"); }; Sync(); Sync(); Sync(); Sync(); ok("an answer that got lost is told again, once", !has(got[0], "\"did\"") && has(got[1], "\"did\"") && has(got[2], "\"did\"") && !has(got[3], "\"did\"") && sim.sends == 1); }
  fresh(); { std::string b2; int k = 0; site = [&](const std::string& b) { if (++k == 2) b2 = b; return std::string("OK|0\nQ|XAUUSDm\n"); }; Sync(); Sync(); ok("sends the price while a ticket is open", has(b2, "\"quote\":{\"name\":\"XAUUSDm\"") && has(b2, "\"worth\":1.00000000") && hurry, b2); }
  // The bot's waiting orders.
  const std::string up = "B|0.1|4035|4025|4055|0", down = "S|0.1|4025|4035|4005|0"; const char* A = "0a1b2c3d";
  fresh(); AllowBot = false; r = play(bot("place", up, tagFor("FXO", A, 'B'))); ok("bot: off by default, even with trading on", sim.sends == 0 && has(r, "AllowBot"), r);
  fresh(); AllowTrading = false; r = play(bot("place", up, tagFor("FXO", A, 'B'))); ok("bot: needs trading on as well", sim.sends == 0 && has(r, "AllowTrading"), r);
  fresh(); r = play(bot("place", up, tagFor("FXO", A, 'B')) + bot("place", down, tagFor("FXO", A, 'S'))); ok("bot: places a buy stop and a sell stop, with stop, target, end time and its mark", sim.ord.size() == 2 && sim.pos.empty() && sim.ord[0].sl == 4025 && sim.ord[0].tp == 4055 && sim.ord[0].until > now() && sim.ord[0].magic == 7304126 && has(r, "Buy stop 0.10 XAUUSDm at 4035.00") && has(r, "\"ticket\":\"7001\""), r);
  ok("bot: tells Fidxtrade what waits", has(last, "\"wait\":[{\"id\":\"7001\"") && has(last, "\"bot\":true"), last);
  moveTo(4035.2, 4035.5); beat++; Guard(); ok("bot: one fills, the other goes, with no word from Fidxtrade", sim.pos.size() == 1 && sim.ord.empty() && sim.pos[0].open == 4035.5);
  r = play(bot("place", down, tagFor("FXO", A, 'S'))); ok("bot: the other half cannot come back after a fill", sim.ord.empty() && has(r, "other order already filled"), r);
  { std::string t = std::to_string(sim.pos[0].ticket); ok("bot: the open trade keeps its mark", has(last, "\"tag\":\"FXO-0a1b2c3d-B-"), last); sim.pos.push_back({99, true, .1, 4030, 4000, 0, now(), "", 0}); r = play(bot("close", "B|0.1|0|0|0|99", tagFor("FXO", A, 'B'))); ok("bot: cannot close a trade of the person", sim.pos.size() == 2 && has(r, "not a trade of the bot"), r); r = play(bot("close", "B|0.1|0|0|0|" + t, tagFor("FXO", A, 'B'))); ok("bot: closes its own trade", sim.pos.size() == 1 && has(r, "Closed 0.10"), r); }
  fresh(); play(bot("place", up, tagFor("FXI", A, 'B')) + bot("place", down, tagFor("FXI", A, 'S'))); moveTo(4035.2, 4035.5); beat++; Guard(); ok("bot: orders on their own stay when the other fills", sim.pos.size() == 1 && sim.ord.size() == 1);
  fresh(); sim.expires = false; sim.returnFill = false; play(bot("place", up, tagFor("FXO", A, 'B', 5))); ok("bot: a broker without end times still takes it", sim.ord.size() == 1 && sim.ord[0].until == 0); sim.skew = 400; beat += 10; Guard(); ok("bot: and the add-on takes it off on time", sim.ord.empty());
  fresh(); { std::string l = bot("place", up, tagFor("FXO", A, 'B')); play(l); play(l); ok("bot: the same order never runs twice", sim.sends == 1); r = play(bot("place", up, l.substr(l.find("FXO"), l.rfind('|') - l.find("FXO")))); ok("bot: the same plan never waits twice", sim.ord.size() == 1 && has(r, "already there"), r); std::string t = std::to_string(sim.ord[0].ticket); r = play(bot("remove", "B|0|0|0|0|" + t, tagFor("FXO", A, 'B'))); ok("bot: takes an order off", sim.ord.empty() && has(r, "taken off"), r); r = play(bot("remove", "B|0|0|0|0|" + t, tagFor("FXO", A, 'B'))); ok("bot: taking it off twice says so", has(r, "no longer waiting"), r); }
  fresh(); sim.ord.push_back({55, true, .1, 4040, 0, 0, 0, "mine", 0}); r = play(bot("remove", "B|0|0|0|0|55", tagFor("FXO", A, 'B'))); ok("bot: cannot take off an order of the person", sim.ord.size() == 1 && has(r, "not an order of the bot"), r);
  fresh(); r = play(bot("place", "B|0.5|4035|4025|4055|0", tagFor("FXO", A, 'B'))); ok("bot: too much risk is refused here too", sim.sends == 0 && has(r, "limit of 2.0%"), r);
  fresh(); r = play(bot("place", "B|0.1|4030.4|4025|4055|0", tagFor("FXO", A, 'B'))); ok("bot: too close to the price is refused", sim.sends == 0 && has(r, "too close"), r);
  fresh(); r = play(bot("place", up, tagFor("FXO", A, 'B'), "0.1")); ok("bot: a wide spread is refused", sim.sends == 0 && has(r, "spread"), r);
  fresh(); sim.balance = 300; r = play(bot("place", "B|0.5|4035|4034.9|4055|0", tagFor("FXO", A, 'B'))); ok("bot: not enough margin is refused", sim.sends == 0 && (has(r, "margin") || has(r, "too close")), r);
  fresh(); sim.deals.push_back({1, 2, true, false, 1, -600, now()}); sim.balance = 9400; r = play(bot("place", up, tagFor("FXO", A, 'B'))); ok("bot: the day's loss limit holds", sim.sends == 0 && has(r, "loss limit"), r);
  fresh(); sim.hedging = false; sim.pos.push_back({9, true, .01, 4030, 4000, 0, now()}); r = play(bot("place", down, tagFor("FXO", A, 'S'))); ok("bot: a netting account is not turned round", sim.sends == 0 && has(r, "one trade per market"), r);
  fresh(); sim.silent = true; r = play(bot("place", up, tagFor("FXO", A, 'B'))); ok("bot: no answer is said as not known", has(r, "\"sure\":false") && sim.sends == 1, r);
  fresh(); r = play(bot("place", up, tagFor("FXO", A, 'B'), "1", "aaaaaaaaaaaaaaaaaaaaaaaa")); ok("bot: another account is refused", sim.sends == 0 && has(r, "another account"), r);
  fresh(); { std::string b2; int k = 0; site = [&](const std::string& b) { if (++k == 2) b2 = b; return std::string("OK|0\nW|XAUUSDm\n"); }; hurry = false; Sync(); Sync(); ok("bot: follows its markets without hurrying", has(b2, "\"quotes\":[{\"name\":\"XAUUSDm\"") && !hurry, b2); }
  fresh(); removed = 0; { int asks = 0; site = [&](const std::string&) { asks++; return std::string("OK|0\n"); }; OnInit(); beat = 0; OnTimer(); int had = asks; GlobalVariableSet("fidx_chart", 1); beat = 0; OnTimer(); ok("a second chart takes over, the first stops at once", had == 1 && asks == 1 && removed == 1); }
  printf(bad ? "%d failed\n" : "all good\n", bad); return bad ? 1 : 0;
}
int main(int n, char** a) {
  if (n > 1 && !strcmp(a[1], "test")) return test(); if (n < 4) return 2;
  Address = a[2]; Key = a[3]; AllowTrading = true; AllowBot = !getenv("SIM_NOBOT"); if (const char* m = getenv("SIM_BALANCE")) sim.balance = atof(m); if (const char* n = getenv("SIM_SYMBOL")) { sim.sym = n; _Symbol = n; } sim.real = n > 4 && !strcmp(a[4], "real"); OnInit(); std::string was;
  for (long i = 0; i < 4000; i++) { { double want = 0; if (const char* pf = getenv("SIM_PRICE")) { if (FILE* f = fopen(pf, "r")) { if (fscanf(f, "%lf", &want) != 1) want = 0; fclose(f); } } double b = want > 0 ? want : 4030 + (i % 5) * .05; size_t had = sim.pos.size() + sim.ord.size(); moveTo(b, b + .3); if (had != sim.pos.size() + sim.ord.size()) OnTrade(); } OnTimer(); std::string s = status.v; for (auto& o : sim.ord) { char b[200]; snprintf(b, 200, " | waits %lu %s %.2f at %.2f sl %.2f tp %.2f %s", o.ticket, o.buy ? "buy" : "sell", o.lots, o.price, o.sl, o.tp, o.note.c_str()); s += b; } for (auto& p : sim.pos) { char b[160]; snprintf(b, 160, " | %lu %s %.2f sl %.2f tp %.2f", p.ticket, p.buy ? "buy" : "sell", p.lots, p.sl, p.tp); s += b; } if (s != was) { printf("%s\n", s.c_str()); fflush(stdout); was = s; } usleep(250000); }
}
