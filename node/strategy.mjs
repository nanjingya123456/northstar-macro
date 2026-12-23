// Northstar Macro strategy: a low-volatility, diversified US equities book
// sized for MPPM at gamma = 10, where the daily certainty equivalent is
// roughly mu - 5 * sigma^2. Volatility is five times as expensive as return
// is valuable, so the book targets ~0.4-0.7% daily volatility, keeps a cash
// buffer, never uses leverage and never shorts. Single-name cap 15% of
// equity; total exposure 65-85% once fully built.

// Target weights at full build (sum 0.82; the rest stays in cash).
export const TARGET_WEIGHTS = Object.freeze({
  SPY: 0.15, // broad market core
  SPLV: 0.10, // low-volatility factor tilt
  'BRK.B': 0.11, // diversified, low beta
  XLP: 0.09, // consumer staples
  XLV: 0.09, // health care
  XLU: 0.07, // utilities
  PG: 0.07,
  JNJ: 0.07,
  WMT: 0.07,
});

export const FULL_EXPOSURE = Object.values(TARGET_WEIGHTS).reduce((a, b) => a + b, 0);
export const MAX_SINGLE_WEIGHT = 0.15;
export const MIN_TRADE_FRACTION = 0.005; // ignore drifts under 0.5% of equity
export const REBALANCE_BAND = 0.03; // only rebalance a name 3%+ off target

/**
 * Exposure scale per race phase. Day 1 builds to ~60% exposure, day 2 tops
 * up to full (and clears the 10-fill gate), middle days only rebalance, and
 * the final session de-risks to lock in a positive score.
 */
export function phaseScale(phase, { equity = 100000, startEquity = 100000 } = {}) {
  switch (phase) {
    case 'build1':
      return 0.6 / FULL_EXPOSURE;
    case 'build2':
      return 1;
    case 'rebalance':
      return 1;
    case 'derisk':
      // Ahead of par: cut to ~40% exposure. Behind: keep ~55% for a chance
      // to recover without doubling down on variance.
      return (equity > startEquity ? 0.4 : 0.55) / FULL_EXPOSURE;
    default:
      throw new Error(`unknown phase ${phase} (build1|build2|rebalance|derisk)`);
  }
}

/**
 * Plan the orders that move current holdings toward scaled targets.
 * positions: Map symbol -> { qty, value, markPrice }.
 * Returns [{ symbol, side, notional?, qty?, reason }] without order ids;
 * the bot stamps ids and applies cash/size caps before sending.
 */
export function planOrders({ equity, positions, phase, startEquity = 100000 }) {
  if (!(equity > 0)) throw new Error('equity must be positive');
  const scale = phaseScale(phase, { equity, startEquity });
  const minTrade = equity * MIN_TRADE_FRACTION;
  const planned = [];

  for (const [symbol, weight] of Object.entries(TARGET_WEIGHTS)) {
    const target = equity * Math.min(weight, MAX_SINGLE_WEIGHT) * scale;
    const pos = positions.get(symbol) ?? { qty: 0, value: 0, markPrice: null };
    const delta = target - pos.value;
    if (phase === 'rebalance' && Math.abs(delta) < equity * REBALANCE_BAND) continue;
    if (Math.abs(delta) < minTrade) continue;
    if (delta > 0) {
      planned.push({ symbol, side: 'buy', notional: delta, reason: `${phase} toward ${(weight * scale * 100).toFixed(1)}%` });
    } else if (pos.qty > 0 && pos.markPrice > 0) {
      const sellQty = Math.min(pos.qty, Math.abs(delta) / pos.markPrice);
      if (sellQty > 0) {
        planned.push({ symbol, side: 'sell', qty: sellQty, notional: Math.abs(delta), reason: `${phase} trim to target` });
      }
    }
  }

  // Sells first so proceeds fund buys; then largest buys first, so a partial
  // run (rate limit, session close) still leaves a sensible book.
  return planned.sort((a, b) => (a.side === b.side ? b.notional - a.notional : a.side === 'sell' ? -1 : 1));
}

/** Daily-loss guard: after a >1.2% down day, halve exposure next session. */
export function lossGuardScale(dayReturn) {
  return dayReturn < -0.012 ? 0.5 : 1;
}
