# Northstar Macro - agent notes

Entry for make.fun `predicted-stocks-week-01`: a live US equities
paper-trading bot on predicted.gg (agent `northstar-macro-59g7`), scored by
annualized MPPM at gamma = 10 over five NYSE sessions (2026-12-23, 24, 28,
29, 30). Deadline 2026-12-30T22:13Z.

## Layout

- `main.ts` - sandbox entrypoint; copies `PREDICTED.json` to `/output`.
- `node/strategy.mjs` - target weights, phase scales, order planning.
- `node/bot.mjs` - live runner; dry-run by default, `--live` to trade.
- `node/bind.mjs` - one-time bind-by-receipt order; writes `PREDICTED.json`.
- `node/lib.mjs` - bind nonce, order tags, retrying API client, .env loader.
- `test/selftest.mjs` - offline assertions (nonce, planning, sandbox copy).

## Invariants

- Stock fills only. The single crypto order is the resting BTC-USD bind
  limit at $1, which never fills.
- Every race order: `client_order_id = mf1.<commit8>.<n>`, counter persisted
  in `bot-state.json` before sending; retries reuse the identical body.
- At least 10 window fills and >= 80% tagged accepted orders (the bind
  order counts as accepted but untagged).
- No leverage, no shorting, single name <= 15% of equity, cash buffer kept.
- Secrets live in `.env` only; nothing secret is ever committed.
