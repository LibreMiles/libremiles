import { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ContinuousHeader } from '../components/ContinuousHeader';
import { CheckIcon, ChevronDownIcon, TrashIcon } from '../components/Icons';
import { UNIT_OPTIONS } from '../data/providers';
import { useWallet } from '../state/WalletContext';
import { WALLET_REMOVAL_NOTICE } from '../utils/walletMessages';
import { FONT_FAMILY } from '../theme/tokens';
import type { AccountCategory, ProviderId } from '../types/wallet';
import { validateManualEntry } from '../utils/format';

interface ManualEntryScreenProps {
  accountId?: string;
  prefillProgram?: string;
  prefillProviderId?: ProviderId;
  prefillCategory?: AccountCategory;
  prefillUnit?: string;
  onClose: () => void;
  onBack: () => void;
}

function formatUnitLabel(value: string): string {
  if (!value) return 'Points';
  if (value === 'points' || value === 'miles') {
    return value.charAt(0).toUpperCase() + value.slice(1);
  }
  return value;
}

export function ManualEntryScreen({
  accountId,
  prefillProgram,
  prefillProviderId,
  prefillCategory,
  prefillUnit,
  onClose,
  onBack,
}: ManualEntryScreenProps) {
  const insets = useSafeAreaInsets();
  const {
    palette,
    authUser,
    personalAccounts,
    sessionKind,
    saveManualAccount,
    removePersonalAccount,
    setActiveTab,
  } = useWallet();

  const existingAccount = useMemo(
    () =>
      accountId ? personalAccounts.find((a) => a.id === accountId) : undefined,
    [accountId, personalAccounts],
  );

  const isEditing = Boolean(existingAccount);
  const initialProgramName = (
    existingAccount?.programName ??
    prefillProgram ??
    ''
  ).trim();

  const [programName, setProgramName] = useState(
    existingAccount?.programName ?? prefillProgram ?? '',
  );
  const [balanceText, setBalanceText] = useState(
    existingAccount ? String(existingAccount.balance) : '',
  );
  const [unit, setUnit] = useState(
    existingAccount?.unit ?? prefillUnit ?? 'points',
  );
  const [unitPickerOpen, setUnitPickerOpen] = useState(false);
  const initialMonth = existingAccount?.pointsExpiry;
  const [expiryText, setExpiryText] = useState(
    existingAccount?.expiryDate ??
      (initialMonth
        ? `${initialMonth.year}-${String(initialMonth.month).padStart(2, '0')}`
        : ''),
  );
  // This editor handles whole-balance expiries, not individual imported batches.
  const structuredExpiry = Boolean(
    existingAccount?.batches?.length ||
      (initialMonth && initialMonth.amount !== existingAccount?.balance),
  );
  const [saveError, setSaveError] = useState('');
  const [errors, setErrors] = useState<{
    programName?: string;
    balance?: string;
    expiry?: string;
  }>({});
  const [confirmDelete, setConfirmDelete] = useState(false);

  const unitChoices = useMemo(() => {
    const base = [...UNIT_OPTIONS] as string[];
    if (unit && !base.includes(unit)) {
      base.push(unit);
    }
    return base;
  }, [unit]);

  const handleSave = () => {
    if (!authUser) return;
    const result = validateManualEntry({
      programName,
      balanceText,
      unit,
      expiryText,
    });

    if (!result.ok || !result.data) {
      setErrors(result.errors);
      return;
    }

    const keepSeededProvider =
      initialProgramName.length > 0 &&
      result.data.programName.toLowerCase() ===
        initialProgramName.toLowerCase();

    setErrors({});
    const saved = saveManualAccount(authUser.id, {
      id: existingAccount?.id,
      programName: result.data.programName,
      balance: result.data.balance,
      unit: result.data.unit,
      expiryDate: result.data.expiryDate,
      pointsExpiry: structuredExpiry
        ? existingAccount?.pointsExpiry
        : result.data.pointsExpiry,
      providerId: keepSeededProvider
        ? (existingAccount?.providerId ?? prefillProviderId)
        : undefined,
      category: keepSeededProvider
        ? (existingAccount?.category ?? prefillCategory)
        : undefined,
    });

    if (!saved) {
      setSaveError(
        isEditing
          ? 'Could not save to this Wallet. Go back and reopen the account.'
          : 'Could not add this account. Check whether it is already in your Wallet.',
      );
      return;
    }
    setActiveTab('wallet');
    onClose();
  };

  const handleDelete = () => {
    if (!existingAccount || !authUser) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    if (!removePersonalAccount(authUser.id, existingAccount.id, 'manual')) {
      setSaveError('Could not remove this account. Go back and reopen it.');
      return;
    }
    onClose();
  };

  if (sessionKind !== 'authenticated') return null;
  if (accountId && existingAccount?.source !== 'manual') {
    return (
      <View style={[styles.container, { backgroundColor: palette.surface }]}>
        <ContinuousHeader
          topInset={insets.top}
          title="Edit balance"
          backLabel="Back"
          onBack={onBack}
        />
        <Text
          accessibilityRole="alert"
          style={{ color: palette.dim, padding: 20 }}
        >
          {existingAccount
            ? 'Synced balances can’t be edited manually.'
            : 'This account is no longer in your Wallet.'}
        </Text>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: palette.surface }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={{ flex: 1 }}
        bounces={false}
        contentContainerStyle={{
          flexGrow: 1,
          paddingBottom: Math.max(32, insets.bottom + 24),
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <ContinuousHeader
          topInset={insets.top}
          title={isEditing ? 'Edit balance' : 'Add manual balance'}
          subtitle="Use the balance shown in your rewards account."
          backLabel="Back"
          onBack={onBack}
          seamlessSheet
        />

        <View style={[styles.sheet, { backgroundColor: palette.surface }]}>
          {/* Essentials Group */}
          <View style={styles.section}>
            <View style={styles.field}>
              <Text style={[styles.label, { color: palette.ink }]}>
                Program name
              </Text>
              <TextInput
                value={programName}
                onChangeText={(text) => {
                  setProgramName(text);
                  if (errors.programName)
                    setErrors((e) => ({ ...e, programName: undefined }));
                }}
                placeholder="e.g. Singapore KrisFlyer"
                placeholderTextColor={palette.dim}
                autoCapitalize="words"
                maxLength={70}
                style={[
                  styles.input,
                  {
                    backgroundColor: palette.surfaceSoft,
                    borderColor: errors.programName
                      ? palette.warning
                      : palette.rule,
                    color: palette.ink,
                  },
                ]}
                testID="manual-program-name"
                accessibilityLabel="Program name"
              />
              {errors.programName ? (
                <Text
                  accessibilityLiveRegion="polite"
                  style={[styles.errorText, { color: palette.warning }]}
                >
                  {errors.programName}
                </Text>
              ) : null}
            </View>

            <View style={styles.field}>
              <View style={styles.splitRow}>
                <View style={styles.balanceCol}>
                  <Text style={[styles.label, { color: palette.ink }]}>
                    Current balance
                  </Text>
                  <TextInput
                    value={balanceText}
                    onChangeText={(text) => {
                      setBalanceText(text);
                      if (errors.balance)
                        setErrors((e) => ({ ...e, balance: undefined }));
                    }}
                    placeholder="e.g. 12500"
                    placeholderTextColor={palette.dim}
                    keyboardType="number-pad"
                    style={[
                      styles.input,
                      {
                        backgroundColor: palette.surfaceSoft,
                        borderColor: errors.balance
                          ? palette.warning
                          : palette.rule,
                        color: palette.ink,
                      },
                    ]}
                    testID="manual-balance"
                    accessibilityLabel="Current balance"
                  />
                </View>

                <View style={styles.unitCol}>
                  <Text style={[styles.label, { color: palette.ink }]}>
                    Unit
                  </Text>
                  <Pressable
                    onPress={() => setUnitPickerOpen((open) => !open)}
                    accessibilityRole="button"
                    accessibilityLabel={`Unit, ${formatUnitLabel(unit)}`}
                    accessibilityState={{ expanded: unitPickerOpen }}
                    style={({ pressed }) => [
                      styles.unitTrigger,
                      {
                        backgroundColor: palette.surfaceSoft,
                        borderColor: unitPickerOpen
                          ? palette.accent
                          : palette.rule,
                      },
                      pressed && { opacity: 0.8 },
                    ]}
                  >
                    <Text
                      numberOfLines={1}
                      style={[styles.unitTriggerText, { color: palette.ink }]}
                    >
                      {formatUnitLabel(unit)}
                    </Text>
                    <ChevronDownIcon
                      color={unitPickerOpen ? palette.accent : palette.dim}
                      size={16}
                    />
                  </Pressable>
                </View>
              </View>

              {errors.balance ? (
                <Text
                  accessibilityLiveRegion="polite"
                  style={[styles.errorText, { color: palette.warning }]}
                >
                  {errors.balance}
                </Text>
              ) : null}

              {unitPickerOpen && (
                <View
                  accessibilityRole="radiogroup"
                  accessibilityLabel="Select unit"
                  style={[
                    styles.unitMenu,
                    {
                      backgroundColor: palette.surfaceSoft,
                      borderColor: palette.rule,
                    },
                  ]}
                >
                  {unitChoices.map((option, idx) => {
                    const selected = unit === option;
                    return (
                      <Pressable
                        key={option}
                        onPress={() => {
                          setUnit(option);
                          setUnitPickerOpen(false);
                        }}
                        accessibilityRole="radio"
                        accessibilityLabel={formatUnitLabel(option)}
                        accessibilityState={{ selected }}
                        style={({ pressed }) => [
                          styles.unitMenuRow,
                          idx > 0 && {
                            borderTopWidth: 1,
                            borderTopColor: palette.rule,
                          },
                          selected && { backgroundColor: palette.tint },
                          pressed && { opacity: 0.78 },
                        ]}
                      >
                        <Text
                          style={[
                            styles.unitMenuText,
                            {
                              color: selected ? palette.accent : palette.ink,
                              fontFamily: selected
                                ? FONT_FAMILY.semiBold
                                : FONT_FAMILY.regular,
                              fontWeight: selected ? '600' : '400',
                            },
                          ]}
                        >
                          {formatUnitLabel(option)}
                        </Text>
                        {selected ? (
                          <CheckIcon color={palette.accent} size={16} />
                        ) : null}
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </View>
          </View>

          <View style={[styles.divider, { backgroundColor: palette.rule }]} />

          {/* Optional Group */}
          <View style={styles.section}>
            <View style={styles.field}>
              <Text style={[styles.label, { color: palette.ink }]}>
                Expiry date (optional)
              </Text>
              <Text style={[styles.hint, { color: palette.dim }]}>
                {structuredExpiry
                  ? 'Existing partial or batch expiries are preserved.'
                  : 'For the full balance. If you only know the month, enter YYYY-MM.'}
              </Text>
              <View style={styles.dateInputRow}>
                <TextInput
                  value={expiryText}
                  onChangeText={(text) => {
                    setExpiryText(text);
                    if (errors.expiry)
                      setErrors((e) => ({ ...e, expiry: undefined }));
                  }}
                  editable={!structuredExpiry}
                  placeholder="YYYY-MM, YYYY-MM-DD or DD/MM/YYYY"
                  placeholderTextColor={palette.dim}
                  autoCapitalize="none"
                  keyboardType="numbers-and-punctuation"
                  style={[
                    styles.input,
                    styles.dateInput,
                    {
                      backgroundColor: palette.surfaceSoft,
                      borderColor: errors.expiry
                        ? palette.warning
                        : palette.rule,
                      color: palette.ink,
                    },
                  ]}
                  testID="manual-expiry-date"
                  accessibilityLabel="Expiry date"
                />
                {!structuredExpiry && expiryText.length > 0 && (
                  <Pressable
                    onPress={() => {
                      setExpiryText('');
                      setErrors((e) => ({ ...e, expiry: undefined }));
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Clear expiry date"
                    style={({ pressed }) => [
                      styles.clearBtn,
                      {
                        backgroundColor: palette.surfaceSoft,
                        borderColor: palette.rule,
                      },
                      pressed && { opacity: 0.78 },
                    ]}
                  >
                    <Text style={[styles.clearBtnText, { color: palette.dim }]}>
                      Clear
                    </Text>
                  </Pressable>
                )}
              </View>
              {errors.expiry ? (
                <Text
                  accessibilityLiveRegion="polite"
                  style={[styles.errorText, { color: palette.warning }]}
                >
                  {errors.expiry}
                </Text>
              ) : null}
            </View>
          </View>

          {saveError ? (
            <Text accessibilityRole="alert" style={{ color: palette.warning }}>
              {saveError}
            </Text>
          ) : null}
          <Pressable
            onPress={handleSave}
            accessibilityRole="button"
            testID="manual-save"
            accessibilityLabel={isEditing ? 'Save changes' : 'Save balance'}
            style={({ pressed }) => [
              styles.saveBtn,
              { backgroundColor: palette.accentButton },
              pressed && { opacity: 0.88 },
            ]}
          >
            <Text
              style={[styles.saveBtnText, { color: palette.accentButtonText }]}
            >
              {isEditing ? 'Save changes' : 'Save balance'}
            </Text>
          </Pressable>

          {confirmDelete && (
            <Text
              accessibilityLiveRegion="polite"
              style={{ color: palette.dim }}
            >
              {WALLET_REMOVAL_NOTICE}
            </Text>
          )}

          {isEditing && (
            <Pressable
              onPress={handleDelete}
              testID={confirmDelete ? 'manual-confirm-delete' : 'manual-delete'}
              accessibilityRole="button"
              accessibilityLabel={
                confirmDelete ? 'Confirm delete account' : 'Delete account'
              }
              style={({ pressed }) => [
                styles.deleteBtn,
                {
                  borderColor: confirmDelete ? palette.warning : palette.rule,
                  backgroundColor: confirmDelete
                    ? palette.warningTint
                    : 'transparent',
                },
                pressed && { opacity: 0.8 },
              ]}
            >
              <TrashIcon color={palette.warning} size={16} />
              <Text style={[styles.deleteBtnText, { color: palette.warning }]}>
                {confirmDelete
                  ? 'Tap again to remove from Wallet'
                  : 'Delete account'}
              </Text>
            </Pressable>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  sheet: {
    flex: 1,
    marginTop: -22,
    borderTopLeftRadius: 25,
    borderTopRightRadius: 25,
    paddingHorizontal: 20,
    paddingTop: 22,
    paddingBottom: 24,
    gap: 18,
  },
  section: {
    gap: 14,
  },
  divider: {
    height: 1,
  },
  field: {
    gap: 7,
  },
  label: {
    fontSize: 14,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  hint: {
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: FONT_FAMILY.regular,
  },
  input: {
    minHeight: 49,
    borderRadius: 13,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 16,
    fontFamily: FONT_FAMILY.regular,
    fontVariant: ['tabular-nums'],
  },
  splitRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  balanceCol: {
    flex: 1,
    minWidth: 160,
    gap: 7,
  },
  unitCol: {
    minWidth: 122,
    gap: 7,
  },
  unitTrigger: {
    minHeight: 49,
    borderRadius: 13,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  unitTriggerText: {
    fontSize: 15,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
    flexShrink: 1,
  },
  unitMenu: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
    marginTop: 2,
  },
  unitMenuRow: {
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  unitMenuText: {
    fontSize: 14.5,
  },
  errorText: {
    fontSize: 12.5,
    fontFamily: FONT_FAMILY.medium,
    fontWeight: '500',
  },
  dateInputRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  dateInput: {
    flex: 1,
  },
  clearBtn: {
    minHeight: 49,
    paddingHorizontal: 14,
    borderRadius: 13,
    borderWidth: 1,
    justifyContent: 'center',
  },
  clearBtnText: {
    fontSize: 13.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  saveBtn: {
    minHeight: 50,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  saveBtnText: {
    fontSize: 15,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  deleteBtn: {
    minHeight: 48,
    borderRadius: 15,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  deleteBtnText: {
    fontSize: 14,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
});
