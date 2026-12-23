// Offline self-tests: bind nonce shape/determinism, order tagging, strategy
// planning on synthetic books, and the sandbox copy step. No network, no key.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildBindOrder, buildMarketOrder, computeBindNonce, raceOrderId, toLowerBase32 } from '../node/lib.mjs';
import { FULL_EXPOSURE, planOrders, TARGET_WEIGHTS } from '../node/strategy.mjs';

// base32: RFC 4648 test vectors, lowercased and unpadded.
assert.equal(toLowerBase32(Buffer.from('f')), 'my');
assert.equal(toLowerBase32(Buffer.from('fo')), 'mzxq');
assert.equal(toLowerBase32(Buffer.from('foo')), 'mzxw6');
assert.equal(toLowerBase32(Buffer.from('foobar')), 'mzxw6ytboi');

// Bind nonce: deterministic, right shape, sensitive to every input.
const nonce = computeBindNonce('predicted-stocks-week-01', 'acct_fake_123', 'agt_fake_456');
assert.match(nonce, /^mf1:[a-z2-7]{40}$/);
assert.equal(nonce, computeBindNonce('predicted-stocks-week-01', 'acct_fake_123', 'agt_fake_456'));
assert.notEqual(nonce, computeBindNonce('predicted-stocks-week-01', 'acct_fake_999', 'agt_fake_456'));
assert.notEqual(nonce, computeBindNonce('other-slug', 'acct_fake_123', 'agt_fake_456'));
assert.throws(() => computeBindNonce('predicted-stocks-week-01', '', 'agt_x'));

// Bind order body matches the RULES exactly.
assert.deepEqual(buildBindOrder(nonce), {
  client_order_id: nonce,
  symbol: 'BTC-USD',
  asset_class: 'crypto',
  side: 'buy',
  type: 'limit',
  qty: '0.0001',
  limit_price: '1',
  time_in_force: 'gtc',
});

// Race tags and market orders.
assert.equal(raceOrderId('ABCDEF12', 3), 'mf1.abcdef12.3');
assert.throws(() => raceOrderId('xyz', 1));
const buy = buildMarketOrder({ commit8: 'abcdef12', n: 1, symbol: 'SPY', side: 'buy', notional: 15000 });
assert.equal(buy.notional, '15000.00');
assert.equal(buy.asset_class, 'stock');
assert.equal(buy.time_in_force, 'day');
const sell = buildMarketOrder({ commit8: 'abcdef12', n: 2, symbol: 'SPY', side: 'sell', qty: 10.5 });
assert.equal(sell.qty, '10.500000');

// Strategy: weights sane, day-1 plan builds ~60% across all nine names.
assert.ok(FULL_EXPOSURE > 0.8 && FULL_EXPOSURE < 0.85, `full exposure ${FULL_EXPOSURE}`);
assert.ok(Math.max(...Object.values(TARGET_WEIGHTS)) <= 0.15);
const day1 = planOrders({ equity: 100000, positions: new Map(), phase: 'build1' });
assert.equal(day1.length, 9);
assert.ok(day1.every((o) => o.side === 'buy'));
const day1Total = day1.reduce((sum, o) => sum + o.notional, 0);
assert.ok(Math.abs(day1Total - 60000) < 1, `day1 total ${day1Total}`);

// Day 2 tops up to full exposure; rebalance ignores small drift; de-risk sells.
const held = new Map(day1.map((o) => [o.symbol, { qty: o.notional / 100, value: o.notional, markPrice: 100 }]));
const day2 = planOrders({ equity: 100000, positions: held, phase: 'build2' });
assert.ok(Math.abs(day2.reduce((s, o) => s + o.notional, 0) - (FULL_EXPOSURE * 100000 - 60000)) < 1);
const full = new Map(
  Object.entries(TARGET_WEIGHTS).map(([s, w]) => [s, { qty: (w * 100000) / 100, value: w * 100000, markPrice: 100 }]),
);
// At target, the 3% band suppresses every rebalance order; a large equity
// move with stale holdings breaches the band for the largest names.
assert.equal(planOrders({ equity: 100000, positions: full, phase: 'rebalance' }).length, 0);
assert.ok(planOrders({ equity: 130000, positions: full, phase: 'rebalance' }).length >= 1);
const derisk = planOrders({ equity: 101000, positions: full, phase: 'derisk' });
assert.ok(derisk.length > 0 && derisk.every((o) => o.side === 'sell'));

// Sandbox entrypoint copies PREDICTED.json byte for byte.
const dir = mkdtempSync(join(tmpdir(), 'northstar-'));
writeFileSync(join(dir, 'PREDICTED.json'), '{"handle":"x"}\n');
execFileSync(process.execPath, ['main.ts'], {
  cwd: new URL('..', import.meta.url).pathname,
  env: { ...process.env, MAKEFUN_BOT_DIR: dir, MAKEFUN_OUTPUT_DIR: join(dir, 'out') },
});
assert.equal(readFileSync(join(dir, 'out', 'PREDICTED.json'), 'utf8'), '{"handle":"x"}\n');

console.log('selftest: all assertions passed');
