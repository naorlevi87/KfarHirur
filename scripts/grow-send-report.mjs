// Private export job only. Stdin is a minimal, reviewed projection, not an
// upload, provider callback or generic CSV. Descriptor 3 is a protected key.
import { readFileSync } from 'node:fs';
import { createPrivateKey } from 'node:crypto';
import { createInterface } from 'node:readline';
import { sendPageReport } from '../server/grow/reportSender.js';

async function* rows() {
  const source = createInterface({input:process.stdin,crlfDelay:Infinity});
  try {
    for await (const line of source) {
      if (!line.trim()) continue;
      if (line.length>1024) throw new Error('oversize');
      const row=JSON.parse(line);
      if (JSON.stringify(row)!==line) throw new Error('require compact JSON with unique fields');
      yield row;
    }
  } finally { source.close(); }
}

let outcome='disabled';
try {
  const key = createPrivateKey(readFileSync(3));
  outcome = await sendPageReport({
    checkout:process.env.KH_REPORT_CHECKOUT,
    account:process.env.KH_REPORT_ACCOUNT,
    page:process.env.KH_REPORT_PAGE,
  },rows(),key);
} catch { /* Only a fixed status may reach job logs. */ }
process.stdout.write(outcome+'\n');
if (outcome!=='complete') process.exitCode=1;
