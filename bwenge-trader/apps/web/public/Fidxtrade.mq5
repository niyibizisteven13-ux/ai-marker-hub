//+------------------------------------------------------------------+
//| Fidxtrade for MetaTrader 5                                       |
//| Shows your account in Fidxtrade and Fidxtrade's signals here.    |
//| Trading is off until you set AllowTrading. Then it carries out   |
//| only what you confirm in Fidxtrade, inside the limits below.     |
//+------------------------------------------------------------------+
#property copyright "Fidxtrade"
#property version   "2.00"
#property description "Your account in Fidxtrade, live signals on this chart. It trades only if you turn that on, and only what you confirm."

input string Address       = "https://trader.bwenge.space"; // Fidxtrade address
input string Key           = "";                            // Your key (from Fidxtrade)
input double RiskPercent   = 1.0;                           // Risk per trade, % of equity (for the size shown)
input bool   ScreenAlerts  = true;                          // Alert on this computer for a new signal
input bool   PhoneAlerts   = false;                         // Also push to the MetaTrader app on your phone

input bool   AllowTrading     = false;                      // Carry out orders I confirm in Fidxtrade
input double MaxRiskPercent   = 2.0;                        // Most one trade may lose, % of equity
input double MaxDayLossPercent = 5.0;                       // No new trades after losing this in a day, %
input int    MaxOpenTrades    = 5;                          // Most trades open at once

#define PREFIX "fidx_"
#define MAGIC 7304126
#define MAX_RESULTS 1000

struct Call { string id; string symbol; bool buy; double entry; double stop; double target; double ref; string name; };

Call   calls[];
string seen[];
string status = "Connecting", hint = "";   // MetaTrader shows at most 63 characters of a label
bool   first = true, resend = true;
int    dealsSent = -1;
string asked = "";                          // the market a ticket is open for in Fidxtrade
bool   hurry = false;
int    beat = 0;
string acted[];                             // orders already carried out, so none can run twice
string did[];                               // answers Fidxtrade has not confirmed yet
string drawnId = "";
double drawnGap = 0.0;

int OnInit()
{
   if(StringLen(Key) < 20) status = "No key. Download this file again in Fidxtrade";
   EventSetTimer(1);
   Panel();
   return(INIT_SUCCEEDED);
}

void OnDeinit(const int reason)
{
   EventKillTimer();
   ObjectsDeleteAll(0, PREFIX);
}

void OnTick() { }

void OnTimer()
{
   beat++;
   if(!hurry && beat % 3 != 1) return;                // once a second while a ticket is open, else every three
   if(StringLen(Key) >= 20) Sync();
   Panel();
}

//--- Text for JSON: quotes, backslashes and control characters are made safe
string Quote(const string text)
{
   string out = "\"";
   int n = StringLen(text);
   for(int i = 0; i < n; i++)
   {
      ushort c = StringGetCharacter(text, i);
      if(c == 34 || c == 92) out += "\\";
      if(c >= 32) out += ShortToString(c);
   }
   return(out + "\"");
}

string Num(const double value, const int digits = 8)
{
   if(!MathIsValidNumber(value)) return("0");
   return(DoubleToString(value, digits));
}

string Pair(const string name, const string value) { return("\"" + name + "\":" + value); }

//--- Broker time to UTC, in milliseconds
long Utc(const long milliseconds)
{
   long gap = (long)TimeTradeServer() - (long)TimeGMT();
   gap = (long)MathRound(gap / 900.0) * 900;
   return(milliseconds - gap * 1000);
}

string AccountJson()
{
   string login = IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN));
   int n = StringLen(login);
   if(n > 3) login = StringSubstr(login, n - 3, 3);   // only the last digits leave this computer
   string j = "{" + Pair("broker", Quote(AccountInfoString(ACCOUNT_COMPANY)));
   j += "," + Pair("server", Quote(AccountInfoString(ACCOUNT_SERVER)));
   j += "," + Pair("login", Quote(login));
   j += "," + Pair("demo", AccountInfoInteger(ACCOUNT_TRADE_MODE) == ACCOUNT_TRADE_MODE_REAL ? "false" : "true");
   j += "," + Pair("currency", Quote(AccountInfoString(ACCOUNT_CURRENCY)));
   j += "," + Pair("leverage", IntegerToString(AccountInfoInteger(ACCOUNT_LEVERAGE)));
   j += "," + Pair("balance", Num(AccountInfoDouble(ACCOUNT_BALANCE), 2));
   j += "," + Pair("equity", Num(AccountInfoDouble(ACCOUNT_EQUITY), 2));
   j += "," + Pair("margin", Num(AccountInfoDouble(ACCOUNT_MARGIN), 2));
   j += "," + Pair("free", Num(AccountInfoDouble(ACCOUNT_MARGIN_FREE), 2));
   return(j + "}");
}

string OpenJson()
{
   string j = "[";
   int n = PositionsTotal(), put = 0;
   for(int i = 0; i < n && put < 200; i++)
   {
      ulong ticket = PositionGetTicket(i);
      if(ticket == 0) continue;
      if(put > 0) j += ",";
      j += "{" + Pair("id", Quote(IntegerToString((long)ticket)));
      j += "," + Pair("symbol", Quote(PositionGetString(POSITION_SYMBOL)));
      j += "," + Pair("side", PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY ? "\"long\"" : "\"short\"");
      j += "," + Pair("lots", Num(PositionGetDouble(POSITION_VOLUME)));
      j += "," + Pair("entry", Num(PositionGetDouble(POSITION_PRICE_OPEN)));
      j += "," + Pair("price", Num(PositionGetDouble(POSITION_PRICE_CURRENT)));
      j += "," + Pair("sl", Num(PositionGetDouble(POSITION_SL)));
      j += "," + Pair("tp", Num(PositionGetDouble(POSITION_TP)));
      j += "," + Pair("profit", Num(PositionGetDouble(POSITION_PROFIT) + PositionGetDouble(POSITION_SWAP), 2));
      j += "," + Pair("time", IntegerToString(Utc((long)PositionGetInteger(POSITION_TIME_MSC)))) + "}";
      put++;
   }
   return(j + "]");
}

//--- Finished trades of the last year. One trade can be several deals, so they are added up, fees and swaps included.
string DoneJson()
{
   long   ids[], times[];
   string names[];
   int    sides[];
   double volIn[], volOut[], net[];
   int count = 0, total = HistoryDealsTotal();
   for(int i = total - 1; i >= 0; i--)               // newest first, so a very long history keeps its latest part
   {
      ulong deal = HistoryDealGetTicket(i);
      if(deal == 0) continue;
      long type = HistoryDealGetInteger(deal, DEAL_TYPE);
      long id = HistoryDealGetInteger(deal, DEAL_POSITION_ID);
      if(id == 0 || (type != DEAL_TYPE_BUY && type != DEAL_TYPE_SELL)) continue;
      int at = -1;
      for(int k = count - 1; k >= 0; k--) if(ids[k] == id) { at = k; break; }
      if(at < 0)
      {
         if(count >= MAX_RESULTS) continue;
         at = count;
         count++;
         ArrayResize(ids, count, 256);
         ArrayResize(times, count, 256);
         ArrayResize(names, count, 256);
         ArrayResize(sides, count, 256);
         ArrayResize(volIn, count, 256);
         ArrayResize(volOut, count, 256);
         ArrayResize(net, count, 256);
         ids[at] = id;
         times[at] = (long)HistoryDealGetInteger(deal, DEAL_TIME_MSC);
         names[at] = HistoryDealGetString(deal, DEAL_SYMBOL);
         sides[at] = 0;
         volIn[at] = 0.0;
         volOut[at] = 0.0;
         net[at] = 0.0;
      }
      double volume = HistoryDealGetDouble(deal, DEAL_VOLUME);
      net[at] += HistoryDealGetDouble(deal, DEAL_PROFIT) + HistoryDealGetDouble(deal, DEAL_SWAP) + HistoryDealGetDouble(deal, DEAL_COMMISSION) + HistoryDealGetDouble(deal, DEAL_FEE);
      if(HistoryDealGetInteger(deal, DEAL_ENTRY) == DEAL_ENTRY_IN)
      {
         volIn[at] += volume;
         sides[at] = (type == DEAL_TYPE_BUY) ? 1 : -1;
      }
      else volOut[at] += volume;
   }
   string j = "[";
   int put = 0;
   for(int i = 0; i < count; i++)
   {
      if(volIn[i] <= 0.0 || volOut[i] + 0.0000001 < volIn[i]) continue;   // still open, or opened before the period
      if(put > 0) j += ",";
      j += "{" + Pair("id", Quote(IntegerToString(ids[i])));
      j += "," + Pair("symbol", Quote(names[i]));
      j += "," + Pair("side", sides[i] > 0 ? "\"long\"" : "\"short\"");
      j += "," + Pair("lots", Num(volIn[i]));
      j += "," + Pair("net", Num(net[i], 2));
      j += "," + Pair("time", IntegerToString(Utc(times[i]))) + "}";
      put++;
   }
   return(j + "]");
}

//--- This chart's market first, then Market Watch: Fidxtrade answers with the signals of these markets only
string NamesJson()
{
   string j = "[" + Quote(_Symbol);
   int n = SymbolsTotal(true);
   for(int i = 0; i < n && i < 399; i++) j += "," + Quote(SymbolName(i, true));
   return(j + "]");
}

//--- Tells this account from any other without giving its number away
string Mark()
{
   uchar data[], none[], sum[];
   StringToCharArray(Key + "|" + AccountInfoString(ACCOUNT_SERVER) + "|" + IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN)), data, 0, WHOLE_ARRAY, CP_UTF8);
   if(CryptEncode(CRYPT_HASH_SHA256, data, none, sum) < 12) return("");
   string out = "";
   for(int i = 0; i < 12; i++) out += StringFormat("%02x", sum[i]);
   return(out);
}

//--- Every switch that must be on before an order may go out. Empty when all are
string Blocked()
{
   if(!AllowTrading) return("Trading is off in the add-on. Set AllowTrading to true.");
   if(!TerminalInfoInteger(TERMINAL_TRADE_ALLOWED)) return("Turn on Algo Trading in MetaTrader.");
   if(!MQLInfoInteger(MQL_TRADE_ALLOWED)) return("Allow Algo Trading in the add-on settings, Common tab.");
   if(!AccountInfoInteger(ACCOUNT_TRADE_ALLOWED)) return("This login can only look. Sign in with the trading password.");
   if(!AccountInfoInteger(ACCOUNT_TRADE_EXPERT)) return("Your broker does not allow add-ons to trade on this account.");
   return("");
}

string LimitsJson()
{
   return("{" + Pair("risk", Num(MaxRiskPercent, 2)) + "," + Pair("day", Num(MaxDayLossPercent, 2)) + "," + Pair("open", IntegerToString(MaxOpenTrades)) + "}");
}

//--- What one tick on one lot costs when it goes against you
double TickWorth(const string symbol)
{
   double worth = SymbolInfoDouble(symbol, SYMBOL_TRADE_TICK_VALUE_LOSS);
   if(worth <= 0.0) worth = SymbolInfoDouble(symbol, SYMBOL_TRADE_TICK_VALUE);
   return(worth);
}

//--- The price and the rules of one market, for the ticket that is open in Fidxtrade
string QuoteJson(const string symbol)
{
   MqlTick tick;
   if(!SymbolSelect(symbol, true) || !SymbolInfoTick(symbol, tick) || tick.bid <= 0.0) return("null");
   string j = "{" + Pair("name", Quote(symbol));
   j += "," + Pair("bid", Num(tick.bid));
   j += "," + Pair("ask", Num(tick.ask));
   j += "," + Pair("digits", IntegerToString(SymbolInfoInteger(symbol, SYMBOL_DIGITS)));
   j += "," + Pair("tick", Num(SymbolInfoDouble(symbol, SYMBOL_TRADE_TICK_SIZE)));
   j += "," + Pair("worth", Num(TickWorth(symbol)));
   j += "," + Pair("step", Num(SymbolInfoDouble(symbol, SYMBOL_VOLUME_STEP)));
   j += "," + Pair("least", Num(SymbolInfoDouble(symbol, SYMBOL_VOLUME_MIN)));
   j += "," + Pair("most", Num(SymbolInfoDouble(symbol, SYMBOL_VOLUME_MAX)));
   j += "," + Pair("gap", Num((double)SymbolInfoInteger(symbol, SYMBOL_TRADE_STOPS_LEVEL) * SymbolInfoDouble(symbol, SYMBOL_POINT)));
   return(j + "}");
}

//--- What today has cost so far, open trades included. Negative is a loss
double Today(double &closed)
{
   closed = 0.0;
   datetime day = TimeTradeServer() - TimeTradeServer() % 86400;
   if(!HistorySelect(day, TimeTradeServer() + 86400)) return(-1000000000.0);   // not known: treat it as the limit
   int n = HistoryDealsTotal();
   for(int i = 0; i < n; i++)
   {
      ulong deal = HistoryDealGetTicket(i);
      if(deal == 0) continue;
      long type = HistoryDealGetInteger(deal, DEAL_TYPE);
      if(type != DEAL_TYPE_BUY && type != DEAL_TYPE_SELL) continue;
      closed += HistoryDealGetDouble(deal, DEAL_PROFIT) + HistoryDealGetDouble(deal, DEAL_SWAP) + HistoryDealGetDouble(deal, DEAL_COMMISSION) + HistoryDealGetDouble(deal, DEAL_FEE);
   }
   return(closed + AccountInfoDouble(ACCOUNT_EQUITY) - AccountInfoDouble(ACCOUNT_BALANCE));
}

void Told(const string id, const bool ok, const bool sure, const double price, const double lots, const string text)
{
   int n = ArraySize(did);
   ArrayResize(did, n + 1, 8);
   did[n] = "{" + Pair("id", Quote(id)) + "," + Pair("ok", ok ? "true" : "false") + "," + Pair("sure", sure ? "true" : "false") + "," + Pair("price", Num(price)) + "," + Pair("lots", Num(lots)) + "," + Pair("text", Quote(text)) + "}";
   Print("Fidxtrade: ", text);
   hurry = true;
}

string DidJson(const int count)
{
   string j = "[";
   for(int i = 0; i < count; i++) j += (i > 0 ? "," : "") + did[i];
   return(j + "]");
}

//--- How this broker wants the order filled
ENUM_ORDER_TYPE_FILLING Filling(const string symbol)
{
   long modes = SymbolInfoInteger(symbol, SYMBOL_FILLING_MODE);
   if((modes & SYMBOL_FILLING_FOK) == SYMBOL_FILLING_FOK) return(ORDER_FILLING_FOK);
   if((modes & SYMBOL_FILLING_IOC) == SYMBOL_FILLING_IOC) return(ORDER_FILLING_IOC);
   return(ORDER_FILLING_RETURN);
}

//--- Sends one request, once. sure is false when the broker did not say what happened
bool Send(MqlTradeRequest &want, MqlTradeResult &got, bool &sure, string &text)
{
   sure = true;
   MqlTradeCheckResult check;
   ZeroMemory(check);
   ZeroMemory(got);
   ResetLastError();
   if(!OrderCheck(want, check)) { text = "Your broker would not take it: " + (check.comment == "" ? IntegerToString((long)check.retcode) : check.comment); return(false); }
   ResetLastError();
   bool sent = OrderSend(want, got);
   if(sent && (got.retcode == TRADE_RETCODE_DONE || got.retcode == TRADE_RETCODE_DONE_PARTIAL || (want.action == TRADE_ACTION_SLTP && got.retcode == TRADE_RETCODE_NO_CHANGES))) return(true);
   if(got.retcode == 0 || got.retcode == TRADE_RETCODE_PLACED || got.retcode == TRADE_RETCODE_TIMEOUT || got.retcode == TRADE_RETCODE_CONNECTION)
   {
      sure = false;
      text = "Your broker did not say what happened. Look in MetaTrader before you try again.";
      return(false);
   }
   if(got.retcode == TRADE_RETCODE_REQUOTE || got.retcode == TRADE_RETCODE_PRICE_CHANGED || got.retcode == TRADE_RETCODE_PRICE_OFF) text = "The price moved. Nothing was sent.";
   else if(got.retcode == TRADE_RETCODE_MARKET_CLOSED) text = "This market is closed.";
   else if(got.retcode == TRADE_RETCODE_NO_MONEY) text = "Not enough free margin.";
   else text = "Refused by your broker: " + (got.comment == "" ? IntegerToString((long)got.retcode) : got.comment);
   return(false);
}

//--- A new trade, with every limit checked here again. A stop is never optional
void Open(const string id, const string symbol, const bool buy, const double lots, const double seen, const double slip, const double stop, const double target)
{
   MqlTick tick;
   if(!SymbolSelect(symbol, true) || !SymbolInfoTick(symbol, tick) || tick.bid <= 0.0) { Told(id, false, true, 0.0, 0.0, "No price for " + symbol); return; }
   double price = buy ? tick.ask : tick.bid, equity = AccountInfoDouble(ACCOUNT_EQUITY), loss = 0.0, closed = 0.0;
   if(stop <= 0.0 || (buy ? stop >= price : stop <= price)) { Told(id, false, true, 0.0, 0.0, "The stop is on the wrong side of the price"); return; }
   if(target > 0.0 && (buy ? target <= price : target >= price)) { Told(id, false, true, 0.0, 0.0, "The target is on the wrong side of the price"); return; }
   if(slip <= 0.0 || MathAbs(price - seen) > slip) { Told(id, false, true, 0.0, 0.0, "The price moved. Nothing was sent."); return; }
   if(!OrderCalcProfit(buy ? ORDER_TYPE_BUY : ORDER_TYPE_SELL, symbol, lots, price, stop, loss) || loss >= 0.0 || equity <= 0.0) { Told(id, false, true, 0.0, 0.0, "The risk could not be worked out. Nothing was sent."); return; }
   if(-loss > equity * MaxRiskPercent / 100.0 * 1.05) { Told(id, false, true, 0.0, 0.0, "Risks more than your limit of " + DoubleToString(MaxRiskPercent, 1) + "%"); return; }
   if(MaxOpenTrades > 0 && PositionsTotal() >= MaxOpenTrades) { Told(id, false, true, 0.0, 0.0, "You already have your limit of " + IntegerToString(MaxOpenTrades) + " trades open"); return; }
   double today = Today(closed), start = AccountInfoDouble(ACCOUNT_BALANCE) - closed;
   if(MaxDayLossPercent > 0.0 && today < 0.0 && -today >= start * MaxDayLossPercent / 100.0) { Told(id, false, true, 0.0, 0.0, "You reached your loss limit for today"); return; }
   if(AccountInfoInteger(ACCOUNT_MARGIN_MODE) != ACCOUNT_MARGIN_MODE_RETAIL_HEDGING && PositionSelect(symbol)) { Told(id, false, true, 0.0, 0.0, "This account holds one trade per market. Close it first."); return; }

   int digits = (int)SymbolInfoInteger(symbol, SYMBOL_DIGITS);
   double point = SymbolInfoDouble(symbol, SYMBOL_POINT);
   MqlTradeRequest want;
   MqlTradeResult got;
   ZeroMemory(want);
   want.action = TRADE_ACTION_DEAL;
   want.symbol = symbol;
   want.volume = lots;
   want.type = buy ? ORDER_TYPE_BUY : ORDER_TYPE_SELL;
   want.price = NormalizeDouble(price, digits);
   want.sl = NormalizeDouble(stop, digits);
   want.tp = target > 0.0 ? NormalizeDouble(target, digits) : 0.0;
   want.deviation = point > 0.0 ? (ulong)MathMin(MathFloor((slip - MathAbs(price - seen)) / point), 1000000.0) : 0;
   want.magic = MAGIC;
   want.comment = "Fidxtrade";
   want.type_filling = Filling(symbol);
   bool sure = true;
   string text = "";
   if(!Send(want, got, sure, text)) { Told(id, false, sure, 0.0, 0.0, text); return; }

   //--- Some brokers drop the stop on the way in: look, and put it back
   double paid = got.price > 0.0 ? got.price : price, size = got.volume > 0.0 ? got.volume : lots;
   bool found = false, safe = false;
   for(int i = 0; i < 20 && !found; i++)
   {
      if(got.deal > 0 && HistoryDealSelect(got.deal)) found = PositionSelectByTicket((ulong)HistoryDealGetInteger(got.deal, DEAL_POSITION_ID));
      if(!found) Sleep(100);
   }
   if(found && PositionGetDouble(POSITION_SL) > 0.0) safe = true;
   else if(found)
   {
      ulong ticket = (ulong)PositionGetInteger(POSITION_TICKET);
      MqlTradeRequest guard;
      MqlTradeResult back;
      ZeroMemory(guard);
      guard.action = TRADE_ACTION_SLTP;
      guard.position = ticket;
      guard.symbol = symbol;
      guard.sl = NormalizeDouble(stop, digits);
      guard.tp = want.tp;
      safe = Send(guard, back, sure, text);
   }
   Told(id, true, true, paid, size, (buy ? "Bought " : "Sold ") + DoubleToString(size, 2) + " " + symbol + " at " + DoubleToString(paid, digits) + (safe ? "" : ". The stop could not be confirmed. Check it in MetaTrader now"));
}

void Close(const string id, const ulong ticket, const string symbol)
{
   MqlTick tick;
   if(!PositionSelectByTicket(ticket)) { Told(id, false, true, 0.0, 0.0, "That trade is no longer open"); return; }
   if(PositionGetString(POSITION_SYMBOL) != symbol || !SymbolInfoTick(symbol, tick)) { Told(id, false, true, 0.0, 0.0, "No price for " + symbol); return; }
   bool buy = PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY;
   double lots = PositionGetDouble(POSITION_VOLUME), point = SymbolInfoDouble(symbol, SYMBOL_POINT);
   MqlTradeRequest want;
   MqlTradeResult got;
   ZeroMemory(want);
   want.action = TRADE_ACTION_DEAL;
   want.position = ticket;
   want.symbol = symbol;
   want.volume = lots;
   want.type = buy ? ORDER_TYPE_SELL : ORDER_TYPE_BUY;
   want.price = buy ? tick.bid : tick.ask;
   want.deviation = point > 0.0 ? (ulong)MathMin(MathFloor(want.price * 0.002 / point), 1000000.0) : 0;
   want.magic = MAGIC;
   want.comment = "Fidxtrade";
   want.type_filling = Filling(symbol);
   bool sure = true;
   string text = "";
   if(!Send(want, got, sure, text)) { Told(id, false, sure, 0.0, 0.0, text); return; }
   double size = got.volume > 0.0 ? got.volume : lots, paid = got.price > 0.0 ? got.price : want.price;
   Told(id, true, true, paid, size, "Closed " + DoubleToString(size, 2) + " " + symbol + " at " + DoubleToString(paid, (int)SymbolInfoInteger(symbol, SYMBOL_DIGITS)) + (size < lots - 0.0000001 ? ". A part is still open" : ""));
}

void Change(const string id, const ulong ticket, const string symbol, const double stop, const double target)
{
   if(!PositionSelectByTicket(ticket) || PositionGetString(POSITION_SYMBOL) != symbol) { Told(id, false, true, 0.0, 0.0, "That trade is no longer open"); return; }
   if(stop <= 0.0) { Told(id, false, true, 0.0, 0.0, "Keep a stop on every trade"); return; }
   int digits = (int)SymbolInfoInteger(symbol, SYMBOL_DIGITS);
   double lots = PositionGetDouble(POSITION_VOLUME), now = PositionGetDouble(POSITION_PRICE_CURRENT);
   MqlTradeRequest want;
   MqlTradeResult got;
   ZeroMemory(want);
   want.action = TRADE_ACTION_SLTP;
   want.position = ticket;
   want.symbol = symbol;
   want.sl = NormalizeDouble(stop, digits);
   want.tp = target > 0.0 ? NormalizeDouble(target, digits) : 0.0;
   bool sure = true;
   string text = "";
   if(!Send(want, got, sure, text)) { Told(id, false, sure, 0.0, 0.0, text); return; }
   Told(id, true, true, now, lots, "Stop moved to " + DoubleToString(stop, digits) + (target > 0.0 ? ", target " + DoubleToString(target, digits) : ", no target"));
}

//--- O | id | account mark | open, close or change | market | B or S | lots | price seen | most it may differ | stop | target | ticket
void Act(string &part[])
{
   string id = part[1];
   int n = ArraySize(acted);
   for(int i = 0; i < n; i++) if(acted[i] == id) return;
   if(n >= 500) { ArrayRemove(acted, 0, 100); n = ArraySize(acted); }
   ArrayResize(acted, n + 1, 64);
   acted[n] = id;
   string why = Blocked();
   if(why != "") { Told(id, false, true, 0.0, 0.0, why); return; }
   if(part[2] == "" || part[2] != Mark()) { Told(id, false, true, 0.0, 0.0, "MetaTrader is on another account now"); return; }
   ulong ticket = (ulong)StringToInteger(part[11]);
   if(part[3] == "open") Open(id, part[4], part[5] == "B", StringToDouble(part[6]), StringToDouble(part[7]), StringToDouble(part[8]), StringToDouble(part[9]), StringToDouble(part[10]));
   else if(part[3] == "close") Close(id, ticket, part[4]);
   else if(part[3] == "change") Change(id, ticket, part[4], StringToDouble(part[9]), StringToDouble(part[10]));
   else Told(id, false, true, 0.0, 0.0, "This add-on is too old for that. Download it again");
}

void Sync()
{
   hint = "";
   if(!TerminalInfoInteger(TERMINAL_CONNECTED)) { status = "MetaTrader has no connection to the broker"; return; }
   HistorySelect(TimeCurrent() - 365 * 86400, TimeCurrent() + 86400);
   int deals = HistoryDealsTotal();
   bool full = resend || deals != dealsSent;
   string body = "{" + Pair("account", AccountJson()) + "," + Pair("open", OpenJson()) + "," + Pair("names", NamesJson());
   string why = Blocked();
   int answers = ArraySize(did);
   body += "," + Pair("mark", Quote(Mark())) + "," + Pair("trade", why == "" ? "true" : "false") + "," + Pair("why", Quote(why)) + "," + Pair("limits", LimitsJson());
   if(asked != "") body += "," + Pair("quote", QuoteJson(asked));
   if(answers > 0) body += "," + Pair("did", DidJson(answers));
   if(full) body += "," + Pair("done", DoneJson());
   body += "}";

   char data[], answer[];
   string back = "";
   int size = StringToCharArray(body, data, 0, WHOLE_ARRAY, CP_UTF8);
   if(size > 0) ArrayResize(data, size - 1);           // without the closing zero
   ResetLastError();
   int code = WebRequest("POST", Address + "/api/broker/sync", "Content-Type: application/json\r\nAuthorization: Bearer " + Key + "\r\n", 5000, data, answer, back);
   if(code == -1)
   {
      int error = GetLastError();
      if(error == 4014) { status = "Allow " + Address; hint = "in Tools > Options > Expert Advisors, then wait a moment"; }
      else status = "No internet connection (" + IntegerToString(error) + ")";
      return;
   }
   string text = CharArrayToString(answer, 0, WHOLE_ARRAY, CP_UTF8);
   string lines[], part[];
   int n = StringSplit(text, '\n', lines);
   if(n < 1 || StringSplit(lines[0], '|', part) < 2) { status = "Fidxtrade is not answering (" + IntegerToString(code) + ")"; return; }
   if(part[0] != "OK") { status = part[1]; return; }

   status = "Connected";
   hurry = false;
   if(answers > 0) ArrayRemove(did, 0, answers);       // Fidxtrade has them now
   string wanted = "";
   if(full) { dealsSent = deals; resend = false; }
   else if(deals > 1 && StringToInteger(part[1]) == 0 && !first) resend = (MathRand() % 100 == 0);   // the server lost its copy: send it again now and then
   int count = 0;
   for(int i = 1; i < n; i++)
   {
      int fields = StringSplit(lines[i], '|', part);
      if(fields == 2 && part[0] == "Q") { wanted = part[1]; hurry = true; continue; }
      if(fields == 12 && part[0] == "O") { Act(part); continue; }
      if(fields < 9 || part[0] != "C") continue;
      count++;
      ArrayResize(calls, count, 16);
      calls[count - 1].id     = part[1];
      calls[count - 1].symbol = part[2];
      calls[count - 1].buy    = (part[3] == "B");
      calls[count - 1].entry  = StringToDouble(part[4]);
      calls[count - 1].stop   = StringToDouble(part[5]);
      calls[count - 1].target = StringToDouble(part[6]);
      calls[count - 1].ref    = StringToDouble(part[7]);
      calls[count - 1].name   = part[8];
      Announce(calls[count - 1]);
   }
   ArrayResize(calls, count, 16);
   asked = wanted;
   first = false;
}

//--- Brokers quote a little differently, so the levels are moved by the gap between the two prices
bool Gap(const Call &c, double &gap)
{
   MqlTick tick;
   if(c.ref <= 0.0 || !SymbolInfoTick(c.symbol, tick) || tick.bid <= 0.0) return(false);
   gap = (tick.bid + tick.ask) / 2.0 - c.ref;
   return(MathAbs(gap) <= c.ref * 0.01);              // further apart: not the same market, so no levels
}

string Price(const string symbol, const double value) { return(DoubleToString(value, (int)SymbolInfoInteger(symbol, SYMBOL_DIGITS))); }

//--- The size whose loss at the stop is RiskPercent of the equity; 0 when even the smallest size risks more
double SizeFor(const Call &c)
{
   double tick = SymbolInfoDouble(c.symbol, SYMBOL_TRADE_TICK_SIZE), worth = SymbolInfoDouble(c.symbol, SYMBOL_TRADE_TICK_VALUE_LOSS);
   double step = SymbolInfoDouble(c.symbol, SYMBOL_VOLUME_STEP), least = SymbolInfoDouble(c.symbol, SYMBOL_VOLUME_MIN), most = SymbolInfoDouble(c.symbol, SYMBOL_VOLUME_MAX);
   if(tick <= 0.0 || worth <= 0.0 || step <= 0.0) return(0.0);
   double loss = MathAbs(c.entry - c.stop) / tick * worth;
   if(loss <= 0.0) return(0.0);
   double lots = MathFloor(AccountInfoDouble(ACCOUNT_EQUITY) * RiskPercent / 100.0 / loss / step + 0.0000001) * step;
   if(lots < least) return(0.0);
   return(MathMin(lots, most));
}

void Announce(const Call &c)
{
   int n = ArraySize(seen);
   for(int i = 0; i < n; i++) if(seen[i] == c.id) return;
   if(n >= 500) { ArrayRemove(seen, 0, 100); n = ArraySize(seen); }
   ArrayResize(seen, n + 1, 64);
   seen[n] = c.id;
   double gap = 0.0;
   if(first || !Gap(c, gap)) return;                  // signals that were already there when MetaTrader started stay quiet
   string text = "Fidxtrade: " + (c.buy ? "BUY " : "SELL ") + c.symbol + " " + Price(c.symbol, c.entry + gap) + ", stop " + Price(c.symbol, c.stop + gap) + ", target " + Price(c.symbol, c.target + gap);
   if(ScreenAlerts) Alert(text);
   if(PhoneAlerts) SendNotification(text);
}

void Label(const string id, const int row, const string text, const color ink, const int size = 9)
{
   string name = PREFIX + id;
   if(ObjectFind(0, name) < 0)
   {
      ObjectCreate(0, name, OBJ_LABEL, 0, 0, 0);
      ObjectSetInteger(0, name, OBJPROP_CORNER, CORNER_LEFT_UPPER);
      ObjectSetInteger(0, name, OBJPROP_XDISTANCE, 12);
      ObjectSetInteger(0, name, OBJPROP_YDISTANCE, 26 + row * 18);
      ObjectSetInteger(0, name, OBJPROP_FONTSIZE, size);
      ObjectSetInteger(0, name, OBJPROP_SELECTABLE, false);
      ObjectSetInteger(0, name, OBJPROP_HIDDEN, true);
      ObjectSetString(0, name, OBJPROP_FONT, "Segoe UI");
   }
   ObjectSetInteger(0, name, OBJPROP_COLOR, ink);
   ObjectSetString(0, name, OBJPROP_TEXT, text == "" ? " " : text);
}

void Level(const string id, const double price, const color ink, const string text)
{
   string name = PREFIX + id;
   if(ObjectFind(0, name) < 0)
   {
      ObjectCreate(0, name, OBJ_HLINE, 0, 0, price);
      ObjectSetInteger(0, name, OBJPROP_STYLE, STYLE_DOT);
      ObjectSetInteger(0, name, OBJPROP_BACK, true);
      ObjectSetInteger(0, name, OBJPROP_SELECTABLE, false);
      ObjectSetInteger(0, name, OBJPROP_HIDDEN, true);
   }
   ObjectSetDouble(0, name, OBJPROP_PRICE, price);
   ObjectSetInteger(0, name, OBJPROP_COLOR, ink);
   ObjectSetString(0, name, OBJPROP_TEXT, text);
   ObjectSetString(0, name, OBJPROP_TOOLTIP, text);
}

void Panel()
{
   color ink = (color)ChartGetInteger(0, CHART_COLOR_FOREGROUND), up = C'46,160,110', down = C'224,86,86';
   bool on = (status == "Connected");
   Label("title", 0, on ? (Blocked() == "" ? "Fidxtrade  Trading on" : "Fidxtrade  Connected") : "Fidxtrade  Not connected", ink, 10);
   int here = -1, n = on ? ArraySize(calls) : 0;
   for(int i = 0; i < n; i++) if(calls[i].symbol == _Symbol) { here = i; break; }
   double gap = 0.0;
   bool ok = here >= 0;
   if(ok && calls[here].id != drawnId)
   {
      ok = Gap(calls[here], gap);
      if(ok) { drawnId = calls[here].id; drawnGap = gap; }
   }
   if(!ok)
   {
      ObjectDelete(0, PREFIX + "entry");
      ObjectDelete(0, PREFIX + "stop");
      ObjectDelete(0, PREFIX + "target");
      drawnId = "";
      Label("call", 1, on ? "No signal on " + _Symbol + ".  Live elsewhere: " + IntegerToString(n) : status, ink);
      Label("size", 2, on ? "" : hint, ink);
   }
   else
   {
      double entry = calls[here].entry + drawnGap, stop = calls[here].stop + drawnGap, target = calls[here].target + drawnGap, lots = SizeFor(calls[here]);
      Label("call", 1, (calls[here].buy ? "BUY  " : "SELL  ") + Price(_Symbol, entry) + "   stop " + Price(_Symbol, stop) + "   target " + Price(_Symbol, target), calls[here].buy ? up : down);
      Label("size", 2, lots > 0.0 ? DoubleToString(lots, 2) + " lots risks about " + DoubleToString(RiskPercent, 1) + "%" : "The smallest size risks more than " + DoubleToString(RiskPercent, 1) + "%", ink);
      Level("entry", entry, ink, "Entry");
      Level("stop", stop, down, "Stop");
      Level("target", target, up, "Target");
   }
   ChartRedraw(0);
}
