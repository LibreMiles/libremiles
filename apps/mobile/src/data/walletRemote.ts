import { getSupabaseClient } from '../auth/supabase';
import type { RewardAccount } from '../types/wallet';
import type { CloudWalletTransport } from './cloudWallet';
import {
  mapInitialAccountArgs,
  mapPartnerObservationArgs,
  type ObservationReason,
  reconcileLocalPartnerAccount,
  uuidFromSha256Hex,
} from './partnerBalanceObservation';

interface RpcError {
  code?: string;
  message?: string;
}

interface RpcResult {
  data: unknown;
  error: RpcError | null;
}

export interface WalletRpc {
  writeAccount(args: Record<string, unknown>): Promise<RpcResult>;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object'
    ? (value as Record<string, unknown>)
    : null;
}

function observationFromPayload(data: unknown): {
  applied: boolean;
  reason: ObservationReason;
  balance: number;
  lastPartnerSyncAt: string | null;
} | null {
  const root = asRecord(data);
  const observation = asRecord(root?.balance_observation);
  const account = asRecord(root?.account);
  if (!observation || !account || typeof account.balance !== 'number')
    return null;
  const reason = observation.reason;
  if (
    reason !== 'newer' &&
    reason !== 'older_or_equal' &&
    reason !== 'tombstone' &&
    reason !== 'manual_ambiguous'
  ) {
    return null;
  }
  return {
    applied: observation.applied === true,
    reason,
    balance: account.balance,
    lastPartnerSyncAt:
      typeof account.last_partner_sync_at === 'string'
        ? account.last_partner_sync_at
        : null,
  };
}

function isMissingAccount(error: RpcError | null): boolean {
  const message = error?.message ?? '';
  return (
    error?.code === 'P0002' || message.includes('wallet account not found')
  );
}

function shouldRetryObservation(error: RpcError | null): boolean {
  const message = error?.message ?? '';
  return (
    message.includes('wallet revision conflict') ||
    message.includes('wallet account id is not available')
  );
}

export async function publishSyncedPartnerBalance(
  input: {
    ownerId: string;
    before: RewardAccount | undefined;
    after: RewardAccount;
    digestHex: (value: string) => Promise<string>;
  },
  rpc: WalletRpc | null,
): Promise<{ account: RewardAccount; error: string | null }> {
  if (!rpc || input.after.source !== 'synced' || !input.after.lastSyncedAt) {
    return { account: input.after, error: null };
  }
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      input.ownerId,
    )
  ) {
    return { account: input.after, error: null };
  }

  const remoteId = uuidFromSha256Hex(
    await input.digestHex(`${input.ownerId}\u0000${input.after.id}`),
  );
  const observedAt = input.after.lastSyncedAt;
  const observationArgs = {
    p_owner_id: input.ownerId,
    ...mapPartnerObservationArgs(remoteId, input.after.balance, observedAt),
  };

  let result = await rpc.writeAccount(observationArgs);
  if (result.error && isMissingAccount(result.error)) {
    const created = await rpc.writeAccount({
      p_owner_id: input.ownerId,
      ...mapInitialAccountArgs(input.after, remoteId),
    });
    if (created.error && shouldRetryObservation(created.error)) {
      result = await rpc.writeAccount(observationArgs);
    } else if (created.error) {
      return {
        account: input.after,
        error: created.error.message ?? 'Wallet account create failed.',
      };
    } else {
      return { account: input.after, error: null };
    }
  } else if (result.error) {
    return {
      account: input.after,
      error: result.error.message ?? 'Wallet balance observation failed.',
    };
  }

  const remote = observationFromPayload(result.data);
  if (!remote) {
    return {
      account: input.after,
      error: 'Wallet balance observation reply was incomplete.',
    };
  }
  return {
    account: reconcileLocalPartnerAccount(input.before, input.after, remote),
    error: null,
  };
}

export function supabaseWalletRpc(): WalletRpc | null {
  const lookup = getSupabaseClient();
  if (!lookup.client) return null;
  const client = lookup.client;
  return {
    async writeAccount(args) {
      const result = await client.rpc('wallet_write_account', args);
      return { data: result.data, error: result.error };
    },
  };
}

export function supabaseCloudWalletTransport(): CloudWalletTransport | null {
  const lookup = getSupabaseClient();
  if (!lookup.client) return null;
  const client = lookup.client;
  return {
    async restore(ownerId) {
      const result = await client.rpc('wallet_restore', {
        p_owner_id: ownerId,
      });
      return { data: result.data, error: result.error };
    },
    async writeAccount(args) {
      const result = await client.rpc('wallet_write_account', args);
      return { data: result.data, error: result.error };
    },
    async writeProfile(args) {
      const result = await client.rpc('wallet_write_profile', args);
      return { data: result.data, error: result.error };
    },
    async deleteAccount(args) {
      const result = await client.rpc('wallet_delete_account', args);
      return { data: result.data, error: result.error };
    },
  };
}
