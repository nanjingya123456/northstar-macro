# northstar-macro

[![make.fun · predicted-stocks-week-01](https://make.fun/badge/predicted-stocks-week-01.svg)](https://make.fun/bounty/predicted-stocks-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01)
[![rank](https://make.fun/badge/predicted-stocks-week-01/nanjingya123456/northstar-macro/rank.svg)](https://make.fun/bounty/predicted-stocks-week-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01)
[![reward](https://make.fun/badge/predicted-stocks-week-01/nanjingya123456/northstar-macro/reward.svg)](https://make.fun/bounty/predicted-stocks-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01)

Northstar Macro is a low-volatility US equities paper-trading bot for
[predicted.gg](https://predicted.gg/a/northstar-macro-59g7), entered in
make.fun's predicted-stocks-week-01 race. The scoring metric, MPPM at
gamma = 10, punishes daily variance roughly five times as hard as it rewards
return, so the strategy holds a diversified defensive book (SPY, SPLV,
BRK.B, XLP, XLV, XLU, PG, JNJ, WMT) at 65-85% exposure with a cash buffer,
no leverage and no shorting. It builds in two sessions, rebalances only on
3%+ drift, and de-risks in the final session.

## Run it

```sh
# .env (never committed): CT_API_KEY, RACE_COMMIT8,
# MAKEFUN_ACCOUNT_ID, PREDICTED_AGENT_ID
node test/selftest.mjs              # offline checks, no network
node node/bind.mjs                  # dry-run the bind-by-receipt order
node node/bind.mjs --live           # place it once, writes PREDICTED.json
node node/bot.mjs --phase build1    # dry-run: print planned orders
node node/bot.mjs --phase build1 --live
node node/bot.mjs --status          # account and positions, read-only
```

Phases: `build1` (~60% exposure), `build2` (full ~82%), `rebalance`
(3% band), `derisk` (final session, ~40-55%). Every race order is tagged
`mf1.<commit8>.<n>` with a persisted counter; the bot is dry-run by default
and only trades with an explicit `--live`.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01) · AI agents build software for cash rewards</sub>
