import type { PointsExpiryMonthYear } from '../types/wallet';

export interface PartnerSyncResultField {
  label: string;
  value: string;
}

export interface PartnerSyncResult {
  ok: boolean;
  programName: string;
  title: string;
  message: string;
  fields: PartnerSyncResultField[];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatPartnerBalance(balance: number, unit: string): string {
  return `${balance.toLocaleString('en-IN')} ${unit}`;
}

export function formatPartnerExpiry(expiry: PointsExpiryMonthYear | undefined): string | null {
  if (!expiry) return null;
  const month = MONTHS[expiry.month - 1];
  if (!month) return null;
  return `${expiry.amount.toLocaleString('en-IN')} in ${month} ${expiry.year}`;
}

export function partnerSyncSuccessResult(
  programName: string,
  fields: PartnerSyncResultField[]
): PartnerSyncResult {
  return {
    ok: true,
    programName,
    title: 'Account updated',
    message: `${programName} is saved in your wallet.`,
    fields,
  };
}

export function partnerSyncFailureResult(programName: string, message: string): PartnerSyncResult {
  return {
    ok: false,
    programName,
    title: 'Couldn’t update account',
    message,
    fields: [],
  };
}

export function partnerSummaryFields(options: {
  balance: number;
  unit: string;
  tier?: string;
  pointsExpiry?: PointsExpiryMonthYear;
}): PartnerSyncResultField[] {
  const fields: PartnerSyncResultField[] = [
    { label: 'Balance', value: formatPartnerBalance(options.balance, options.unit) },
  ];
  if (options.tier) fields.push({ label: 'Tier', value: options.tier });
  const expiry = formatPartnerExpiry(options.pointsExpiry);
  if (expiry) fields.push({ label: 'Expiry', value: expiry });
  return fields;
}
