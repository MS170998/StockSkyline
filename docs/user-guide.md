# User guide

- [Finding your way around](#finding-your-way-around)
- [Find shares](#find-shares)
- [Study one share](#study-one-share)
- [Ask your own bot](#ask-your-own-bot)
- [Follow the market](#follow-the-market)
- [Where the prices come from](#where-the-prices-come-from)
- [Connect Upstox (optional, free)](#connect-upstox-optional-free)
- [Use your own data key (optional)](#use-your-own-data-key-optional)
- [Where your lists are kept](#where-your-lists-are-kept)
- [Bring in your own data](#bring-in-your-own-data)
- [Test a strategy](#test-a-strategy)

## Finding your way around

The bar on the left switches between the six pages, and so do Alt+1 to Alt+6.

Ctrl+K (Cmd+K on a Mac) finds any share, page or command. For example, `reliance 15m` opens that chart on that timeframe.

Alerts are checked every 15 seconds while the app is open. When it's closed, they stop.

## Find shares

On the Scanner page, say what you want in everyday words, such as *midcap companies with high ROE and low debt*. The app shows the rule it made. Click the rule to change it. There is no AI in this: it knows a fixed set of words, and tells you which ones it left out.

You can also write the rule yourself, for example `rsi < 30 and dma50 > 0 and turnover > 10cr`. **What can I write?** lists every word.

- **Price, Company and Scores** switch the columns.
- **Joined** shows when each share entered the scan and how far it has moved since. It looks back up to 40 trading days, and uses today's company figures for all of them. Scans on futures figures don't have it.
- **New today only** keeps the shares that weren't in the scan at the last close.
- **Alert me** tells you when a share joins. The whole market is checked every two minutes while the app is open.
- Tick two to four shares to compare them side by side.

Scans can be saved, turned into a watchlist or downloaded.

**Scores** run from 1 to 99 and rank a share against every other NSE share. Quality, Value and Growth come from yearly accounts, Momentum and Low risk from prices. They rank published figures. They don't say what to buy.

Company accounts come in slowly in the background, the Nifty 500 first. All of them take about an hour of having the app open, and they are fetched again after 14 days. Until then some shares have no figures. Shares listed only on BSE have no company accounts.

To make a watchlist from a file, press **Add lists** above your watchlist, then **Choose a file**. It reads a CSV or text file with symbols, company names or ISINs.

## Study one share

The Details tab beside the chart describes the share in plain sentences, shows its scores, and compares it with others in its sector.

It also names shapes it finds on the chart you have open, such as a double bottom or a narrowing triangle. **Draw it** puts the lines on the chart. A shape is something that has happened. It doesn't say what comes next.

## Ask your own bot

The **Ask a bot** tab beside the chart talks to any AI bot you choose. It can explain the chart, and suggest lines, zones, notes, alerts and strategies. Nothing is added until you press **Add**, and **Remove** takes it back.

**To connect one,** press **Add a bot**, type its web address and its key, and press **Find its models**. Pick a model and press **Test and save**. This sends one short question, and the bot is saved once it answers. You can add as many as you like and switch between them.

| Bot | Address | Key |
|---|---|---|
| Grok | `https://api.grok.com/v1` | From console.x.ai |
| ChatGPT's models | `https://api.openai.com/v1` | From platform.openai.com |
| Claude | `https://api.anthropic.com/v1` | From platform.claude.com |
| Gemini | `https://generativelanguage.googleapis.com/v1beta/openai` | From Google AI Studio |
| OpenRouter, for many models with one key | `https://openrouter.ai/api/v1` | From openrouter.ai |
| Ollama, on your own computer | `http://localhost:11434` | None |
| LM Studio, on your own computer | `http://localhost:1234` | Usually none |
| OpenManus, on your own computer | `http://localhost:10000` | None |

These are only examples. Any bot works if it has a web address and answers in one of these ways: `/chat/completions`, `/responses`, `/messages`, or the open Agent2Agent (A2A) standard. The app finds out which.

- **A paid chat plan is not a key.** The chat website or phone app can't be connected. Most companies give out keys separately and charge for each question.
- **OpenManus** has to be listening first. In its folder, run `pip install a2a-sdk==0.2.5` once, then `python -m protocol.a2a.app.main`. Its makers call this part experimental. Agents like this can run programs and change files on your computer, so only run one you trust.
- **For anything else,** such as your own small server, press **Set it up by hand** and choose **Something else**. Write the JSON to send, with `{{question}}` where the question goes, and say where the answer is, for example `result.text`. The bot has to answer in the same request. One that only takes a job and answers later won't work.

**What is sent.** Your question, this chat with the same bot, the name of the chart, the indicators on it and the number of bars you choose. Pick **No prices** to leave the figures out. **What is sent?** shows every word before you ask. Your holdings, watchlists and alerts are never sent. The bot's company handles what it gets under its own terms, and the price sources may not allow passing their prices on. A bot on your own computer keeps it all there.

**Keys** are kept in your computer's own password store, not in the app's files, and each one is only sent to the address you typed it for. Type a key only in its own box. The address, and what you write under **Set it up by hand**, are saved as plain text. Linux needs a password store such as GNOME Keyring or KWallet for this.

Bots can be wrong, also when they sound sure. Use the answers for study. They are not financial advice.

## Follow the market

The Markets page has six tabs.

- **Daily brief** shows the Nifty, the night's world markets, the levels the Nifty is between, today's events, your own lists and the headlines on one page. **Read aloud** says it all in short sentences with your computer's own voice.
- **Movers** shows the sectors and shares that moved most, how many shares are above their 50-day average, and what foreign and Indian funds hold.
- **Heatmap** shows the day in one picture, for Indian shares, US shares or coins. Bigger companies get bigger tiles.
- **Rotation** shows which sectors are getting stronger. Press **Play** to watch the past weeks, or compare with another index.
- **Calendar** shows results, dividends, splits, option expiries and big economic days for five weeks from this one. Pick every NSE share, the Nifty 500, US shares for the next five days, or only your own lists and holdings. **Smaller economic news** is off until you press it. **Add to my calendar** saves the ones ahead as a file that Google Calendar, Apple Calendar and Outlook can open.
- **Deals and news** shows the large deals each buyer and seller made, company announcements and the headlines.

## Where the prices come from

| Market | Source | How fresh |
|---|---|---|
| Indian shares and indices | Yahoo for prices and long history; the exchanges' own daily files for the scanner, options and Markets page; your own Upstox account if you connect one | Yahoo's NSE prices move during the day, BSE prices can be late. Without Upstox, the scanner and Markets page follow the 400 or so busiest NSE shares during the day; the rest, and all option prices, are from the last close |
| US shares and ETFs | Yahoo, then Nasdaq's public pages | During the day |
| Crypto | Binance, then Coinbase and Kraken | Live |
| Currencies | Yahoo, then Kraken | During the day |
| Index futures (type `NQ` or `ES`) | Yahoo | About 10 minutes late |
| World indices and shares (type `YAHOO:^FTSE`) | Yahoo | Varies |
| Deriv's synthetic indices (type `R_75`) | Deriv | Live |
| Russian shares (type `SBER.ME`) | Moscow Exchange | About 15 minutes late |
| Economic calendar | Forex Factory | This week only |

All of these are free and none needs an account. They can be late, be wrong or stop working.

The first time it opens, the app downloads about 130 days of exchange files (roughly 20 MB). After that it fetches only new days.

## Connect Upstox (optional, free)

A free Upstox account adds the five best buyers and sellers, live option chains, whole-market updates and minute charts back to 2022.

Click the market status at the top right and follow the steps. It uses a read-only token that lasts a year and can't place orders. It is saved on your computer and sent only to Upstox. **Disconnect** in the same window removes it.

## Use your own data key (optional)

If you have a key from Alpaca, Polygon or OANDA, charts can use it first and the free sources after it.

Close the app, put this in `data/feeds.json` inside the app's own folder ([below](#where-your-lists-are-kept)), leave out what you don't use, and open the app again:

```json
{
  "alpaca": { "keyId": "PK...", "secretKey": "...", "feed": "iex" },
  "polygon": { "apiKey": "..." },
  "oanda": { "token": "...", "account": "practice" }
}
```

Each key goes only to its own provider. `"account"` is `"practice"` for a demo account's token and `"live"` for a real one's.

## Where your lists are kept

| System | Folder |
|---|---|
| Mac | `~/Library/Application Support/com.stockskyline.desktop` |
| Windows | `%APPDATA%\com.stockskyline.desktop` |
| Linux | `~/.local/share/com.stockskyline.desktop` |

`data` holds your watchlists, drawings, alerts and holdings. `custom` holds your own indicators. To move to another computer, copy both. Bot keys are not in there, so type those again.

## Bring in your own data

- **Indicators.** Each one is a small JavaScript file. Write one in the Indicator editor tab; three examples come with the app. [Custom indicators](custom-indicators.md) explains the format.
- **Bars from a CSV file.** Strategy tester, **Import bars**. Columns `time, open, high, low, close, volume`, one symbol per file. Exports from Alpaca, TradingView and MetaTrader read as they are. The file charts as `CSV:NAME`, on its own timeframe and any longer one.
- **A signal from a CSV file.** Strategy tester, **Import signal**. Columns `time, position`, where position is `1` (long), `0` (flat) or `-1` (short), held from that bar's close and filled at the next bar's open. Open the bars it was made on first.

## Test a strategy

In the Strategy tester, describe the strategy in everyday words, such as *buy when RSI goes below 30, sell when it goes above 60, stop loss 5%*, and press **Fill in the rules**. Check what it filled in before you run it.

Under **Costs**, choose Indian charges for delivery, intraday or futures to count brokerage, STT, stamp duty and the rest on each trade. The report shows what they came to, every month's gain or loss, and the longest run of losing trades.

You can also build the rules yourself, or press **Edit as JSON**:

```json
{
  "indicators": { "fast": { "id": "ema", "params": { "length": 9 } }, "slow": { "id": "ema", "params": { "length": 21 } } },
  "entryLong": [{ "left": "fast", "op": "crossesAbove", "right": "slow" }],
  "exitLong": [{ "left": "fast", "op": "crossesBelow", "right": "slow" }],
  "stopLossPct": 5, "feePct": 0.1, "slippagePct": 0.05
}
```

All entry conditions must be true. So must all exit conditions, unless `"exitMatch"` is `"any"`. The comparisons are `>`, `<`, `>=`, `<=`, `crossesAbove`, `crossesBelow` and `crosses`.

Each side is a number, a price (`close`, `high`, `hl2` and so on), an indicator, or one of its outputs, such as `macd.signal`. Signals are read at a bar's close and filled at the next bar's open. The top of [`app/lib/backtest.js`](../app/lib/backtest.js) lists every setting.

A backtest shows how rules did on past prices. It doesn't tell you whether the result was luck.
