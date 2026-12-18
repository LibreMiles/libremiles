import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ContinuousHeader } from '../components/ContinuousHeader';
import { ChevronRightIcon, PlusIcon, SearchIcon } from '../components/Icons';
import { ProviderMark } from '../components/ProviderMark';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';
import { AccountCategory } from '../types/wallet';
import { formatBalance } from '../utils/format';

type TabFilter = 'all' | AccountCategory;

export function AccountsScreen() {
  const insets = useSafeAreaInsets();
  const { palette, accounts, isGuestMode, exitGuestToSignIn, settings, setModal } = useWallet();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<TabFilter>('all');

  const counts = useMemo(() => {
    return {
      all: accounts.length,
      airline: accounts.filter((a) => a.category === 'airline').length,
      hotel: accounts.filter((a) => a.category === 'hotel').length,
      card: accounts.filter((a) => a.category === 'card').length,
    };
  }, [accounts]);

  const visibleAccounts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return accounts.filter((acc) => {
      if (category !== 'all' && acc.category !== category) return false;
      if (q && !acc.programName.toLowerCase().includes(q) && !acc.unit.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [accounts, category, query]);

  const tabs: { key: TabFilter; label: string }[] = [
    { key: 'all', label: `All ${counts.all}` },
    { key: 'airline', label: `Airlines ${counts.airline}` },
    { key: 'hotel', label: `Hotels ${counts.hotel}` },
    { key: 'card', label: `Cards ${counts.card}` },
  ];

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: palette.bg }]}
      contentContainerStyle={styles.scrollContent}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <ContinuousHeader
        topInset={insets.top}
        title="Rewards wallet"
        subtitle={isGuestMode ? 'Read-only sample accounts in guest preview' : undefined}
        showAdd={!isGuestMode}
        onAddPress={() => setModal({ type: 'add' })}
        rightActionLabel={isGuestMode ? 'Sign in' : undefined}
        onRightActionPress={isGuestMode ? exitGuestToSignIn : undefined}
        compactBottom
      />

      <View style={styles.body}>
        {/* Search Bar */}
        <View
          style={[
            styles.searchBar,
            {
              backgroundColor: palette.surface,
              borderColor: palette.border,
            },
          ]}
        >
          <SearchIcon color={palette.dim} size={18} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search accounts"
            placeholderTextColor={palette.dim}
            style={[styles.searchInput, { color: palette.ink }]}
            accessibilityLabel="Search accounts"
          />
        </View>

        {/* Category Tabs */}
        <View style={styles.tabsRow}>
          {tabs.map((tab) => {
            const active = category === tab.key;
            return (
              <Pressable
                key={tab.key}
                onPress={() => setCategory(tab.key)}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                style={[
                  styles.tabPill,
                  active && { backgroundColor: palette.tint },
                ]}
              >
                <Text
                  style={[
                    styles.tabText,
                    {
                      color: active ? palette.accent : palette.dim,
                      fontFamily: active ? FONT_FAMILY.bold : FONT_FAMILY.medium,
                      fontWeight: active ? '700' : '500',
                    },
                  ]}
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Accounts Panel */}
        <View
          style={[
            styles.panel,
            {
              backgroundColor: palette.surface,
              borderColor: palette.border,
            },
          ]}
        >
          <Text style={[styles.panelTitle, { color: palette.ink }]}>Loyalty accounts</Text>

          {visibleAccounts.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={[styles.emptyTitle, { color: palette.ink }]}>
                {accounts.length === 0 ? 'No personal accounts yet' : 'No matching accounts'}
              </Text>
              <Text style={[styles.emptySub, { color: palette.dim }]}>
                {accounts.length === 0
                  ? 'Choose a rewards program to check availability or keep a balance on this device.'
                  : 'Try clearing your search or switching category.'}
              </Text>
              {accounts.length === 0 ? (
                <Pressable
                  onPress={() => setModal({ type: 'add' })}
                  accessibilityRole="button"
                  accessibilityLabel="Add account"
                  style={({ pressed }) => [
                    styles.emptyBtn,
                    { backgroundColor: palette.accentButton },
                    pressed && { opacity: 0.88 },
                  ]}
                >
                  <PlusIcon color={palette.accentButtonText} size={16} />
                  <Text style={[styles.emptyBtnText, { color: palette.accentButtonText }]}>
                    Add account
                  </Text>
                </Pressable>
              ) : (
                <Pressable
                  onPress={() => {
                    setQuery('');
                    setCategory('all');
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Clear filters"
                  style={({ pressed }) => [styles.clearFilterBtn, pressed && { opacity: 0.72 }]}
                >
                  <Text style={[styles.emptyBtnText, { color: palette.accent }]}>
                    Clear filters
                  </Text>
                </Pressable>
              )}
            </View>
          ) : (
            visibleAccounts.map((account, index) => (
              <Pressable
                key={account.id}
                onPress={() => setModal({ type: 'details', accountId: account.id })}
                accessibilityRole="button"
                accessibilityLabel={`${account.programName}, ${formatBalance(account.balance, settings.hideBalances)} ${account.unit}`}
                style={({ pressed }) => [
                  styles.itemRow,
                  index > 0 && { borderTopWidth: 1, borderTopColor: palette.rule },
                  pressed && { opacity: 0.72 },
                ]}
              >
                <ProviderMark
                  providerId={account.providerId}
                  programName={account.programName}
                  size={38}
                />

                <View style={styles.itemCenter}>
                  <Text style={[styles.itemName, { color: palette.ink }]} numberOfLines={1}>
                    {account.programName}
                  </Text>
                  <Text style={[styles.itemStatus, { color: palette.dim }]} numberOfLines={1}>
                    {account.statusText}
                  </Text>
                </View>

                <View style={styles.itemRight}>
                  <Text style={[styles.itemBalance, { color: palette.ink }]}>
                    {formatBalance(account.balance, settings.hideBalances)}
                  </Text>
                  <Text style={[styles.itemUnit, { color: palette.dim }]}>{account.unit}</Text>
                </View>
                <ChevronRightIcon color={palette.dim} size={15} />
              </Pressable>
            ))
          )}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 30,
  },
  body: {
    paddingHorizontal: 18,
    marginTop: -20,
  },
  searchBar: {
    height: 48,
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 14,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    fontFamily: FONT_FAMILY.regular,
  },
  tabsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
    gap: 4,
  },
  tabPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
  },
  tabText: {
    fontSize: 13,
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
    minHeight: 64,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  itemCenter: {
    flex: 1,
    minWidth: 0,
  },
  itemName: {
    fontSize: 14.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
    letterSpacing: -0.25,
  },
  itemStatus: {
    fontSize: 12,
    fontFamily: FONT_FAMILY.regular,
    marginTop: 2,
  },
  itemRight: {
    alignItems: 'flex-end',
  },
  itemBalance: {
    fontSize: 15,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  itemUnit: {
    fontSize: 12,
    fontFamily: FONT_FAMILY.regular,
  },
  emptyBox: {
    paddingVertical: 20,
    alignItems: 'flex-start',
    gap: 6,
  },
  emptyTitle: {
    fontSize: 15,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  emptySub: {
    fontSize: 13,
    lineHeight: 19,
  },
  emptyBtn: {
    marginTop: 8,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 22,
  },
  clearFilterBtn: {
    marginTop: 4,
    minHeight: 40,
    justifyContent: 'center',
    paddingVertical: 6,
  },
  emptyBtnText: {
    fontSize: 13.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
});
