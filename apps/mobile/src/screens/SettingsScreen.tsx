import React, { useEffect, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { feedFlags } from '../data/curatedFeed';
import { liveConnection } from '../data/feedConnection';
import { FeedEditorScreen } from './FeedEditorScreen';
import { ContinuousHeader } from '../components/ContinuousHeader';
import {
  BellIcon,
  ChevronRightIcon,
  MailIcon,
  MoonIcon,
  ShieldCheckIcon,
  SunIcon,
} from '../components/Icons';
import { WalletPrivacyModal } from '../components/WalletPrivacyModal';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';
import { ThemePreference } from '../types/wallet';

interface SettingsScreenProps {
  onClose: () => void;
}

export function SettingsScreen({ onClose }: SettingsScreenProps) {
  const insets = useSafeAreaInsets();
  const {
    palette,
    resolvedTheme,
    themePreference,
    setThemePreference,
    isGuestMode,
    authUser,
    exitGuestToSignIn,
    settings,
    updateSettings,
  } = useWallet();

  const [privacyOpen, setPrivacyOpen] = useState(false);

  const owner = !isGuestMode && feedFlags().editor ? authUser?.id : undefined;
  const [editorOwner,setEditorOwner] = useState<string|null>(null);
  const [openOwner,setOpenOwner] = useState<string|null>(null);
  useEffect(()=>{
    let active=true;
    setEditorOwner(null);
    setOpenOwner(null);
    if(owner) Promise.resolve().then(()=>liveConnection(owner).isEditor()).then(ok=>{
      if(active && ok)setEditorOwner(owner);
    }).catch(()=>{ /* Fail closed: Settings and Wallet continue to work. */ });
    return ()=>{active=false;};
  },[owner]);
  if(owner && openOwner===owner && editorOwner===owner)
    return <FeedEditorScreen key={owner} owner={owner} onClose={()=>setOpenOwner(null)}/>;
  return (
    <ScrollView
      style={[styles.container, { backgroundColor: palette.bg }]}
      contentContainerStyle={{ paddingBottom: Math.max(32, insets.bottom + 24) }}
      showsVerticalScrollIndicator={false}
    >
      <ContinuousHeader
        topInset={insets.top}
        title="Settings"
        subtitle={isGuestMode ? 'Appearance for guest preview' : undefined}
        backLabel="Back"
        onBack={onClose}
        rightActionLabel={isGuestMode ? 'Sign in' : undefined}
        onRightActionPress={isGuestMode ? exitGuestToSignIn : undefined}
        compactBottom
      />

      <View style={styles.body}>
        {/* Appearance */}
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
              <Text style={[styles.itemTitle, { color: palette.ink }]}>Theme</Text>
              <Text style={[styles.itemSub, { color: palette.dim }]}>
                Currently using {resolvedTheme} theme
              </Text>
            </View>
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

        {!isGuestMode && (
          <>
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

            {owner && editorOwner===owner && <View style={[styles.panel,{backgroundColor:palette.surface,borderColor:palette.border}]}>
              <Text style={[styles.panelTitle,{color:palette.ink}]}>Editorial</Text>
              <Pressable accessibilityRole="button" onPress={()=>setOpenOwner(owner)} style={styles.itemRow}>
                <View style={styles.itemCenter}><Text style={[styles.itemTitle,{color:palette.ink}]}>Feed editor</Text>
                  <Text style={[styles.itemSub,{color:palette.dim}]}>Create, review and publish source-linked stories</Text></View>
                <ChevronRightIcon color={palette.dim} size={16}/>
              </Pressable>
            </View>}
            {/* Privacy */}
            <View
              style={[
                styles.panel,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
            >
              <Text style={[styles.panelTitle, { color: palette.ink }]}>Privacy</Text>

              <Pressable
                onPress={() => setPrivacyOpen(true)}
                accessibilityRole="button"
                accessibilityLabel="Wallet privacy"
                style={styles.itemRow}
              >
                <View style={[styles.symbolTile, { backgroundColor: palette.tint }]}>
                  <ShieldCheckIcon color={palette.accent} size={18} />
                </View>
                <View style={styles.itemCenter}>
                  <Text style={[styles.itemTitle, { color: palette.ink }]}>
                    Wallet privacy
                  </Text>
                  <Text style={[styles.itemSub, { color: palette.dim }]}>
                    What LibreMiles stores and what stays on the provider site
                  </Text>
                </View>
                <ChevronRightIcon color={palette.dim} size={16} />
              </Pressable>
            </View>

          </>
        )}
      </View>
      <WalletPrivacyModal visible={privacyOpen} onClose={() => setPrivacyOpen(false)} />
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
});
