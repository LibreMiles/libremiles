import type { ProviderId, RewardAccount } from '../types/wallet';

export interface PartnerValuation {
  /** Conservative estimated redemption value in Indian Rupees (₹) per 1 point/mile */
  inrPerUnit: number;
  /** Short explanation of the reference redemption rate */
  basis: string;
}

/**
 * Reference INR redemption values per unit by partner.
 * Sources: Indian travel/points guides (fixed portal rates where available, mid-range award baselines otherwise).
 * Custom programs have no default valuation because their unit economics are unknown.
 */
export const PARTNER_INR_VALUATIONS: Record<
  Exclude<ProviderId, 'custom'>,
  PartnerValuation
> = {
  'air-india': {
    inrPerUnit: 1.0,
    basis: 'Maharaja Club reference rate (₹1.00/pt)',
  },
  indigo: {
    inrPerUnit: 0.7,
    basis: 'BluChip base fare average (₹0.50–₹0.85/chip)',
  },
  marriott: {
    inrPerUnit: 0.7,
    basis: 'Bonvoy hotel stay baseline (₹0.50–₹0.90/pt)',
  },
  'singapore-airlines': {
    inrPerUnit: 1.5,
    basis: 'KrisFlyer award baseline (₹1.20–₹2.00/mile)',
  },
  emirates: {
    inrPerUnit: 1.1,
    basis: 'Skywards baseline after typical surcharges',
  },
  'british-airways': {
    inrPerUnit: 1.0,
    basis: 'British Airways Club Avios baseline',
  },
  'cathay-pacific': {
    inrPerUnit: 1.0,
    basis: 'Asia Miles award baseline',
  },
  united: {
    inrPerUnit: 1.1,
    basis: 'MileagePlus award baseline',
  },
  'flying-blue': {
    inrPerUnit: 1.0,
    basis: 'Flying Blue award baseline',
  },
  aeroplan: {
    inrPerUnit: 1.3,
    basis: 'Aeroplan award baseline',
  },
  etihad: {
    inrPerUnit: 0.9,
    basis: 'Etihad Guest award baseline',
  },
  'turkish-airlines': {
    inrPerUnit: 0.88,
    basis: 'Miles&Smiles award baseline',
  },
  'vietnam-airlines': {
    inrPerUnit: 1.15,
    basis: 'Lotusmiles award baseline',
  },
  'qatar-airways': {
    inrPerUnit: 1.3,
    basis: 'Avios award baseline (₹1.00–₹1.80/Avios)',
  },
  'virgin-atlantic': {
    inrPerUnit: 1.2,
    basis: 'Virgin Points award baseline (₹0.90–₹1.60/pt)',
  },
  accor: {
    inrPerUnit: 2.0,
    basis: 'ALL hotel bill reference rate (₹2.00/pt)',
  },
  ihg: {
    inrPerUnit: 0.53,
    basis: 'IHG One Rewards hotel baseline',
  },
  hilton: {
    inrPerUnit: 0.4,
    basis: 'Hilton Honors hotel baseline',
  },
  itc: {
    inrPerUnit: 0.9,
    basis: 'Club ITC hotel baseline',
  },
  wyndham: {
    inrPerUnit: 0.6,
    basis: 'Wyndham Rewards hotel baseline',
  },
  radisson: {
    inrPerUnit: 0.25,
    basis: 'Radisson Rewards hotel baseline',
  },
};

export function getPartnerInrRate(providerId: ProviderId): number | null {
  if (providerId === 'custom') return null;
  return PARTNER_INR_VALUATIONS[providerId]?.inrPerUnit ?? null;
}

export function formatInrValue(amount: number): string {
  return `₹${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(Math.round(amount))}`;
}

export function formatSignedInrDelta(delta: number): string {
  const rounded = Math.round(delta);
  if (rounded === 0) return '₹0';
  const prefix = rounded > 0 ? '+' : '-';
  return `${prefix}₹${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(Math.abs(rounded))}`;
}

export interface PortfolioInrPoint {
  valueInr: number;
  date: string | null;
}

export interface PortfolioInrSummary {
  totalInr: number;
  valuedAccountCount: number;
  unvaluedAccountCount: number;
  historyPoints: PortfolioInrPoint[];
  lowInr: number;
  highInr: number;
  deltaInr: number;
  deltaPercent: number | null;
  firstDate: string | null;
  lastDate: string | null;
}

export function summarizePortfolioInr(
  accounts: RewardAccount[],
): PortfolioInrSummary {
  const valued = accounts
    .map((acc) => {
      const rate = getPartnerInrRate(acc.providerId);
      return rate === null ? null : { account: acc, rate };
    })
    .filter(
      (item): item is { account: RewardAccount; rate: number } => item !== null,
    );

  const totalInr = valued.reduce(
    (sum, { account, rate }) => sum + Math.round(account.balance * rate),
    0,
  );
  const unvaluedAccountCount = accounts.length - valued.length;

  if (valued.length === 0) {
    return {
      totalInr: 0,
      valuedAccountCount: 0,
      unvaluedAccountCount,
      historyPoints: [],
      lowInr: 0,
      highInr: 0,
      deltaInr: 0,
      deltaPercent: null,
      firstDate: null,
      lastDate: null,
    };
  }

  // Build combined INR history timeline from dated historyEntries whenever available.
  const dateSet = new Set<string>();
  let allHaveDates = true;
  for (const { account } of valued) {
    if (account.historyEntries && account.historyEntries.length > 0) {
      for (const entry of account.historyEntries) {
        dateSet.add(entry.date);
      }
    } else {
      allHaveDates = false;
    }
  }

  let historyPoints: PortfolioInrPoint[];
  if (allHaveDates && dateSet.size > 0) {
    const sortedDates = [...dateSet].sort((a, b) => a.localeCompare(b));
    historyPoints = sortedDates.map((date) => {
      let sum = 0;
      for (const { account, rate } of valued) {
        const entries = account.historyEntries!;
        let chosen = entries[0]!.balance;
        for (const entry of entries) {
          if (entry.date <= date) {
            chosen = entry.balance;
          } else {
            break;
          }
        }
        sum += Math.round(chosen * rate);
      }
      return { valueInr: sum, date };
    });
  } else {
    // Fallback when some accounts lack dated historyEntries: align by index or use current total.
    const maxLen = Math.max(
      1,
      ...valued.map(({ account }) =>
        account.history && account.history.length > 0
          ? account.history.length
          : 1,
      ),
    );
    historyPoints = Array.from({ length: maxLen }, (_, idx) => {
      let sum = 0;
      for (const { account, rate } of valued) {
        const arr =
          account.history && account.history.length > 0
            ? account.history
            : [account.balance];
        const offset = maxLen - arr.length;
        const val = idx < offset ? arr[0]! : arr[idx - offset]!;
        sum += Math.round(val * rate);
      }
      return { valueInr: sum, date: null };
    });
  }

  const values = historyPoints.map((pt) => pt.valueInr);
  const lowInr = Math.min(...values);
  const highInr = Math.max(...values);
  const firstInr = values[0]!;
  const lastInr = values[values.length - 1]!;
  const deltaInr = lastInr - firstInr;
  const deltaPercent =
    historyPoints.length >= 2 && firstInr > 0
      ? (deltaInr / firstInr) * 100
      : null;

  return {
    totalInr,
    valuedAccountCount: valued.length,
    unvaluedAccountCount,
    historyPoints,
    lowInr,
    highInr,
    deltaInr,
    deltaPercent,
    firstDate: historyPoints[0]?.date ?? null,
    lastDate: historyPoints[historyPoints.length - 1]?.date ?? null,
  };
}
