import { readFileSync } from 'node:fs';

function preflightResult() {
  try {
    const rows = JSON.parse(readFileSync(0, 'utf8')).rows;
    return Array.isArray(rows) && rows.length === 1 ? rows[0]?.partner_sync_preflight : undefined;
  } catch {
    return undefined;
  }
}

switch (preflightResult()) {
  case 'ready':
    console.log('Partner sync preflight passed.');
    break;
  case 'missing_cron':
    console.error('Enable Supabase Cron on the release target before applying partner-sync migrations.');
    process.exitCode = 1;
    break;
  case 'legacy_preview':
    console.error('Legacy partner-sync preview detected: apply a reviewed forward migration; do not reset this database.');
    process.exitCode = 1;
    break;
  default:
    console.error('Could not verify the partner sync migration preflight; deployment stopped.');
    process.exitCode = 1;
}
