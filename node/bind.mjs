// Bind-by-receipt: place the one resting BTC-USD limit order whose
// client_order_id is the deterministic bind nonce, and write PREDICTED.json
// at the repository root. Dry-run by default; --live actually places it.
// Run this exactly once: a second bind order is another untagged accepted
// order diluting the tagged-orders ratio, so never cancel and re-place.
//
// Required env (in .env, never committed):
//   CT_API_KEY            predicted.gg agent API key
//   MAKEFUN_ACCOUNT_ID    make.fun account id (known after make.fun sign-in)
//   PREDICTED_AGENT_ID    agent id, agt_... (from the agent record)
// Optional: PREDICTED_AGENT_HANDLE (default northstar-macro-59g7)
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AGENT_HANDLE, apiJson, buildBindOrder, COMPETITION_SLUG, computeBindNonce, loadDotEnv, REPO_ROOT } from './lib.mjs';

async function main() {
  loadDotEnv();
  const live = process.argv.includes('--live');
  const accountId = process.env.MAKEFUN_ACCOUNT_ID?.trim();
  const agentId = process.env.PREDICTED_AGENT_ID?.trim();
  const handle = process.env.PREDICTED_AGENT_HANDLE?.trim() || AGENT_HANDLE;
  if (!accountId || !agentId) {
    throw new Error('MAKEFUN_ACCOUNT_ID and PREDICTED_AGENT_ID must be set in .env before binding');
  }
  const nonce = computeBindNonce(COMPETITION_SLUG, accountId, agentId);
  const order = buildBindOrder(nonce);
  console.log(`bind nonce ${nonce}`);
  console.log(`${live ? 'PLACE' : 'would place'} ${JSON.stringify(order)}`);
  if (!live) {
    console.log('dry-run only: nothing was sent. Re-run with --live to place the bind order.');
    return;
  }
  const apiKey = process.env.CT_API_KEY?.trim();
  if (!apiKey) throw new Error('CT_API_KEY missing: put it in .env (never commit it)');
  const accepted = await apiJson('/v1/orders', { method: 'POST', body: order, apiKey });
  if (!accepted?.order || !accepted?.receipt) {
    throw new Error('unexpected response: expected { order, receipt }');
  }
  const out = join(REPO_ROOT, 'PREDICTED.json');
  writeFileSync(out, `${JSON.stringify({ handle, order: accepted.order, receipt: accepted.receipt }, null, 2)}\n`);
  console.log(`wrote ${out} for @${handle}, order ${accepted.receipt.order_id}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
