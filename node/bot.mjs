// Northstar Macro live bot. Dry-run by default: it prints the orders it
// would place and sends nothing. Pass --live (with CT_API_KEY in .env and
// RACE_COMMIT8 set to the submitted commit) to actually trade.
//
//   node node/bot.mjs --phase build1            # dry-run plan
//   node node/bot.mjs --phase build1 --live     # place the orders
//   node node/bot.mjs --status                  # account + positions, read-only
//
// Safety rails: counter persisted before every send (ids never repeat),
// pending order recorded so a crash resumes with the same client_order_id,
// account/positions re-read before planning, single-order cap 15% of equity,
// buys capped by available cash, 429/503 retried with the identical body.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { apiJson, buildMarketOrder, loadDotEnv, REPO_ROOT } from './lib.mjs';
import { lossGuardScale, planOrders } from './strategy.mjs';

const STATE_PATH = join(REPO_ROOT, 'bot-state.json');

function loadState() {
  if (!existsSync(STATE_PATH)) return { counter: 0, pending: null, dayStartEquity: null, history: [] };
  return JSON.parse(readFileSync(STATE_PATH, 'utf8'));
}

function saveState(state) {
  mkdirSync(dirname(STATE_PATH), { recursive: true });
  writeFileSync(STATE_PATH, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
}

function parseArgs(argv) {
  const args = { phase: 'build1', live: false, status: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--live') args.live = true;
    else if (argv[i] === '--status') args.status = true;
    else if (argv[i] === '--phase') args.phase = argv[++i];
    else throw new Error(`unknown argument ${argv[i]}`);
  }
  return args;
}

function normalisePositions(payload) {
  const items = payload.items ?? payload.positions ?? [];
  const map = new Map();
  for (const p of items) {
    const qty = Number(p.qty ?? 0);
    const markPrice = p.mark_price != null ? Number(p.mark_price) : null;
    const value = p.market_value != null ? Number(p.market_value) : markPrice ? qty * markPrice : 0;
    map.set(String(p.symbol), { qty, value, markPrice });
  }
  return map;
}

async function fetchBook(apiKey) {
  const [account, positionsPayload] = await Promise.all([
    apiJson('/v1/account', { apiKey }),
    apiJson('/v1/positions', { apiKey }),
  ]);
  const equity = Number(account.equity ?? account.portfolio_value ?? 0);
  const cash = Number(account.cash ?? account.buying_power ?? 0);
  if (!(equity > 0)) throw new Error('account equity unavailable or non-positive');
  return { account, equity, cash, positions: normalisePositions(positionsPayload) };
}

async function main() {
  loadDotEnv();
  const args = parseArgs(process.argv.slice(2));
  const apiKey = process.env.CT_API_KEY?.trim();
  const commit8 = (process.env.RACE_COMMIT8 || (args.live ? '' : 'deadbeef')).toLowerCase();
  if (args.live && !apiKey) throw new Error('CT_API_KEY missing: put it in .env (never commit it)');
  if (args.live && !/^[0-9a-f]{8}$/.test(commit8)) {
    throw new Error('RACE_COMMIT8 must be the first 8 hex chars of the submitted commit');
  }

  // Without a key we can still dry-run against a synthetic flat $100k book,
  // which is how the order construction gets verified before race day.
  const book = apiKey
    ? await fetchBook(apiKey)
    : { account: {}, equity: 100000, cash: 100000, positions: new Map() };
  const { equity, cash, positions } = book;

  console.log(`equity=$${equity.toFixed(2)} cash=$${cash.toFixed(2)} positions=${positions.size} mode=${args.live ? 'LIVE' : 'dry-run'}`);
  for (const [symbol, p] of positions) {
    console.log(`  ${symbol}: qty=${p.qty} value=$${p.value.toFixed(2)} (${((p.value / equity) * 100).toFixed(1)}%)`);
  }
  if (args.status) return;

  const state = loadState();
  if (state.pending && args.live) {
    console.log(`resuming pending order ${state.pending.client_order_id} with the identical body`);
    const accepted = await apiJson('/v1/orders', { method: 'POST', body: state.pending, apiKey });
    state.history.push({ ...state.pending, order_id: accepted.receipt?.order_id ?? accepted.order?.id, at: new Date().toISOString() });
    state.pending = null;
    saveState(state);
  }

  const dayReturn = state.dayStartEquity ? equity / state.dayStartEquity - 1 : 0;
  const guard = lossGuardScale(dayReturn);
  if (guard < 1) console.log(`loss guard active (day return ${(dayReturn * 100).toFixed(2)}%): exposure halved`);

  let planned = planOrders({ equity, positions, phase: args.phase });
  if (guard < 1) {
    planned = planned
      .map((o) => (o.side === 'buy' ? { ...o, notional: o.notional * guard } : o))
      .filter((o) => o.side === 'sell' || o.notional >= equity * 0.005);
  }

  let cashLeft = cash * 0.98;
  for (const plan of planned) {
    let { notional } = plan;
    if (plan.side === 'buy') {
      notional = Math.min(notional, equity * 0.15, cashLeft);
      if (notional < equity * 0.005) {
        console.log(`skip buy ${plan.symbol}: capped notional $${notional.toFixed(2)} below minimum`);
        continue;
      }
      cashLeft -= notional;
    }
    state.counter += 1;
    const order = buildMarketOrder({
      commit8,
      n: state.counter,
      symbol: plan.symbol,
      side: plan.side,
      notional,
      qty: plan.qty,
    });
    console.log(`${args.live ? 'PLACE' : 'would place'} ${JSON.stringify(order)} (${plan.reason})`);
    if (!args.live) continue;
    state.pending = order;
    saveState(state); // counter + pending durable before the send
    const accepted = await apiJson('/v1/orders', { method: 'POST', body: order, apiKey });
    state.history.push({ ...order, order_id: accepted.receipt?.order_id ?? accepted.order?.id, at: new Date().toISOString() });
    state.pending = null;
    saveState(state);
    console.log(`  accepted order=${state.history.at(-1).order_id} status=${accepted.order?.status ?? 'accepted'}`);
  }
  if (!args.live) console.log('dry-run only: nothing was sent. Re-run with --live to trade.');
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
