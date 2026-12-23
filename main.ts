// Sandbox entrypoint (Node 22, stdlib only).
// The grader runs this in a network-isolated container; its only job is to
// hand the bind-by-receipt file to the scorer. Live trading happens outside
// the sandbox, in node/bot.mjs, on the entrant's own machine.
import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const sourceDir = process.env.MAKEFUN_BOT_DIR ?? '/bot';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(outputDir, { recursive: true });
try {
  copyFileSync(join(sourceDir, 'PREDICTED.json'), join(outputDir, 'PREDICTED.json'));
  console.log('PREDICTED.json copied to output');
} catch (err) {
  console.error(`could not copy PREDICTED.json from ${sourceDir}: ${(err as Error).message}`);
  process.exit(1);
}
