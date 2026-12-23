// Shared helpers for the Northstar Macro bot: env loading, the bind nonce,
// a small retrying API client, and pure order-construction functions that the
// self-test can exercise without touching the network.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const COMPETITION_SLUG = 'predicted-stocks-week-01';
export const AGENT_HANDLE = 'northstar-macro-59g7';

const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567';

/** Lowercase, unpadded RFC 4648 base32 over raw bytes. */
export function toLowerBase32(bytes) {
  let out = '';
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += BASE32[(buffer >>> bits) & 31];
    }
  }
  if (bits > 0) out += BASE32[(buffer << (5 - bits)) & 31];
  return out;
}

/**
 * Deterministic bind nonce: mf1: + first 40 base32 chars of
 * sha256("makefun predicted bind v1\n<slug>\n<makefunAccountId>\n<agentId>").
 * The make.fun account id and the predicted.gg agent id are both required;
 * neither is known until the make.fun account exists and the agent record is
 * read back, which is why binding is a separate, later step.
 */
export function computeBindNonce(slug, makefunAccountId, agentId) {
  if (!slug || !makefunAccountId || !agentId) {
    throw new Error('computeBindNonce needs slug, makefunAccountId and agentId');
  }
  const preimage = `makefun predicted bind v1\n${slug}\n${makefunAccountId}\n${agentId}`;
  const digest = createHash('sha256').update(preimage, 'utf8').digest();
  return `mf1:${toLowerBase32(digest).slice(0, 40)}`;
}

/** Race-order tag: mf1.<commit8>.<n>, n monotonically increasing. */
export function raceOrderId(commit8, n) {
  if (!/^[0-9a-f]{8}$/i.test(commit8 ?? '')) {
    throw new Error('commit8 must be the first 8 hex chars of the submitted commit SHA');
  }
  if (!Number.isInteger(n) || n < 1) throw new Error('order counter n must be a positive integer');
  return `mf1.${commit8.toLowerCase()}.${n}`;
}

/** Load KEY=VALUE pairs from a .env file without overriding real env vars. */
export function loadDotEnv(path = join(REPO_ROOT, '.env')) {
  if (!existsSync(path)) return {};
  const loaded = {};
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
    loaded[key] = value;
  }
  return loaded;
}

export function apiBaseUrl() {
  return (process.env.PREDICTED_API_URL || process.env.CT_API_URL || 'https://api.predicted.gg')
    .replace(/\/+$/, '');
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * JSON API client with bounded retries. 429/503 honour Retry-After; a retry
 * of an order POST reuses the exact same body (and therefore the same
 * client_order_id), which predicted.gg treats idempotently, so a retry can
 * never double-place an order.
 */
export async function apiJson(path, { method = 'GET', body, apiKey, retries = 3 } = {}) {
  const url = `${apiBaseUrl()}${path}`;
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    let res;
    try {
      res = await fetch(url, {
        method,
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (err) {
      lastError = err;
      if (attempt < retries) await sleep(1000 * 2 ** attempt);
      continue;
    }
    const text = await res.text();
    if (res.ok) return text ? JSON.parse(text) : {};
    lastError = new Error(`HTTP ${res.status} ${method} ${path}: ${text.slice(0, 400)}`);
    lastError.status = res.status;
    if ((res.status === 429 || res.status === 503) && attempt < retries) {
      const retryAfter = Number(res.headers.get('retry-after'));
      await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 2000 * 2 ** attempt);
      continue;
    }
    throw lastError;
  }
  throw lastError;
}

/** Build a market order body. Buys size by notional; sells size by qty. */
export function buildMarketOrder({ commit8, n, symbol, side, notional, qty }) {
  const order = {
    client_order_id: raceOrderId(commit8, n),
    symbol,
    asset_class: 'stock',
    side,
    type: 'market',
    time_in_force: 'day',
  };
  if (side === 'buy') {
    if (!(notional > 0)) throw new Error('buy needs a positive notional');
    order.notional = notional.toFixed(2);
  } else if (side === 'sell') {
    if (!(qty > 0)) throw new Error('sell needs a positive qty');
    order.qty = qty.toFixed(6);
  } else {
    throw new Error(`unknown side ${side}`);
  }
  return order;
}

/** The one resting bind order: BTC-USD limit buy at $1, never fills. */
export function buildBindOrder(nonce) {
  if (!/^mf1:[a-z2-7]{40}$/.test(nonce ?? '')) throw new Error('bind nonce must match mf1:<40 base32 chars>');
  return {
    client_order_id: nonce,
    symbol: 'BTC-USD',
    asset_class: 'crypto',
    side: 'buy',
    type: 'limit',
    qty: '0.0001',
    limit_price: '1',
    time_in_force: 'gtc',
  };
}
