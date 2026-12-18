(async function () {
  'use strict';

  const ext = typeof browser !== 'undefined' ? browser : chrome;
  const STORAGE_KEY = 'libremiles_prototype_last_sync';

  const modePill = document.getElementById('mode-pill');
  const balanceValue = document.getElementById('balance-value');
  const balanceMeta = document.getElementById('balance-meta');

  if (!ext || !ext.storage || !ext.storage.local) {
    return;
  }

  try {
    const result = await ext.storage.local.get(STORAGE_KEY);
    const status = result && result[STORAGE_KEY];
    if (!status || typeof status.balance !== 'number') {
      return;
    }

    balanceValue.textContent = `${status.balance.toLocaleString('en-US')} pts`;

    if (status.experimental) {
      modePill.textContent = 'Experimental · Air India';
      modePill.classList.add('pill-experimental');
    } else {
      modePill.textContent = 'Verified Local Fixture';
    }

    const timeText = status.deliveredAt
      ? new Date(status.deliveredAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : '';

    if (status.ok) {
      balanceMeta.textContent = `Delivered automatically to Prototype Wallet (${status.sourceHost}${timeText ? ` · ${timeText}` : ''}).`;
    } else {
      balanceMeta.textContent = `Captured (${status.sourceHost}), native delivery pending: ${status.error || 'Open Prototype Wallet app'}.`;
    }
  } catch {
    balanceMeta.textContent = 'Unable to read local extension status.';
  }
})();
