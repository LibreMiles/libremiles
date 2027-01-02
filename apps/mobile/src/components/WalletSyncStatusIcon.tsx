import type { ThemePalette } from '../theme/tokens';
import type { WalletSyncStatusDisplay } from '../utils/format';
import { CheckCircleIcon, ClockIcon, FlaskIcon, WarningIcon } from './Icons';

type StatusKind = WalletSyncStatusDisplay['kind'];

export function walletSyncStatusTextColor(
  kind: StatusKind,
  palette: ThemePalette,
): string {
  if (kind === 'old') return palette.syncOld;
  if (kind === 'aging' || kind === 'attention') return palette.warning;
  return palette.dim;
}

export function WalletSyncStatusIcon({
  kind,
  palette,
}: {
  kind: StatusKind;
  palette: ThemePalette;
}) {
  if (kind === 'fresh')
    return <CheckCircleIcon color={palette.accent} size={13} />;
  if (kind === 'demo') return <FlaskIcon color={palette.dim} size={13} />;
  if (kind === 'old') return <WarningIcon color={palette.syncOld} size={13} />;
  if (kind === 'aging' || kind === 'attention') {
    return (
      <ClockIcon color={walletSyncStatusTextColor(kind, palette)} size={13} />
    );
  }
  return null;
}
