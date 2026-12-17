import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ContinuousHeader } from '../components/ContinuousHeader';
import {
  BellIcon,
  ChevronRightIcon,
  CompassIcon,
  EyeOffIcon,
  MailIcon,
  MoonIcon,
  RefreshIcon,
  ShieldCheckIcon,
  SunIcon,
  TrashIcon,
} from '../components/Icons';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';
import { ThemePreference } from '../types/wallet';

export function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const {
    palette,
    resolvedTheme,
    themePreference,
    setThemePreference,
    toggleLightDark,
    walletMode,
    switchWalletMode,
    personalAccounts,
    clearPersonalWallet,
    reopenWelcome,
    settings,
    updateSettings,
    setModal,
  } = useWallet();

  const [confirmClear, setConfirmClear] = useState(false);

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: palette.bg }]}
      contentContainerStyle={styles.scrollContent}
      showsVerticalScrollIndicator={false}
    >
      <ContinuousHeader
        topInset={insets.top}
        title="Settings"
        showAdd
        onAddPress={() => setModal({ type: 'add' })}
        compactBottom
      />

      <View style={styles.body}>
        {/* Appearance & Theme Toggle */}
        <View
          style={[
            styles.panel,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <Text style={[styles.panelTitle, { color: palette.ink }]}>Appearance</Text>

          <View style={styles.itemRow}>
            <View style={[styles.symbolTile, { backgroundColor: palette.tint }]}>
              {resolvedTheme === 'dark' ? (
                <MoonIcon color={palette.accent} size={19} />
              ) : (
                <SunIcon color={palette.accent} size={19} />
              )}
            </View>
            <View style={styles.itemCenter}>
              <Text style={[styles.itemTitle, { color: palette.ink }]}>Dark appearance</Text>
              <Text style={[styles.itemSub, { color: palette.dim }]}>
                Currently using {resolvedTheme} theme
              </Text>
            </View>
            <ToggleSwitch
              value={resolvedTheme === 'dark'}
              onToggle={toggleLightDark}
              label="Dark appearance"
            />
          </View>

          <View style={[styles.themePillsRow, { borderTopColor: palette.rule }]}>
            {(['light', 'dark', 'system'] as ThemePreference[]).map((pref) => {
              const active = themePreference === pref;
              return (
                <Pressable
                  key={pref}
                  onPress={() => setThemePreference(pref)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                  style={[
                    styles.themePill,
                    {
                      backgroundColor: active ? palette.tint : palette.surfaceSoft,
                      borderColor: active ? palette.accent : palette.rule,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.themePillText,
                      { color: active ? palette.accent : palette.dim },
                    ]}
                  >
                    {pref.charAt(0).toUpperCase() + pref.slice(1)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Wallet Mode Separation (Personal vs Demo) */}
        <View
          style={[
            styles.panel,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <Text style={[styles.panelTitle, { color: palette.ink }]}>Wallet mode</Text>
          <Text style={[styles.modeExplain, { color: palette.dim }]}>
            Your personal manual wallet is stored separately from the 6-account demo portfolio.
          </Text>

          <View style={styles.modeSwitchRow}>
            <Pressable
              onPress={() => switchWalletMode('personal')}
              accessibilityRole="button"
              accessibilityState={{ selected: walletMode === 'personal' }}
              style={[
                styles.modeCard,
                {
                  backgroundColor:
                    walletMode === 'personal' ? palette.tint : palette.surfaceSoft,
                  borderColor: walletMode === 'personal' ? palette.accent : palette.rule,
                },
              ]}
            >
              <Text
                style={[
                  styles.modeCardTitle,
                  { color: walletMode === 'personal' ? palette.accent : palette.ink },
                ]}
              >
                Personal wallet
              </Text>
              <Text style={[styles.modeCardSub, { color: palette.dim }]}>
                {personalAccounts.length} saved{' '}
                {personalAccounts.length === 1 ? 'account' : 'accounts'}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => switchWalletMode('demo')}
              accessibilityRole="button"
              accessibilityState={{ selected: walletMode === 'demo' }}
              style={[
                styles.modeCard,
                {
                  backgroundColor: walletMode === 'demo' ? palette.tint : palette.surfaceSoft,
                  borderColor: walletMode === 'demo' ? palette.accent : palette.rule,
                },
              ]}
            >
              <Text
                style={[
                  styles.modeCardTitle,
                  { color: walletMode === 'demo' ? palette.accent : palette.ink },
                ]}
              >
                Demo portfolio
              </Text>
              <Text style={[styles.modeCardSub, { color: palette.dim }]}>6 sample accounts</Text>
            </Pressable>
          </View>

          <Pressable
            onPress={reopenWelcome}
            accessibilityRole="button"
            style={[styles.itemRow, { borderTopWidth: 1, borderTopColor: palette.rule }]}
          >
            <View style={[styles.symbolTile, { backgroundColor: palette.tint }]}>
              <CompassIcon color={palette.accent} size={18} />
            </View>
            <View style={styles.itemCenter}>
              <Text style={[styles.itemTitle, { color: palette.ink }]}>
                Guest welcome screen
              </Text>
              <Text style={[styles.itemSub, { color: palette.dim }]}>
                Revisit onboarding choices anytime
              </Text>
            </View>
            <ChevronRightIcon color={palette.dim} size={16} />
          </Pressable>

          {personalAccounts.length > 0 && (
            <Pressable
              onPress={() => {
                if (!confirmClear) {
                  setConfirmClear(true);
                  return;
                }
                clearPersonalWallet();
                setConfirmClear(false);
              }}
              accessibilityRole="button"
              style={[styles.itemRow, { borderTopWidth: 1, borderTopColor: palette.rule }]}
            >
              <View style={[styles.symbolTile, { backgroundColor: palette.warningTint }]}>
                <TrashIcon color={palette.warning} size={18} />
              </View>
              <View style={styles.itemCenter}>
                <Text style={[styles.itemTitle, { color: palette.warning }]}>
                  {confirmClear ? 'Tap again to clear personal wallet' : 'Clear personal wallet'}
                </Text>
                <Text style={[styles.itemSub, { color: palette.dim }]}>
                  Removes your saved manual balances only
                </Text>
              </View>
            </Pressable>
          )}
        </View>

        {/* Notifications */}
        <View
          style={[
            styles.panel,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <Text style={[styles.panelTitle, { color: palette.ink }]}>Notifications</Text>

          <View style={styles.itemRow}>
            <View style={[styles.symbolTile, { backgroundColor: palette.tint }]}>
              <BellIcon color={palette.accent} size={18} />
            </View>
            <View style={styles.itemCenter}>
              <Text style={[styles.itemTitle, { color: palette.ink }]}>Expiry reminders</Text>
              <Text style={[styles.itemSub, { color: palette.dim }]}>
                30, 14 and 3 days before expiry
              </Text>
            </View>
            <ToggleSwitch
              value={settings.expiryReminders}
              onToggle={() => updateSettings({ expiryReminders: !settings.expiryReminders })}
              label="Expiry reminders"
            />
          </View>

          <View style={[styles.itemRow, { borderTopWidth: 1, borderTopColor: palette.rule }]}>
            <View style={[styles.symbolTile, { backgroundColor: palette.tint }]}>
              <RefreshIcon color={palette.accent} size={18} />
            </View>
            <View style={styles.itemCenter}>
              <Text style={[styles.itemTitle, { color: palette.ink }]}>Sync issues</Text>
              <Text style={[styles.itemSub, { color: palette.dim }]}>
                When a balance needs attention
              </Text>
            </View>
            <ToggleSwitch
              value={settings.syncIssues}
              onToggle={() => updateSettings({ syncIssues: !settings.syncIssues })}
              label="Sync issues"
            />
          </View>

          <View style={[styles.itemRow, { borderTopWidth: 1, borderTopColor: palette.rule }]}>
            <View style={[styles.symbolTile, { backgroundColor: palette.tint }]}>
              <MailIcon color={palette.accent} size={18} />
            </View>
            <View style={styles.itemCenter}>
              <Text style={[styles.itemTitle, { color: palette.ink }]}>Monthly summary</Text>
              <Text style={[styles.itemSub, { color: palette.dim }]}>
                Email me my rewards activity
              </Text>
            </View>
            <ToggleSwitch
              value={settings.monthlySummary}
              onToggle={() => updateSettings({ monthlySummary: !settings.monthlySummary })}
              label="Monthly summary"
            />
          </View>
        </View>

        {/* Privacy */}
        <View
          style={[
            styles.panel,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <Text style={[styles.panelTitle, { color: palette.ink }]}>Privacy</Text>

          <View style={styles.itemRow}>
            <View style={[styles.symbolTile, { backgroundColor: palette.tint }]}>
              <EyeOffIcon color={palette.accent} size={18} />
            </View>
            <View style={styles.itemCenter}>
              <Text style={[styles.itemTitle, { color: palette.ink }]}>Hide balances</Text>
              <Text style={[styles.itemSub, { color: palette.dim }]}>
                Mask values across wallet and accounts
              </Text>
            </View>
            <ToggleSwitch
              value={settings.hideBalances}
              onToggle={() => updateSettings({ hideBalances: !settings.hideBalances })}
              label="Hide balances"
            />
          </View>

          <View style={[styles.itemRow, { borderTopWidth: 1, borderTopColor: palette.rule }]}>
            <View style={[styles.symbolTile, { backgroundColor: palette.tint }]}>
              <ShieldCheckIcon color={palette.accent} size={18} />
            </View>
            <View style={styles.itemCenter}>
              <Text style={[styles.itemTitle, { color: palette.ink }]}>Local device storage</Text>
              <Text style={[styles.itemSub, { color: palette.dim }]}>
                No external auth or cloud sync in this milestone
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.securityNote}>
          <ShieldCheckIcon color={palette.accent} size={18} />
          <Text style={[styles.securityText, { color: palette.dim }]}>
            Enter your password and verification code only on the provider’s website.
          </Text>
        </View>
      </View>
    </ScrollView>
  );
}

function ToggleSwitch({
  value,
  onToggle,
  label,
}: {
  value: boolean;
  onToggle: () => void;
  label: string;
}) {
  const { palette } = useWallet();

  return (
    <Pressable
      onPress={onToggle}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value }}
      style={[
        styles.toggleTrack,
        {
          backgroundColor: value ? palette.switchOn : palette.switchOff,
          alignItems: value ? 'flex-end' : 'flex-start',
        },
      ]}
    >
      <View style={styles.toggleThumb} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 32,
  },
  body: {
    paddingHorizontal: 18,
    marginTop: -20,
    gap: 14,
  },
  panel: {
    borderRadius: 21,
    borderWidth: 1,
    padding: 16,
    shadowColor: '#0A1C2E',
    shadowOpacity: 0.05,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 4 },
    elevation: 1,
  },
  panelTitle: {
    fontSize: 17,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.5,
    marginBottom: 8,
  },
  itemRow: {
    minHeight: 60,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  symbolTile: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemCenter: {
    flex: 1,
    minWidth: 0,
  },
  itemTitle: {
    fontSize: 14.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  itemSub: {
    fontSize: 12.5,
    marginTop: 2,
  },
  toggleTrack: {
    width: 44,
    height: 26,
    borderRadius: 15,
    padding: 3,
    justifyContent: 'center',
  },
  toggleThumb: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
  },
  themePillsRow: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  themePill: {
    flex: 1,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  themePillText: {
    fontSize: 13,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  modeExplain: {
    fontSize: 12.5,
    lineHeight: 18,
    marginBottom: 10,
  },
  modeSwitchRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 12,
  },
  modeCard: {
    flex: 1,
    borderRadius: 15,
    borderWidth: 1,
    padding: 12,
    gap: 3,
  },
  modeCardTitle: {
    fontSize: 13.5,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
  },
  modeCardSub: {
    fontSize: 12,
  },
  securityNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  securityText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
  },
});
