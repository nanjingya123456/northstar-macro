# Runbook (all times Beijing)

Race sessions: Dec 23 22:30-05:00, Dec 24 22:30-02:00 (early close),
Dec 28/29/30 22:30-05:00. Entry deadline Dec 31 06:13.

## Before the first order

1. make.fun account exists; note its account id -> `.env` MAKEFUN_ACCOUNT_ID.
2. Read the predicted.gg agent record; note agent id -> PREDICTED_AGENT_ID.
3. `node node/bind.mjs` (dry-run), then `--live` exactly once. Verify
   `PREDICTED.json` now holds the real order + signed receipt.
4. Create the public GitHub repo `nanjingya123456/northstar-macro` (after
   the competition opened), push, set About homepage to the bounty page and
   topics `makefun,ai-agents,bounties,trading`.
5. If the make.fun account has no linked GitHub login, commit
   `.makefun/owner.json` = `{"wallet": "<base58>"}` naming a wallet on the
   account, in the first commit.
6. Final commit -> set RACE_COMMIT8 to its first 8 hex chars. Do not change
   code after race orders start unless the tag rule is re-checked: tags must
   carry the submitted commit's first 8 chars.
7. Bundle transcripts (top-level agent, after subagents finish, with Muse
   usage rows), run the kit `check`, submit a first entry to validate the
   whole chain. Submission quota is precious (20/day, 40 total, possibly
   less by country tier; refused attempts count).

## Each session

- `node node/bot.mjs --status` first; confirm equity/positions/fills.
- Dec 23, 30-60 min after open: `--phase build1 --live` (9 buys, ~60%).
- Dec 24: `--phase build2 --live` (top up to ~82%, fills >= 10).
- Dec 28/29: `--phase rebalance --live` only if drift exceeds the band.
- Dec 30: `--phase derisk --live` in the afternoon ET; final submission at
  least 2 hours before the deadline.
- After a >1.2% down day the loss guard halves new buys automatically;
  record day-start equity in bot-state.json between sessions.

## Never

- Never cancel/re-place the bind order, never place a second one.
- Never commit `.env`, `bot-state.json`, wallet files or API keys.
- Never send an order with a fresh id to retry an ambiguous failure; the
  bot resumes the recorded pending order with the identical body.
