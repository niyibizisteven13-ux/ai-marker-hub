// Just enough of MetaTrader 5 to run Fidxtrade.mq5 as an ordinary program, with a pretend broker behind it. For tests only.
#pragma once
#include <cmath>
#include <cstdarg>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <ctime>
#include <map>
#include <string>
#include <unistd.h>
#include <vector>
typedef unsigned char uchar; typedef unsigned short ushort; typedef long datetime; typedef int color;
struct S { std::string v; S() {} S(const char* c) : v(c) {} S(const std::string& c) : v(c) {} S& operator+=(const S& o) { v += o.v; return *this; } };
inline S operator+(const S& a, const S& b) { return S(a.v + b.v); } inline bool operator==(const S& a, const S& b) { return a.v == b.v; } inline bool operator!=(const S& a, const S& b) { return a.v != b.v; }
template <class T> struct Arr { std::vector<T> d; T& operator[](long i) { if (i < 0 || i >= (long)d.size()) { fprintf(stderr, "array out of range %ld of %zu\n", i, d.size()); abort(); } return d[i]; } };
template <class T> int ArraySize(Arr<T>& a) { return (int)a.d.size(); } template <class T> int ArrayResize(Arr<T>& a, int n, int = 0) { a.d.resize(n); return n; }
template <class T> bool ArrayRemove(Arr<T>& a, int from, int n) { if (from + n > (int)a.d.size()) n = (int)a.d.size() - from; a.d.erase(a.d.begin() + from, a.d.begin() + from + n); return true; }
template <class T> void ZeroMemory(T& x) { x = T(); }
enum { INIT_SUCCEEDED = 0, INIT_FAILED = 1, WHOLE_ARRAY = -1, CP_UTF8 = 65001, CRYPT_HASH_SHA256 = 4 };
enum { ACCOUNT_LOGIN, ACCOUNT_COMPANY, ACCOUNT_SERVER, ACCOUNT_CURRENCY, ACCOUNT_TRADE_MODE, ACCOUNT_LEVERAGE, ACCOUNT_BALANCE, ACCOUNT_EQUITY, ACCOUNT_MARGIN, ACCOUNT_MARGIN_FREE, ACCOUNT_TRADE_ALLOWED, ACCOUNT_TRADE_EXPERT, ACCOUNT_MARGIN_MODE, ACCOUNT_TRADE_MODE_REAL = 2, ACCOUNT_MARGIN_MODE_RETAIL_HEDGING = 2 };
enum { TERMINAL_CONNECTED, TERMINAL_TRADE_ALLOWED, MQL_TRADE_ALLOWED };
enum { POSITION_MAGIC = 100, POSITION_COMMENT }; enum { DEAL_MAGIC = 100, DEAL_COMMENT }; enum { SYMBOL_EXPIRATION_MODE = 100, SYMBOL_EXPIRATION_SPECIFIED = 4 };
enum { ORDER_TYPE, ORDER_MAGIC, ORDER_COMMENT, ORDER_SYMBOL, ORDER_VOLUME_CURRENT, ORDER_PRICE_OPEN, ORDER_SL, ORDER_TP, ORDER_TIME_EXPIRATION };
enum { ORDER_TIME_GTC, ORDER_TIME_DAY, ORDER_TIME_SPECIFIED };
enum { POSITION_SYMBOL, POSITION_TYPE, POSITION_VOLUME, POSITION_PRICE_OPEN, POSITION_PRICE_CURRENT, POSITION_SL, POSITION_TP, POSITION_PROFIT, POSITION_SWAP, POSITION_TIME_MSC, POSITION_TICKET, POSITION_TYPE_BUY = 0 };
enum { DEAL_TYPE, DEAL_POSITION_ID, DEAL_TIME_MSC, DEAL_SYMBOL, DEAL_VOLUME, DEAL_PROFIT, DEAL_SWAP, DEAL_COMMISSION, DEAL_FEE, DEAL_ENTRY, DEAL_TYPE_BUY = 0, DEAL_TYPE_SELL = 1, DEAL_ENTRY_IN = 0 };
enum { SYMBOL_DIGITS, SYMBOL_TRADE_TICK_SIZE, SYMBOL_TRADE_TICK_VALUE, SYMBOL_TRADE_TICK_VALUE_LOSS, SYMBOL_VOLUME_STEP, SYMBOL_VOLUME_MIN, SYMBOL_VOLUME_MAX, SYMBOL_TRADE_STOPS_LEVEL, SYMBOL_POINT, SYMBOL_FILLING_MODE, SYMBOL_FILLING_FOK = 1, SYMBOL_FILLING_IOC = 2 };
enum ENUM_ORDER_TYPE_FILLING { ORDER_FILLING_FOK, ORDER_FILLING_IOC, ORDER_FILLING_RETURN }; enum ENUM_ORDER_TYPE { ORDER_TYPE_BUY, ORDER_TYPE_SELL, ORDER_TYPE_BUY_LIMIT, ORDER_TYPE_SELL_LIMIT, ORDER_TYPE_BUY_STOP, ORDER_TYPE_SELL_STOP, ORDER_TYPE_BUY_STOP_LIMIT, ORDER_TYPE_SELL_STOP_LIMIT }; enum ENUM_TRADE_REQUEST_ACTIONS { TRADE_ACTION_NONE, TRADE_ACTION_DEAL, TRADE_ACTION_SLTP, TRADE_ACTION_PENDING, TRADE_ACTION_REMOVE };
enum { TRADE_RETCODE_INVALID_FILL = 10030 }; enum { TRADE_RETCODE_REQUOTE = 10004, TRADE_RETCODE_PLACED = 10008, TRADE_RETCODE_DONE = 10009, TRADE_RETCODE_DONE_PARTIAL = 10010, TRADE_RETCODE_TIMEOUT = 10012, TRADE_RETCODE_MARKET_CLOSED = 10018, TRADE_RETCODE_NO_MONEY = 10019, TRADE_RETCODE_PRICE_CHANGED = 10020, TRADE_RETCODE_PRICE_OFF = 10021, TRADE_RETCODE_NO_CHANGES = 10025, TRADE_RETCODE_CONNECTION = 10031 };
enum { OBJ_LABEL, OBJ_HLINE, OBJPROP_CORNER, OBJPROP_XDISTANCE, OBJPROP_YDISTANCE, OBJPROP_FONTSIZE, OBJPROP_SELECTABLE, OBJPROP_HIDDEN, OBJPROP_FONT, OBJPROP_COLOR, OBJPROP_TEXT, OBJPROP_STYLE, OBJPROP_BACK, OBJPROP_PRICE, OBJPROP_TOOLTIP, CORNER_LEFT_UPPER, STYLE_DOT, CHART_COLOR_FOREGROUND };
struct MqlTick { double bid = 0, ask = 0; };
struct MqlTradeRequest { ENUM_TRADE_REQUEST_ACTIONS action{}; unsigned long magic = 0; S symbol; double volume = 0, price = 0, sl = 0, tp = 0; unsigned long deviation = 0; ENUM_ORDER_TYPE type{}; ENUM_ORDER_TYPE_FILLING type_filling{}; S comment; unsigned long position = 0, order = 0; int type_time = 0; long expiration = 0; };
struct MqlTradeResult { unsigned retcode = 0; unsigned long deal = 0, order = 0; double volume = 0, price = 0; S comment; }; struct MqlTradeCheckResult { unsigned retcode = 0; S comment; };

// The pretend broker: one gold market, a hedging account, and switches for what can go wrong.
struct Pos { unsigned long ticket; bool buy; double lots, open, sl, tp; long time; std::string note; long magic = 0; }; struct Deal { unsigned long ticket, pos; bool buy, in; double lots, net; long time; std::string note; long magic = 0; };
struct Ord { unsigned long ticket; bool buy; double lots, price, sl, tp; long until; std::string note; long magic; };
struct Sim { double balance = 10000, bid = 4030.00, ask = 4030.30; long login = 5551234; bool real = false, terminal = true, expert = true, hedging = true, dropStop = false, silent = false; unsigned refuse = 0; int sends = 0; std::vector<Pos> pos; std::vector<Deal> deals; unsigned long next = 7001; int sel = -1; std::string sym = "XAUUSDm"; std::vector<std::string> prints; std::vector<Ord> ord; int osel = -1; bool expires = true, returnFill = true; long skew = 0; };
extern Sim sim; extern S _Symbol;
inline std::map<std::string, double> globals; inline int removed = 0; inline void GlobalVariableSet(const S& n, double v) { globals[n.v] = v; } inline double GlobalVariableGet(const S& n) { return globals[n.v]; } inline bool GlobalVariableCheck(const S& n) { return globals.count(n.v) > 0; }
inline void Print(const S& a) { sim.prints.push_back(a.v); } inline long TimeLocal() { return time(nullptr); } inline unsigned GetTickCount() { static unsigned n = 0; return ++n; } inline void ExpertRemove() { removed++; }
inline double profitOf(const Pos& p) { return (p.buy ? sim.bid - p.open : p.open - sim.ask) * p.lots * 100; } inline double floating() { double f = 0; for (auto& p : sim.pos) f += profitOf(p); return f; }
inline long now() { return time(nullptr) + sim.skew; } inline long TimeTradeServer() { return now(); } inline long TimeGMT() { return now(); } inline long TimeCurrent() { return now(); }
inline long AccountInfoInteger(int k) { switch (k) { case ACCOUNT_LOGIN: return sim.login; case ACCOUNT_TRADE_MODE: return sim.real ? 2 : 0; case ACCOUNT_LEVERAGE: return 500; case ACCOUNT_TRADE_ALLOWED: case ACCOUNT_TRADE_EXPERT: return 1; case ACCOUNT_MARGIN_MODE: return sim.hedging ? 2 : 0; } return 0; }
inline double AccountInfoDouble(int k) { double e = sim.balance + floating(); return k == ACCOUNT_BALANCE ? sim.balance : k == ACCOUNT_MARGIN ? 20 : k == ACCOUNT_MARGIN_FREE ? e - 20 : e; }
inline S AccountInfoString(int k) { return k == ACCOUNT_COMPANY ? "Example Markets" : k == ACCOUNT_SERVER ? (sim.real ? "Example-Real" : "Example-Demo") : "USD"; }
inline long TerminalInfoInteger(int k) { return k == TERMINAL_TRADE_ALLOWED ? sim.terminal : 1; } inline long MQLInfoInteger(int) { return sim.expert; }
inline int PositionsTotal() { return (int)sim.pos.size(); } inline unsigned long PositionGetTicket(int i) { sim.sel = i; return sim.pos[i].ticket; }
inline bool PositionSelectByTicket(unsigned long t) { for (size_t i = 0; i < sim.pos.size(); i++) if (sim.pos[i].ticket == t) { sim.sel = (int)i; return true; } return false; } inline bool PositionSelect(const S&) { if (sim.pos.empty()) return false; sim.sel = 0; return true; }
inline S PositionGetString(int k) { return k == POSITION_COMMENT ? S(sim.pos[sim.sel].note) : S(sim.sym); } inline long PositionGetInteger(int k) { Pos& p = sim.pos[sim.sel]; return k == POSITION_MAGIC ? p.magic : k == POSITION_TYPE ? !p.buy : k == POSITION_TICKET ? (long)p.ticket : p.time * 1000; }
inline double PositionGetDouble(int k) { Pos& p = sim.pos[sim.sel]; switch (k) { case POSITION_VOLUME: return p.lots; case POSITION_PRICE_OPEN: return p.open; case POSITION_PRICE_CURRENT: return p.buy ? sim.bid : sim.ask; case POSITION_SL: return p.sl; case POSITION_TP: return p.tp; case POSITION_PROFIT: return profitOf(p); } return 0; }
inline bool HistorySelect(long, long) { return true; } inline int HistoryDealsTotal() { return (int)sim.deals.size(); } inline unsigned long HistoryDealGetTicket(int i) { return sim.deals[i].ticket; } inline Deal& dealBy(unsigned long t) { for (auto& d : sim.deals) if (d.ticket == t) return d; abort(); } inline bool HistoryDealSelect(unsigned long t) { for (auto& d : sim.deals) if (d.ticket == t) return true; return false; }
inline long HistoryDealGetInteger(unsigned long t, int k) { Deal& d = dealBy(t); return k == DEAL_MAGIC ? d.magic : k == DEAL_TYPE ? !d.buy : k == DEAL_POSITION_ID ? (long)d.pos : k == DEAL_TIME_MSC ? d.time * 1000 : d.in ? 0 : 1; } inline double HistoryDealGetDouble(unsigned long t, int k) { Deal& d = dealBy(t); return k == DEAL_VOLUME ? d.lots : k == DEAL_PROFIT ? d.net : 0; } inline S HistoryDealGetString(unsigned long t, int k) { return k == DEAL_COMMENT ? S(dealBy(t).note) : S(sim.sym); }
inline int SymbolsTotal(bool) { return 1; } inline S SymbolName(int, bool) { return S(sim.sym); } inline bool SymbolSelect(const S& s, bool) { return s.v == sim.sym; } inline bool SymbolInfoTick(const S& s, MqlTick& t) { if (s.v != sim.sym) return false; t.bid = sim.bid; t.ask = sim.ask; return true; }
inline double SymbolInfoDouble(const S&, int k) { switch (k) { case SYMBOL_TRADE_TICK_SIZE: case SYMBOL_POINT: case SYMBOL_VOLUME_STEP: case SYMBOL_VOLUME_MIN: return .01; case SYMBOL_TRADE_TICK_VALUE: case SYMBOL_TRADE_TICK_VALUE_LOSS: return 1; case SYMBOL_VOLUME_MAX: return 50; } return 0; } inline long SymbolInfoInteger(const S&, int k) { return k == SYMBOL_EXPIRATION_MODE ? (sim.expires ? 15 : 1) : k == SYMBOL_DIGITS ? 2 : k == SYMBOL_FILLING_MODE ? SYMBOL_FILLING_IOC : k == SYMBOL_TRADE_STOPS_LEVEL ? 20 : 0; }
inline bool OrderCalcProfit(ENUM_ORDER_TYPE t, const S&, double lots, double a, double b, double& out) { out = (t == ORDER_TYPE_BUY ? b - a : a - b) * lots * 100; return true; }
inline int OrdersTotal() { return (int)sim.ord.size(); } inline unsigned long OrderGetTicket(int i) { if (i < 0 || i >= (int)sim.ord.size()) return 0; sim.osel = i; return sim.ord[i].ticket; } inline bool OrderSelect(unsigned long t) { for (size_t i = 0; i < sim.ord.size(); i++) if (sim.ord[i].ticket == t) { sim.osel = (int)i; return true; } return false; }
inline long OrderGetInteger(int k) { Ord& o = sim.ord[sim.osel]; return k == ORDER_TYPE ? (o.buy ? ORDER_TYPE_BUY_STOP : ORDER_TYPE_SELL_STOP) : k == ORDER_MAGIC ? o.magic : k == ORDER_TIME_EXPIRATION ? o.until : 0; } inline S OrderGetString(int k) { return k == ORDER_COMMENT ? S(sim.ord[sim.osel].note) : S(sim.sym); }
inline double OrderGetDouble(int k) { Ord& o = sim.ord[sim.osel]; return k == ORDER_VOLUME_CURRENT ? o.lots : k == ORDER_PRICE_OPEN ? o.price : k == ORDER_SL ? o.sl : k == ORDER_TP ? o.tp : 0; }
inline bool OrderCalcMargin(ENUM_ORDER_TYPE, const S&, double lots, double price, double& out) { out = lots * 100 * price / 500; return true; } inline int StringFind(const S& a, const S& b, int = 0) { size_t i = a.v.find(b.v); return i == std::string::npos ? -1 : (int)i; }
/** The market moves: waiting orders end or fill, and open trades reach their stop or target, as at a real broker. */
inline void moveTo(double bid, double ask) {
  sim.bid = bid; sim.ask = ask; for (size_t i = 0; i < sim.ord.size();) { Ord o = sim.ord[i]; if (o.until && now() >= o.until) { sim.ord.erase(sim.ord.begin() + i); continue; } if (o.buy ? ask >= o.price : bid <= o.price) { double at = o.buy ? ask : bid; sim.ord.erase(sim.ord.begin() + i); sim.pos.push_back({o.ticket, o.buy, o.lots, at, sim.dropStop ? 0 : o.sl, o.tp, now(), o.note, o.magic}); sim.deals.push_back({sim.next++, o.ticket, o.buy, true, o.lots, 0, now(), o.note, o.magic}); continue; } i++; }
  for (size_t i = 0; i < sim.pos.size();) { Pos p = sim.pos[i]; double out = p.buy ? bid : ask; bool sl = p.sl > 0 && (p.buy ? out <= p.sl : out >= p.sl), tp = p.tp > 0 && (p.buy ? out >= p.tp : out <= p.tp); if (!sl && !tp) { i++; continue; } double net = (p.buy ? out - p.open : p.open - out) * p.lots * 100; sim.balance += net; sim.deals.push_back({sim.next++, p.ticket, !p.buy, false, p.lots, net, now(), "", p.magic}); sim.pos.erase(sim.pos.begin() + i); }
}
inline bool OrderCheck(const MqlTradeRequest& r, MqlTradeCheckResult& c) { if (r.action == TRADE_ACTION_PENDING && !sim.returnFill && r.type_filling == ORDER_FILLING_RETURN) { c.retcode = 10030; c.comment = "Unsupported filling mode"; return false; } if (r.action == TRADE_ACTION_DEAL && r.type_filling != ORDER_FILLING_IOC) { c.retcode = 10030; c.comment = "Unsupported filling mode"; return false; } return true; }
inline bool OrderSend(const MqlTradeRequest& r, MqlTradeResult& o) {
  sim.sends++; if (sim.refuse) { o.retcode = sim.refuse; return false; }
  if (r.action == TRADE_ACTION_SLTP) { for (auto& p : sim.pos) if (p.ticket == r.position) { p.sl = r.sl; p.tp = r.tp; o.retcode = 10009; return true; } o.retcode = 10036; return false; }
  if (r.action == TRADE_ACTION_REMOVE) { for (size_t i = 0; i < sim.ord.size(); i++) if (sim.ord[i].ticket == r.order) { sim.ord.erase(sim.ord.begin() + i); o.retcode = 10009; return true; } o.retcode = 10013; return false; }
  if (r.action == TRADE_ACTION_PENDING) { sim.ord.push_back({sim.next, r.type == ORDER_TYPE_BUY_STOP, r.volume, r.price, r.sl, r.tp, r.type_time == ORDER_TIME_SPECIFIED ? r.expiration : 0, r.comment.v, (long)r.magic}); o.order = sim.next++; if (sim.silent) { o = MqlTradeResult(); o.retcode = TRADE_RETCODE_TIMEOUT; return false; } o.retcode = 10009; return true; }
  bool buy = r.type == ORDER_TYPE_BUY; double at = buy ? sim.ask : sim.bid; o.price = at; o.volume = r.volume; o.deal = sim.next++;
  if (r.position) { for (size_t i = 0; i < sim.pos.size(); i++) if (sim.pos[i].ticket == r.position) { double net = profitOf(sim.pos[i]); sim.balance += net; sim.deals.push_back({o.deal, r.position, buy, false, r.volume, net, now()}); sim.pos.erase(sim.pos.begin() + i); o.retcode = 10009; return true; } o.retcode = 10036; return false; }
  unsigned long t = sim.next++; sim.pos.push_back({t, buy, r.volume, at, sim.dropStop ? 0 : r.sl, sim.dropStop ? 0 : r.tp, now(), r.comment.v, (long)r.magic}); sim.deals.push_back({o.deal, t, buy, true, r.volume, 0, now()});
  if (sim.silent) { o = MqlTradeResult(); o.retcode = TRADE_RETCODE_TIMEOUT; return false; } o.retcode = 10009; return true;
}
inline int StringLen(const S& s) { return (int)s.v.size(); } inline ushort StringGetCharacter(const S& s, int i) { return (uchar)s.v[i]; } inline S ShortToString(ushort c) { return S(std::string(1, (char)c)); } inline S StringSubstr(const S& s, int a, int n) { return S(s.v.substr(a, n)); }
inline S DoubleToString(double v, int d) { char b[64]; snprintf(b, 64, "%.*f", d, v); return b; } inline S IntegerToString(long v) { return S(std::to_string(v)); } inline double StringToDouble(const S& s) { return atof(s.v.c_str()); } inline long StringToInteger(const S& s) { return atol(s.v.c_str()); }
inline S StringFormat(const S& f, int v) { char b[64]; snprintf(b, 64, f.v.c_str(), v); return b; } inline bool MathIsValidNumber(double v) { return std::isfinite(v); } inline double NormalizeDouble(double v, int d) { double k = pow(10, d); return round(v * k) / k; }
inline int StringSplit(const S& s, char c, Arr<S>& out) { out.d.clear(); size_t a = 0; while (true) { size_t b = s.v.find(c, a); out.d.push_back(S(s.v.substr(a, b == std::string::npos ? b : b - a))); if (b == std::string::npos) break; a = b + 1; } return (int)out.d.size(); }
template <class T> int StringToCharArray(const S& s, Arr<T>& a, int = 0, int = -1, int = 0) { a.d.assign(s.v.begin(), s.v.end()); a.d.push_back(0); return (int)a.d.size(); } template <class T> S CharArrayToString(Arr<T>& a, int = 0, int = -1, int = 0) { return S(std::string(a.d.begin(), a.d.end())); }
inline int CryptEncode(int, Arr<uchar>& in, Arr<uchar>&, Arr<uchar>& out) { unsigned long h = 1469598103934665603ul; out.d.clear(); for (int r = 0; r < 4; r++) { for (uchar c : in.d) h = (h ^ c) * 1099511628211ul; for (int i = 0; i < 8; i++) out.d.push_back((uchar)(h >> (i * 8))); } return 32; } // not SHA-256: only has to differ
#define MathAbs fabs
#define MathFloor floor
#define MathRound round
#define MathMin(a, b) std::fmin(a, b)
#define MathRand rand
inline void Print(const S& a, const S& b) { sim.prints.push_back(a.v + b.v); } inline void Alert(const S&) {} inline void SendNotification(const S&) {} inline void Sleep(int) {} inline void ResetLastError() {} inline int GetLastError() { return 5203; } inline void EventSetTimer(int) {} inline void EventKillTimer() {}
template <class... A> void ObjectSetInteger(A...) {} template <class... A> void ObjectSetDouble(A...) {} template <class... A> void ObjectSetString(A...) {} template <class... A> void ObjectCreate(A...) {} inline void ObjectsDeleteAll(int, const S&) {} inline void ObjectDelete(int, const S&) {} inline int ObjectFind(int, const S&) { return -1; } inline long ChartGetInteger(int, int) { return 0; } inline void ChartRedraw(int) {}
int WebRequest(const S& method, const S& url, const S& headers, int timeout, Arr<char>& data, Arr<char>& answer, S& back);
