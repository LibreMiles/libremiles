import React, { useMemo, useState } from 'react';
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
import { InfoIcon, TrashIcon } from '../components/Icons';
import { POPULAR_PROVIDERS, UNIT_OPTIONS } from '../data/fixtures';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';
import { AccountCategory, ProviderId } from '../types/wallet';
import { validateManualEntry } from '../utils/format';

interface ManualEntryScreenProps {
  accountId?: string;
  prefillProgram?: string;
  prefillProviderId?: ProviderId;
  prefillCategory?: AccountCategory;
  prefillUnit?: string;
  onClose: () => void;
}

const EXPIRY_PRESETS = [
  { label: '31 Dec 2026', value: '2026-12-31' },
  { label: '31 Mar 2027', value: '2027-03-31' },
  { label: '30 Sep 2027', value: '2027-09-30' },
];

export function ManualEntryScreen({
  accountId,
  prefillProgram,
  prefillProviderId,
  prefillCategory,
  prefillUnit,
  onClose,
}: ManualEntryScreenProps) {
  const insets = useSafeAreaInsets();
  const {
    palette,
    personalAccounts,
    walletMode,
    saveManualAccount,
    removePersonalAccount,
    setActiveTab,
  } = useWallet();

  const existingAccount = useMemo(
    () => (accountId ? personalAccounts.find((a) => a.id === accountId) : undefined),
    [accountId, personalAccounts]
  );

  const isEditing = Boolean(existingAccount);

  const [programName, setProgramName] = useState(
    existingAccount?.programName ?? prefillProgram ?? ''
  );
  const [balanceText, setBalanceText] = useState(
    existingAccount ? String(existingAccount.balance) : ''
  );
  const [unit, setUnit] = useState(existingAccount?.unit ?? prefillUnit ?? 'points');
  const [expiryText, setExpiryText] = useState(existingAccount?.expiryDate ?? '');
  const [selectedProviderId, setSelectedProviderId] = useState<ProviderId | undefined>(
    existingAccount?.providerId ?? prefillProviderId
  );
  const [selectedCategory, setSelectedCategory] = useState<AccountCategory | undefined>(
    existingAccount?.category ?? prefillCategory
  );
  const [errors, setErrors] = useState<{
    programName?: string;
    balance?: string;
    expiry?: string;
  }>({});
  const [confirmDelete, setConfirmDelete] = useState(false);

  const handleSave = () => {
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

    setErrors({});
    saveManualAccount({
      id: existingAccount?.id,
      programName: result.data.programName,
      balance: result.data.balance,
      unit: result.data.unit,
      expiryDate: result.data.expiryDate,
      providerId: selectedProviderId,
      category: selectedCategory,
    });

    setActiveTab('wallet');
    onClose();
  };

  const handleDelete = () => {
    if (!existingAccount) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    removePersonalAccount(existingAccount.id);
    onClose();
  };

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: palette.bg }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: Math.max(32, insets.bottom + 24), flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
      >
        <ContinuousHeader
          topInset={insets.top}
          title={isEditing ? 'Edit manual balance' : 'Add manual balance'}
          subtitle="Use the balance shown in your rewards account."
          backLabel="Back"
          onBack={onClose}
        />

        <View
          style={[
            styles.sheet,
            {
              backgroundColor: palette.surface,
              borderColor: palette.border,
            },
          ]}
        >
          {walletMode === 'demo' && !isEditing && (
            <View
              style={[
                styles.modeBanner,
                { backgroundColor: palette.tint, borderColor: palette.border },
              ]}
            >
              <Text style={[styles.modeBannerText, { color: palette.accent }]}>
                Saving here stores the balance in your Personal wallet, separate from the Demo
                portfolio.
              </Text>
            </View>
          )}

          {/* Program Name */}
          <View style={styles.field}>
            <Text style={[styles.label, { color: palette.ink }]}>Program name</Text>
            <TextInput
              value={programName}
              onChangeText={(text) => {
                setProgramName(text);
                if (errors.programName) setErrors((e) => ({ ...e, programName: undefined }));
              }}
              placeholder="e.g. Singapore KrisFlyer"
              placeholderTextColor={palette.dim}
              maxLength={70}
              style={[
                styles.input,
                {
                  backgroundColor: palette.surfaceSoft,
                  borderColor: errors.programName ? palette.warning : palette.rule,
                  color: palette.ink,
                },
              ]}
              accessibilityLabel="Program name"
            />
            {errors.programName ? (
              <Text style={[styles.errorText, { color: palette.warning }]}>
                {errors.programName}
              </Text>
            ) : null}

            {!isEditing && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.quickRow}
              >
                {POPULAR_PROVIDERS.slice(0, 6).map((prov) => (
                  <Pressable
                    key={prov.id}
                    onPress={() => {
                      setProgramName(prov.programName);
                      setUnit(prov.defaultUnit);
                      setSelectedProviderId(prov.id);
                      setSelectedCategory(prov.category);
                      setErrors((e) => ({ ...e, programName: undefined }));
                    }}
                    style={[
                      styles.quickChip,
                      {
                        backgroundColor:
                          programName === prov.programName ? palette.tint : palette.surfaceSoft,
                        borderColor: palette.rule,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.quickChipText,
                        {
                          color:
                            programName === prov.programName ? palette.accent : palette.dim,
                        },
                      ]}
                    >
                      {prov.programName}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            )}
          </View>

          {/* Current Balance & Unit */}
          <View style={styles.field}>
            <Text style={[styles.label, { color: palette.ink }]}>Current balance</Text>
            <TextInput
              value={balanceText}
              onChangeText={(text) => {
                setBalanceText(text);
                if (errors.balance) setErrors((e) => ({ ...e, balance: undefined }));
              }}
              placeholder="e.g. 12500"
              placeholderTextColor={palette.dim}
              keyboardType="number-pad"
              style={[
                styles.input,
                {
                  backgroundColor: palette.surfaceSoft,
                  borderColor: errors.balance ? palette.warning : palette.rule,
                  color: palette.ink,
                },
              ]}
              accessibilityLabel="Current balance"
            />
            {errors.balance ? (
              <Text style={[styles.errorText, { color: palette.warning }]}>{errors.balance}</Text>
            ) : null}
          </View>

          <View style={styles.field}>
            <Text style={[styles.label, { color: palette.ink }]}>Unit</Text>
            <View style={styles.unitGrid}>
              {UNIT_OPTIONS.map((option) => {
                const selected = unit === option;
                return (
                  <Pressable
                    key={option}
                    onPress={() => setUnit(option)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    style={[
                      styles.unitOption,
                      {
                        backgroundColor: selected ? palette.tint : palette.surfaceSoft,
                        borderColor: selected ? palette.accent : palette.rule,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.unitOptionText,
                        { color: selected ? palette.accent : palette.ink },
                      ]}
                    >
                      {option.charAt(0).toUpperCase() + option.slice(1)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* Optional Expiry Date */}
          <View style={styles.field}>
            <Text style={[styles.label, { color: palette.ink }]}>Expiry date</Text>
            <Text style={[styles.hint, { color: palette.dim }]}>
              Optional. Use if this entire balance expires on the same calendar date (YYYY-MM-DD or
              DD/MM/YYYY). Leave blank if unknown.
            </Text>
            <View style={styles.dateInputRow}>
              <TextInput
                value={expiryText}
                onChangeText={(text) => {
                  setExpiryText(text);
                  if (errors.expiry) setErrors((e) => ({ ...e, expiry: undefined }));
                }}
                placeholder="YYYY-MM-DD or DD/MM/YYYY"
                placeholderTextColor={palette.dim}
                autoCapitalize="none"
                style={[
                  styles.input,
                  styles.dateInput,
                  {
                    backgroundColor: palette.surfaceSoft,
                    borderColor: errors.expiry ? palette.warning : palette.rule,
                    color: palette.ink,
                  },
                ]}
                accessibilityLabel="Expiry date"
              />
              {expiryText.length > 0 && (
                <Pressable
                  onPress={() => {
                    setExpiryText('');
                    setErrors((e) => ({ ...e, expiry: undefined }));
                  }}
                  style={[
                    styles.clearBtn,
                    { backgroundColor: palette.surfaceSoft, borderColor: palette.rule },
                  ]}
                >
                  <Text style={[styles.clearBtnText, { color: palette.dim }]}>Clear</Text>
                </Pressable>
              )}
            </View>
            {errors.expiry ? (
              <Text style={[styles.errorText, { color: palette.warning }]}>{errors.expiry}</Text>
            ) : null}

            <View style={styles.presetRow}>
              {EXPIRY_PRESETS.map((preset) => (
                <Pressable
                  key={preset.value}
                  onPress={() => {
                    setExpiryText(preset.value);
                    setErrors((e) => ({ ...e, expiry: undefined }));
                  }}
                  style={[
                    styles.quickChip,
                    {
                      backgroundColor:
                        expiryText === preset.value ? palette.tint : palette.surfaceSoft,
                      borderColor: palette.rule,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.quickChipText,
                      { color: expiryText === preset.value ? palette.accent : palette.dim },
                    ]}
                  >
                    {preset.label}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>

          {/* Info Notice */}
          <View style={[styles.noticeBox, { backgroundColor: palette.surfaceSoft }]}>
            <InfoIcon color={palette.accent} size={18} />
            <Text style={[styles.noticeText, { color: palette.dim }]}>
              You can edit manual balances whenever they change.
            </Text>
          </View>

          {/* Save CTA */}
          <Pressable
            onPress={handleSave}
            accessibilityRole="button"
            accessibilityLabel={isEditing ? 'Save changes' : 'Save balance'}
            style={({ pressed }) => [
              styles.saveBtn,
              { backgroundColor: palette.accentButton },
              pressed && { opacity: 0.88 },
            ]}
          >
            <Text style={[styles.saveBtnText, { color: palette.accentButtonText }]}>
              {isEditing ? 'Save changes' : 'Save balance'}
            </Text>
          </Pressable>

          {isEditing && (
            <Pressable
              onPress={handleDelete}
              accessibilityRole="button"
              accessibilityLabel={confirmDelete ? 'Confirm delete account' : 'Delete account'}
              style={({ pressed }) => [
                styles.deleteBtn,
                {
                  borderColor: confirmDelete ? palette.warning : palette.rule,
                  backgroundColor: confirmDelete ? palette.warningTint : 'transparent',
                },
                pressed && { opacity: 0.8 },
              ]}
            >
              <TrashIcon color={palette.warning} size={16} />
              <Text style={[styles.deleteBtnText, { color: palette.warning }]}>
                {confirmDelete ? 'Tap again to permanently remove' : 'Delete account'}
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
    marginTop: -20,
    borderTopLeftRadius: 25,
    borderTopRightRadius: 25,
    borderTopWidth: 1,
    paddingHorizontal: 20,
    paddingTop: 22,
    paddingBottom: 28,
    gap: 18,
  },
  modeBanner: {
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
  },
  modeBannerText: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: FONT_FAMILY.medium,
    fontWeight: '500',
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
    fontSize: 16,
    fontFamily: FONT_FAMILY.regular,
    fontVariant: ['tabular-nums'],
  },
  errorText: {
    fontSize: 12.5,
    fontFamily: FONT_FAMILY.medium,
    fontWeight: '500',
  },
  quickRow: {
    gap: 7,
    paddingTop: 4,
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
    paddingTop: 4,
  },
  quickChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 14,
    borderWidth: 1,
  },
  quickChipText: {
    fontSize: 12,
    fontFamily: FONT_FAMILY.medium,
    fontWeight: '500',
  },
  unitGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  unitOption: {
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  unitOptionText: {
    fontSize: 13.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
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
    height: 49,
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
  noticeBox: {
    borderRadius: 15,
    padding: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  noticeText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
  },
  saveBtn: {
    minHeight: 50,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnText: {
    fontSize: 15,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  deleteBtn: {
    minHeight: 46,
    borderRadius: 15,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  deleteBtnText: {
    fontSize: 14,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
});
