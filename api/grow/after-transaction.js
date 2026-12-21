import process from 'node:process';
import { afterTransaction } from '../../server/grow/afterTransaction.js';

export const config = { api: { bodyParser: false }, maxDuration: 10 };
export default afterTransaction(process.env);
