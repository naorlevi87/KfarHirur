import process from 'node:process';
import { pageReportHandler } from '../../server/grow/signedPage.js';

export const config = { api: { bodyParser: false }, maxDuration: 10 };
export default pageReportHandler(process.env);
