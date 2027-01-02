import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Image,
  PanResponder,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { floatingTabBarClearance } from '../components/BottomTabBar';
import {
  ChevronLeftIcon,
  FilterIcon,
  RefreshIcon,
  SearchIcon,
} from '../components/Icons';
import { WING_HERO_IMAGE } from '../data/assets';
import { type Draft, matchedStories } from '../data/curatedFeed';
import {
  FEED_CATEGORIES,
  type FeedCategory,
  resolveFeedImage,
} from '../data/feedCatalog';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';
import { type FeedDetent, nextFeedDetent } from '../utils/feedSheet';
import { FeedIllustration } from './FeedScreen';

const TOPICS: Record<FeedCategory | 'all', string> = {
  all: 'All',
  transfers: 'Transfers',
  hotels: 'Hotels',
  cards: 'Cards',
  guides: 'Guides',
};

type Props = {
  mode: 'queue' | 'live';
  stories: Draft[];
  busy: boolean;
  loaded: boolean;
  error: string;
  onBack: () => void;
  onSelect: (story: Draft) => void;
  onRefresh: () => void;
  onLoadOlder?: () => void;
};

export function EditorStoryBrowser({
  mode,
  stories,
  busy,
  loaded,
  error,
  onBack,
  onSelect,
  onRefresh,
  onLoadOlder,
}: Props) {
  const insets = useSafeAreaInsets();
  const { palette: p } = useWallet();
  const isQueue = mode === 'queue';
  const title = isQueue ? 'Review queue' : 'Published stories';
  const refreshLabel = isQueue ? 'Refresh queue' : 'Refresh published stories';
  const accessLabel = isQueue ? 'PRIVATE DRAFT' : 'PUBLISHED';
  const [query, setQuery] = useState('');
  const [topic, setTopic] = useState<FeedCategory | 'all'>('all');
  const [showFilters, setShowFilters] = useState(false);
  const [detent, setDetent] = useState<FeedDetent>('lowered');
  const [height, setHeight] = useState(0);
  const filtering = query.trim() !== '' || topic !== 'all';
  const visible = useMemo(
    () => matchedStories(stories, [], 'latest', topic, query),
    [stories, topic, query],
  );
  const lead =
    !filtering && !showFilters && !error && !busy ? visible[0] : undefined;
  const showLead = Boolean(lead) && detent === 'lowered';
  const rows = showLead ? visible.slice(1) : visible;
  const raised = insets.top + 68;
  // Leave working space below the hero on small phones and when displaying the keyboard.
  const lowered = Math.max(
    raised + 52,
    Math.min(
      insets.top + (lead ? 354 : 142),
      height > 0 ? height - 200 : Infinity,
    ),
  );
  const position = useRef(new Animated.Value(lowered)).current;
  const bounds = useRef({ raised, lowered });
  bounds.current = { raised, lowered };
  const current = useRef<FeedDetent>('lowered');
  const origin = useRef(lowered);
  const dragTop = useRef(lowered);
  const list = useRef<React.ComponentRef<typeof ScrollView>>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Recalculate pagination when either raised or lowered story ordering changes.
  useEffect(() => {
    position.stopAnimation();
    position.setValue(bounds.current[current.current]);
  }, [position, raised, lowered]);

  const snap = useCallback(
    (next: FeedDetent) => {
      current.current = next;
      setDetent(next);
      Animated.spring(position, {
        toValue: bounds.current[next],
        useNativeDriver: false,
        damping: 22,
        stiffness: 210,
        mass: 0.9,
      }).start();
    },
    [position],
  );
  const toggle = useCallback(
    () => snap(current.current === 'lowered' ? 'raised' : 'lowered'),
    [snap],
  );
  const drag = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderGrant: () =>
          position.stopAnimation((value) => {
            origin.current = value;
            dragTop.current = value;
          }),
        onPanResponderMove: (_, gesture) => {
          dragTop.current = Math.max(
            bounds.current.raised,
            Math.min(bounds.current.lowered, origin.current + gesture.dy),
          );
          position.setValue(dragTop.current);
        },
        onPanResponderRelease: (_, gesture) =>
          Math.abs(gesture.dy) < 6 && Math.abs(gesture.vy) < 0.15
            ? toggle()
            : snap(nextFeedDetent(dragTop.current, gesture.vy, bounds.current)),
        onPanResponderTerminate: () => snap(current.current),
      }),
    [position, snap, toggle],
  );

  const sheetLabel =
    detent === 'lowered'
      ? 'Raise editor story sheet'
      : 'Lower editor story sheet';
  const grip = <View style={[s.grip, { backgroundColor: p.dim }]} />;
  const resetScroll = () => list.current?.scrollTo({ y: 0, animated: false });
  return (
    <View
      style={[s.root, { backgroundColor: p.surface }]}
      onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
    >
      <View style={[s.hero, { paddingTop: insets.top, height: lowered + 22 }]}>
        <Image
          accessible={false}
          source={WING_HERO_IMAGE}
          style={s.cover}
          resizeMode="cover"
        />
        <LinearGradient
          colors={['#041325', 'rgba(4, 19, 37, 0.16)', '#041325']}
          locations={[0, 0.37, 0.95]}
          style={StyleSheet.absoluteFill}
        />
        <View style={s.header}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to Profile"
            onPress={onBack}
            style={s.back}
          >
            <ChevronLeftIcon color="#EDF6FF" size={20} />
          </Pressable>
          <Text style={s.headerTitle} accessibilityRole="header">
            {title}
          </Text>
        </View>
        {showLead && lead && (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => onSelect(lead)}
            style={s.feature}
          >
            <Text style={s.kicker}>
              {accessLabel} · {TOPICS[lead.topic].toUpperCase()}
            </Text>
            <Text style={s.headline} numberOfLines={3}>
              {lead.title}
            </Text>
            <Text style={s.metadata} numberOfLines={1}>
              {lead.sourceName} · Revision {lead.revision}
            </Text>
          </Pressable>
        )}
      </View>
      <Animated.View
        style={[
          s.sheet,
          { top: position, backgroundColor: p.surface, borderColor: p.border },
        ]}
      >
        {Platform.OS === 'web' ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={sheetLabel}
            aria-expanded={detent === 'raised'}
            onPress={toggle}
            style={s.handle}
          >
            {grip}
          </Pressable>
        ) : (
          <View
            {...drag.panHandlers}
            accessible
            accessibilityRole="button"
            accessibilityLabel={sheetLabel}
            accessibilityState={{ expanded: detent === 'raised' }}
            accessibilityActions={[{ name: 'activate' }]}
            onAccessibilityTap={toggle}
            onAccessibilityAction={(e) => {
              if (e.nativeEvent.actionName === 'activate') toggle();
            }}
            style={s.handle}
          >
            {grip}
          </View>
        )}
        <View style={s.toolbar}>
          <Text
            style={[s.sectionTitle, { color: p.ink }]}
            accessibilityRole="header"
          >
            {filtering
              ? `${visible.length} ${visible.length === 1 ? 'result' : 'results'}`
              : isQueue
                ? 'Awaiting review'
                : 'Currently published'}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Filter editor stories"
            accessibilityState={{ expanded: showFilters }}
            aria-expanded={showFilters}
            onPress={() => {
              setShowFilters(!showFilters);
              resetScroll();
            }}
            style={s.toolbarAction}
          >
            <FilterIcon color={p.accent} size={17} />
            <Text style={[s.actionText, { color: p.accent }]}>
              Filter{topic === 'all' ? '' : ' (1)'}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={refreshLabel}
            disabled={busy}
            onPress={onRefresh}
            style={s.toolbarAction}
          >
            <RefreshIcon color={busy ? p.dim : p.accent} size={18} />
          </Pressable>
        </View>
        <ScrollView
          ref={list}
          style={s.list}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          refreshControl={
            Platform.OS === 'web' ? undefined : (
              <RefreshControl
                testID="editor-pull-to-refresh"
                refreshing={busy}
                onRefresh={() => {
                  if (!busy) onRefresh();
                }}
                colors={[p.accent]}
                tintColor={p.accent}
              />
            )
          }
          automaticallyAdjustKeyboardInsets
          contentContainerStyle={[
            s.listContent,
            { paddingBottom: floatingTabBarClearance(insets.bottom) + 12 },
          ]}
        >
          <View
            style={[
              s.search,
              { backgroundColor: p.surfaceSoft, borderColor: p.border },
            ]}
          >
            <SearchIcon color={p.dim} size={17} />
            <TextInput
              accessibilityLabel="Search editor stories"
              placeholder={
                isQueue ? 'Search drafts' : 'Search published stories'
              }
              placeholderTextColor={p.dim}
              value={query}
              onFocus={() => snap('raised')}
              onChangeText={setQuery}
              autoCorrect={false}
              returnKeyType="search"
              style={[s.searchInput, { color: p.ink }]}
            />
            {query !== '' && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear editor search"
                onPress={() => setQuery('')}
                style={s.toolbarAction}
              >
                <Text style={[s.clear, { color: p.dim }]}>×</Text>
              </Pressable>
            )}
          </View>
          {showFilters && (
            <View style={s.topics}>
              {(['all', ...FEED_CATEGORIES] as const).map((key) => (
                <Pressable
                  key={key}
                  accessibilityRole="button"
                  accessibilityState={{ selected: topic === key }}
                  aria-pressed={topic === key}
                  onPress={() => setTopic(key)}
                  style={s.topic}
                >
                  <Text
                    style={[
                      s.pill,
                      {
                        color: topic === key ? p.accent : p.dim,
                        backgroundColor: topic === key ? p.tint : p.surfaceSoft,
                      },
                    ]}
                  >
                    {TOPICS[key]}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}
          <Text style={[s.helper, { color: p.dim }]}>
            {isQueue
              ? 'Editor only · Private workspace'
              : 'Editor only · Select a story to correct it'}
          </Text>
          {error !== '' && (
            <Text
              accessibilityRole="alert"
              style={[s.helper, { color: p.warning }]}
            >
              {error}
            </Text>
          )}
          {busy && !loaded ? (
            <Text
              accessibilityLiveRegion="polite"
              style={[s.helper, { color: p.dim }]}
            >
              {isQueue ? 'Loading drafts…' : 'Loading published stories…'}
            </Text>
          ) : loaded && visible.length === 0 && !error ? (
            <Text
              accessibilityLiveRegion="polite"
              style={[s.helper, { color: p.dim }]}
            >
              {filtering
                ? 'No stories match your search or filter.'
                : isQueue
                  ? 'The queue is clear.'
                  : 'No stories have been published yet.'}
            </Text>
          ) : null}
          {rows.map((story) => (
            <Pressable
              key={story.id}
              accessibilityRole="button"
              disabled={busy}
              onPress={() => onSelect(story)}
              style={[s.row, { borderBottomColor: p.rule }]}
            >
              <FeedIllustration
                image={resolveFeedImage(
                  story.topic,
                  story.imageId ?? undefined,
                )}
              />
              <View style={s.rowCopy}>
                <Text
                  numberOfLines={1}
                  style={[s.rowMetadata, { color: p.dim }]}
                >
                  {story.sourceName} · Revision {story.revision}
                </Text>
                <Text style={[s.rowTitle, { color: p.ink }]}>
                  {story.title}
                </Text>
              </View>
            </Pressable>
          ))}
          {onLoadOlder && (
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={onLoadOlder}
              style={s.toolbarAction}
            >
              <Text style={[s.actionText, { color: p.accent }]}>
                Load older published stories
              </Text>
            </Pressable>
          )}
        </ScrollView>
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, overflow: 'hidden' },
  hero: { backgroundColor: '#041325', overflow: 'hidden' },
  cover: { position: 'absolute', width: '100%', height: '100%' },
  header: {
    height: 60,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    gap: 6,
  },
  back: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    color: '#FFFFFF',
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    fontSize: 24,
    flexShrink: 1,
  },
  feature: {
    marginTop: 'auto',
    paddingHorizontal: 20,
    paddingBottom: 42,
    gap: 8,
  },
  kicker: {
    color: '#A4FFDA',
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: 1,
    fontSize: 11,
  },
  headline: {
    color: '#FFFFFF',
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    fontSize: 30,
    lineHeight: 34,
    letterSpacing: -0.9,
  },
  metadata: { color: '#DFECF8', fontSize: 14, fontWeight: '600' },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: 25,
    borderTopRightRadius: 25,
    borderTopWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  handle: {
    width: '100%',
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grip: { width: 36, height: 4, borderRadius: 2, opacity: 0.45 },
  toolbar: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    gap: 6,
  },
  toolbarAction: {
    minHeight: 44,
    minWidth: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  sectionTitle: {
    flex: 1,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    fontSize: 22,
    letterSpacing: -0.6,
  },
  actionText: { fontWeight: '700', fontSize: 13 },
  list: { flex: 1 },
  listContent: { paddingHorizontal: 20, paddingTop: 8, gap: 10 },
  search: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    paddingLeft: 12,
    paddingRight: 4,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    minHeight: 46,
    fontSize: 15,
    paddingVertical: 8,
    paddingRight: 6,
  },
  clear: { fontSize: 22 },
  topics: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 6 },
  topic: { minHeight: 44, justifyContent: 'center' },
  pill: {
    borderRadius: 15,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 12,
    fontWeight: '700',
  },
  helper: { fontSize: 13, paddingVertical: 3 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowCopy: { flex: 1, gap: 4 },
  rowMetadata: { fontSize: 12, fontWeight: '600' },
  rowTitle: { fontSize: 16, fontFamily: FONT_FAMILY.bold, fontWeight: '700' },
});
