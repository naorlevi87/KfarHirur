import process from 'node:process';
import { probe } from '../../server/grow/runtime.js';
import { configuredInbox, createReceiver } from '../../server/grow/inbox.js';

export const config = { api: { bodyParser: false }, maxDuration: 10 };
export default createReceiver(probe.fundraising, configuredInbox(process.env));
