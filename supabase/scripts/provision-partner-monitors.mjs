import { provisionPartnerMonitors } from './provision-partner-monitors-lib.mjs';

await provisionPartnerMonitors({
  env: process.env,
  apply: process.argv.includes('--apply'),
});
