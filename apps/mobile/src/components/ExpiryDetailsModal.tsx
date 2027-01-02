import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { FONT_FAMILY, type ThemePalette } from '../theme/tokens';
import {
  formatDisplayDate,
  formatMonthYear,
  monthExpiryDayRange,
} from '../utils/dates';
import { formatBalance, type NextExpiryItem } from '../utils/format';
import { ProviderMark } from './ProviderMark';

interface Props {
  item: NextExpiryItem;
  palette: ThemePalette;
  referenceToday: string;
  isSample: boolean;
  onClose: () => void;
  onViewAccount?: () => void;
}

export function ExpiryDetailsModal({
  item,
  palette,
  referenceToday,
  isSample,
  onClose,
  onViewAccount,
}: Props) {
  const monthOnly = item.precision === 'month-year';
  const date = monthOnly
    ? formatMonthYear(item.month, item.year)
    : formatDisplayDate(item.date);
  const range =
    monthOnly && !item.isManual
      ? monthExpiryDayRange(item.month, item.year, referenceToday)
      : null;
  const rangeLabel =
    range && range.lastDay >= 0
      ? `${Math.max(0, range.firstDay)}–${range.lastDay} possible days remaining`
      : null;
  const source = isSample
    ? 'Sample expiry'
    : item.isManual
      ? 'Entered expiry'
      : 'Reported expiry';
  const exactDateNote = isSample
    ? 'Exact date in the sample'
    : item.isManual
      ? 'Manually entered date'
      : item.confirmed
        ? 'Exact date reported by the partner'
        : 'Date not confirmed';

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss expiry details"
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />
        <View
          accessibilityViewIsModal
          testID="expiry-details-dialog"
          style={[
            styles.card,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <ScrollView bounces={false} contentContainerStyle={styles.body}>
            <View style={styles.heading}>
              <ProviderMark
                providerId={item.providerId}
                programName={item.programName}
                size={42}
              />
              <View style={styles.headingText}>
                <Text
                  accessibilityRole="header"
                  style={[styles.title, { color: palette.ink }]}
                >
                  Expiry details
                </Text>
                <Text style={[styles.text, { color: palette.dim }]}>
                  {item.programName}
                </Text>
                {isSample && (
                  <Text style={[styles.text, { color: palette.dim }]}>
                    Today (demo): {formatDisplayDate(referenceToday)}
                  </Text>
                )}
              </View>
            </View>

            <View
              style={[styles.tile, { backgroundColor: palette.surfaceSoft }]}
            >
              <Text style={[styles.text, { color: palette.dim }]}>
                Expiring balance
              </Text>
              <Text style={[styles.value, { color: palette.ink }]}>
                {formatBalance(item.amount)} {item.unit}
              </Text>
              <Text style={[styles.text, { color: palette.dim }]}>
                {source}
              </Text>
              <Text style={[styles.value, { color: palette.ink }]}>{date}</Text>
            </View>

            {monthOnly ? (
              <View
                style={[
                  styles.monthDetails,
                  {
                    backgroundColor: palette.warningTint,
                    borderColor: palette.warning,
                  },
                ]}
              >
                <Text style={[styles.noteTitle, { color: palette.warning }]}>
                  Exact day unknown
                </Text>
                {rangeLabel && (
                  <Text style={[styles.value, { color: palette.ink }]}>
                    {rangeLabel}
                  </Text>
                )}
                <Text style={[styles.text, { color: palette.dim }]}>
                  {range && range.firstDay > 0
                    ? `The countdown is to ${formatDisplayDate(range.start)}, the earliest possible date.`
                    : range && range.lastDay >= 0
                      ? 'The reported month has started. The points may already have expired.'
                      : 'Only the month and year are known.'}
                </Text>
              </View>
            ) : (
              <Text style={[styles.text, { color: palette.dim }]}>
                {exactDateNote}
              </Text>
            )}
          </ScrollView>

          {onViewAccount && (
            <Pressable
              accessibilityRole="button"
              onPress={onViewAccount}
              style={styles.link}
            >
              <Text style={[styles.actionText, { color: palette.accent }]}>
                View account
              </Text>
            </Pressable>
          )}
          <Pressable
            accessibilityRole="button"
            onPress={onClose}
            style={[
              styles.done,
              {
                backgroundColor: palette.surfaceSoft,
                borderColor: palette.rule,
              },
            ]}
          >
            <Text style={[styles.actionText, { color: palette.ink }]}>
              Done
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 18,
    backgroundColor: 'rgba(4, 15, 28, 0.56)',
  },
  card: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 18,
    gap: 8,
    maxHeight: '82%',
    width: '100%',
    maxWidth: 460,
    alignSelf: 'center',
  },
  body: { gap: 12, paddingBottom: 4 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  headingText: { flex: 1, minWidth: 0 },
  title: { fontFamily: FONT_FAMILY.bold, fontSize: 18 },
  text: { fontFamily: FONT_FAMILY.regular, fontSize: 13, lineHeight: 19 },
  tile: { borderRadius: 16, padding: 12, gap: 4 },
  value: { fontFamily: FONT_FAMILY.bold, fontSize: 17, marginBottom: 4 },
  monthDetails: { gap: 4, padding: 12, borderRadius: 14, borderWidth: 1 },
  noteTitle: { fontFamily: FONT_FAMILY.bold, fontSize: 13 },
  done: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    borderWidth: 1,
    minHeight: 44,
    padding: 10,
  },
  link: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    padding: 10,
  },
  actionText: { fontFamily: FONT_FAMILY.medium, fontSize: 14 },
});
