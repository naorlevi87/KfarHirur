// Run in a protected job with a trusted page-specific report on stdin.
// Never pass a Grow request body, unfiltered export or command-line data.
import { createInterface } from 'node:readline';
import { reconcileReport } from '../server/grow/report.js';

async function* records() {
  const source = createInterface({ input: process.stdin, crlfDelay: Infinity });
  try {
    for await (const line of source) {
      if (!line.trim()) continue;
      if (line.length > 1024) throw new Error('oversize');
      yield JSON.parse(line);
    }
  } finally { source.close(); }
}
const result = await reconcileReport(process.env, records());
process.stdout.write(result+'\n');
if (result !== 'complete') process.exitCode = 1;
