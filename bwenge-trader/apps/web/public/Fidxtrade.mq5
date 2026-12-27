//+------------------------------------------------------------------+
//| Fidxtrade for MetaTrader 5                                       |
//| Shows your account in Fidxtrade and Fidxtrade's signals here.    |
//| It cannot trade: there is no trading call anywhere in this file. |
//+------------------------------------------------------------------+
#property copyright "Fidxtrade"
#property version   "1.00"
#property description "Your account in Fidxtrade, live signals on this chart. It never opens, changes or closes a trade."

input string Address       = "https://trader.bwenge.space"; // Fidxtrade address
input string Key           = "";                            // Your key (from Fidxtrade)
input double RiskPercent   = 1.0;                           // Risk per trade, % of equity (for the size shown)
input bool   ScreenAlerts  = true;                          // Alert on this computer for a new signal
input bool   PhoneAlerts   = false;                         // Also push to the MetaTrader app on your phone

#define PREFIX "fidx_"
#define MAX_RESULTS 1000

struct Call { string id; string symbol; bool buy; double entry; double stop; double target; double ref; string name; };

Call   calls[];
string seen[];
string status = "Connecting", hint = "";   // MetaTrader shows at most 63 characters of a label
bool   first = true, resend = true;
int    dealsSent = -1;
string drawnId = "";
double drawnGap = 0.0;

int OnInit()
{
   if(StringLen(Key) < 20) status = "No key. Download this file again in Fidxtrade";
   EventSetTimer(3);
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

void Sync()
{
   hint = "";
   if(!TerminalInfoInteger(TERMINAL_CONNECTED)) { status = "MetaTrader has no connection to the broker"; return; }
   HistorySelect(TimeCurrent() - 365 * 86400, TimeCurrent() + 86400);
   int deals = HistoryDealsTotal();
   bool full = resend || deals != dealsSent;
   string body = "{" + Pair("account", AccountJson()) + "," + Pair("open", OpenJson()) + "," + Pair("names", NamesJson());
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
   if(full) { dealsSent = deals; resend = false; }
   else if(deals > 1 && StringToInteger(part[1]) == 0 && !first) resend = (MathRand() % 100 == 0);   // the server lost its copy: send it again now and then
   int count = 0;
   for(int i = 1; i < n; i++)
   {
      if(StringSplit(lines[i], '|', part) < 9 || part[0] != "C") continue;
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
   Label("title", 0, on ? "Fidxtrade  Connected" : "Fidxtrade  Not connected", ink, 10);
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
