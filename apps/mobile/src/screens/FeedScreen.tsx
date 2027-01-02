import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Image,
  Keyboard,
  type KeyboardEvent,
  Linking,
  Platform,
  PanResponder,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { WING_HERO_IMAGE } from '../data/assets';
import { FEED_ITEMS } from '../data/fixtures';
import {
  FEED_CATEGORIES,
  FEED_METADATA,
  type FeedCategory,
  type FeedImage,
  filterFeed,
  imageChoices,
  resolveFeedImage,
} from '../data/feedCatalog';
import { floatingTabBarClearance } from '../components/BottomTabBar';
import { TabScreenHeader } from '../components/TabScreenHeader';
import {
  ChevronLeftIcon,
  FilterIcon,
  InfoIcon,
  SearchIcon,
} from '../components/Icons';
import { ProviderMark } from '../components/ProviderMark';
import { useSwipeBack } from '../components/useSwipeBack';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';
import type { FeedItem } from '../types/wallet';
import { matchedStories, type ReadStory } from '../data/curatedFeed';
import { liveConnection } from '../data/feedConnection';
import { POPULAR_PROVIDERS } from '../data/providers';
import {
  type FeedDetent,
  feedKeyboardInset,
  feedSheetSpring,
  nextFeedDetent,
} from '../utils/feedSheet';
import { needsTextReflow } from '../utils/readableText';

const TOPICS = {
  all: 'All',
  transfers: 'Transfers',
  hotels: 'Hotels',
  cards: 'Cards',
  guides: 'Guides',
};
type Topic = keyof typeof TOPICS;
type KeyboardAnimation = {
  duration: number;
  easing: (value: number) => number;
};

const keyboardEasing: Record<
  KeyboardEvent['easing'],
  KeyboardAnimation['easing']
> = {
  easeIn: Easing.in(Easing.ease),
  easeOut: Easing.out(Easing.ease),
  easeInEaseOut: Easing.inOut(Easing.ease),
  linear: Easing.linear,
  keyboard: Easing.bezier(0.25, 0.1, 0.25, 1),
};

type DisplayStory = Pick<
  FeedItem,
  | 'id'
  | 'title'
  | 'summary'
  | 'body'
  | 'providerId'
  | 'providerName'
  | 'tag'
  | 'timeLabel'
  | 'transferNote'
> & {
  topic: FeedCategory;
  imageId?: string;
  curated?: ReadStory;
};
function asDemoStory(item: FeedItem): DisplayStory {
  const meta = FEED_METADATA[item.id];
  return { ...item, topic: meta?.category ?? 'guides', imageId: meta?.imageId };
}
export function asReaderStory(s: ReadStory): DisplayStory {
  const first = POPULAR_PROVIDERS.find((p) => p.id === s.providerIds[0]);
  return {
    id: s.id,
    title: s.title,
    summary: s.summary,
    body: s.details?.split(/\n\s*\n/) ?? [],
    providerId: first?.id ?? 'custom',
    providerName: s.sourceName,
    tag: TOPICS[s.topic],
    topic: s.topic,
    imageId: s.imageId ?? undefined,
    curated: s,
    timeLabel: s.publishedAt
      ? new Date(s.publishedAt).toLocaleDateString('en-IN', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          timeZone: 'Asia/Kolkata',
        })
      : 'Draft',
  };
}

export function FeedScreen() {
  const { isGuestMode, authUser } = useWallet();
  return <FeedSession key={authUser?.id ?? 'guest'} guest={isGuestMode} />;
}
function FeedSession({ guest }: { guest: boolean }) {
  const [publicGuest, setPublicGuest] = useState(false);
  const demo = guest && !publicGuest;
  return (
    <FeedReader
      key={demo ? 'demo' : 'public'}
      demo={demo}
      onSwitchGuest={guest ? () => setPublicGuest((v) => !v) : undefined}
    />
  );
}
function FeedReader({
  demo,
  onSwitchGuest,
}: {
  demo: boolean;
  onSwitchGuest?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight, fontScale } = useWindowDimensions();
  const reflow = needsTextReflow(fontScale);
  const { palette, personalAccounts } = useWallet();
  const showForYou = demo || !onSwitchGuest;

  const [stories, setStories] = useState<ReadStory[]>([]);
  const [load, setLoad] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [openArticle, setOpenArticle] = useState<DisplayStory | null>(null);
  const refreshStories = () => {
    if (demo || load === 'loading') return;
    setLoad('loading');
    setAttempt((current) => current + 1);
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: The retry counter explicitly restarts the request even if the query is unchanged.
  useEffect(() => {
    if (demo) return;
    let active = true;
    Promise.resolve()
      .then(() => liveConnection().latest())
      .then((items) => {
        if (!active) return;
        setStories(items);
        setOpenArticle((article) => {
          if (!article) return null;
          const current = items.find((item) => item.id === article.id);
          return current ? asReaderStory(current) : null;
        });
        setLoad('ready');
      })
      .catch(() => {
        if (active) setLoad('error');
      });
    return () => {
      active = false;
    };
  }, [attempt, demo]);
  const [subTab, setSubTab] = useState<'for-you' | 'latest'>('latest');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<Topic>('all');
  const [showFilters, setShowFilters] = useState(false);
  const [showDraftPreview, setShowDraftPreview] = useState(false);
  const [draftCategory, setDraftCategory] = useState<FeedCategory>('transfers');
  const [draftImageId, setDraftImageId] = useState('transfer-plane');
  const [draftTitle, setDraftTitle] = useState('Sample points story');
  const closeArticle = useCallback(() => setOpenArticle(null), []);

  const activeCount =
    Number(query.trim().length > 0) + Number(category !== 'all');
  const filtering = activeCount > 0;
  const visible = useMemo(
    () =>
      demo
        ? filterFeed(FEED_ITEMS, { query, category, view: subTab }).map(
            asDemoStory,
          )
        : matchedStories(
            stories,
            personalAccounts.map((a) => a.providerId),
            subTab,
            category,
            query,
          ).map(asReaderStory),
    [demo, query, category, subTab, stories, personalAccounts],
  );
  const featured = visible[0];
  const [detent, setDetent] = useState<FeedDetent>('lowered');
  const [viewportHeight, setViewportHeight] = useState(0);
  const raised = insets.top + 104;
  const lowered = Math.max(
    raised + 52,
    Math.min(
      insets.top + (filtering || !featured ? 150 : 373),
      viewportHeight > 0 ? viewportHeight - 180 : Infinity,
    ),
  );
  const bounds = useRef({ raised, lowered });
  const previousBounds = useRef({ raised, lowered });
  bounds.current = { raised, lowered };
  const position = useRef(new Animated.Value(lowered)).current;
  const keyboardInset = useRef(new Animated.Value(0)).current;
  const keyboardTargetInset = useRef(0);
  const focusRaiseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const current = useRef<FeedDetent>('lowered');
  const reduceMotion = useRef(true);
  const settling = useRef(false);
  const dragStart = useRef(lowered);
  const dragTop = useRef(lowered);
  const list = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const searchInput = useRef<React.ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    const oldTarget = previousBounds.current[current.current];
    const newBounds = { raised, lowered };
    previousBounds.current = newBounds;
    if (oldTarget === newBounds[current.current]) return;
    position.stopAnimation();
    position.setValue(newBounds[current.current]);
  }, [lowered, position, raised]);

  useEffect(() => {
    let active = true;
    let preferenceChanged = false;
    const applyPreference = (reduced: boolean) => {
      if (!active) return;
      reduceMotion.current = reduced;
      // Finish an in-flight snap, not a direct drag, if the preference changes.
      if (reduced && settling.current)
        position.setValue(bounds.current[current.current]);
    };
    const subscription = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      (reduced) => {
        preferenceChanged = true;
        applyPreference(reduced);
      },
    );
    AccessibilityInfo.isReduceMotionEnabled()
      .then((reduced) => {
        if (!preferenceChanged) applyPreference(reduced);
      })
      .catch(() => {
        // Keep the sheet usable without animation if the preference is unavailable.
      });
    return () => {
      active = false;
      subscription?.remove();
      position.stopAnimation();
    };
  }, [position]);

  const snapSheet = useCallback(
    (to: FeedDetent, gestureVelocity = 0, keyboard?: KeyboardAnimation) => {
      current.current = to;
      setDetent(to);
      if (to === 'lowered') {
        if (Platform.OS === 'ios') searchInput.current?.blur();
        list.current?.scrollTo({ y: 0, animated: false });
      }
      const target = bounds.current[to];
      if (reduceMotion.current) {
        position.setValue(target);
        return;
      }
      position.stopAnimation((present) => {
        if (present === target) return;
        settling.current = true;
        const animation = keyboard
          ? Animated.timing(position, {
              toValue: target,
              ...keyboard,
              useNativeDriver: false,
              isInteraction: false,
            })
          : Animated.spring(
              position,
              feedSheetSpring(target, present, gestureVelocity),
            );
        animation.start(() => {
          settling.current = false;
        });
      });
    },
    [position],
  );
  const cancelFocusRaise = useCallback(() => {
    if (focusRaiseTimer.current !== null) clearTimeout(focusRaiseTimer.current);
    focusRaiseTimer.current = null;
  }, []);
  const onSearchFocus = () => {
    if (Platform.OS !== 'ios' || current.current === 'raised') return;
    if (keyboardTargetInset.current > 0) {
      snapSheet('raised');
      return;
    }
    cancelFocusRaise();
    // Physical keyboards may never send a software keyboard frame.
    focusRaiseTimer.current = setTimeout(() => {
      focusRaiseTimer.current = null;
      if (searchInput.current?.isFocused() && current.current === 'lowered')
        snapSheet('raised');
    }, 160);
  };
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const willMove = Keyboard.addListener(
      'keyboardWillChangeFrame',
      (event) => {
        const nextInset = feedKeyboardInset(
          windowHeight,
          event.endCoordinates.screenY,
          event.endCoordinates.height,
        );
        const animation = {
          duration: event.duration,
          easing: keyboardEasing[event.easing] ?? keyboardEasing.keyboard,
        };
        if (nextInset !== keyboardTargetInset.current) {
          keyboardTargetInset.current = nextInset;
          if (reduceMotion.current || event.duration <= 0)
            keyboardInset.setValue(nextInset);
          else
            Animated.timing(keyboardInset, {
              toValue: nextInset,
              ...animation,
              useNativeDriver: false,
              isInteraction: false,
            }).start();
        }
        if (
          nextInset > 0 &&
          searchInput.current?.isFocused() &&
          current.current === 'lowered'
        ) {
          cancelFocusRaise();
          snapSheet('raised', 0, animation);
        }
      },
    );
    const didHide = Keyboard.addListener('keyboardDidHide', () => {
      keyboardTargetInset.current = 0;
      keyboardInset.setValue(0);
    });
    return () => {
      willMove.remove();
      didHide.remove();
      cancelFocusRaise();
      keyboardInset.stopAnimation();
    };
  }, [cancelFocusRaise, keyboardInset, snapSheet, windowHeight]);
  const toggleSheet = useCallback(
    () => snapSheet(current.current === 'lowered' ? 'raised' : 'lowered'),
    [snapSheet],
  );
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponderCapture: (_, gesture) =>
          Math.abs(gesture.dy) > 5 &&
          Math.abs(gesture.dy) > Math.abs(gesture.dx),
        onMoveShouldSetPanResponder: (_, gesture) =>
          Math.abs(gesture.dy) > 5 &&
          Math.abs(gesture.dy) > Math.abs(gesture.dx),
        onPanResponderGrant: () =>
          position.stopAnimation((value) => {
            dragStart.current = value;
            dragTop.current = value;
          }),
        onPanResponderMove: (_, gesture) => {
          dragTop.current = Math.max(
            bounds.current.raised - 12,
            Math.min(
              bounds.current.lowered + 12,
              dragStart.current + gesture.dy,
            ),
          );
          position.setValue(dragTop.current);
        },
        onPanResponderRelease: (_, gesture) => {
          if (Math.abs(gesture.dy) < 6 && Math.abs(gesture.vy) < 0.15)
            toggleSheet();
          else
            snapSheet(
              nextFeedDetent(dragTop.current, gesture.vy, bounds.current),
              gesture.vy,
            );
        },
        onPanResponderTerminate: () => snapSheet(current.current),
      }),
    [position, snapSheet, toggleSheet],
  );

  const showLead = Boolean(featured) && !filtering && detent === 'lowered';
  const listItems = showLead ? visible.slice(1) : visible;
  const toggleFilters = () => {
    setShowFilters((visible) => !visible);
    list.current?.scrollTo({ y: 0, animated: false });
  };
  const openSearch = () => {
    const input = searchInput.current;
    if (Platform.OS !== 'ios' || !input || input.isFocused())
      snapSheet('raised');
    list.current?.scrollTo({ y: 0, animated: false });
    input?.focus();
  };
  const leadOpacity = position.interpolate({
    inputRange: [raised, lowered],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });

  if (showDraftPreview) {
    const choice = resolveFeedImage(draftCategory, draftImageId);
    return (
      <ScrollView
        style={[styles.container, { backgroundColor: palette.surface }]}
        contentContainerStyle={{
          paddingTop: insets.top + 20,
          paddingBottom: floatingTabBarClearance(insets.bottom),
          paddingHorizontal: 20,
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to feed"
          onPress={() => setShowDraftPreview(false)}
          style={{ minHeight: 44, justifyContent: 'center' }}
        >
          <Text style={{ color: palette.accent }}>‹ Back to feed</Text>
        </Pressable>
        <Text style={[styles.sectionTitle, { color: palette.ink }]}>
          Draft image preview
        </Text>
        <Text
          style={[
            styles.localFootText,
            { color: palette.dim, marginVertical: 12 },
          ]}
        >
          Guest demo only. Changes stay on this screen and cannot be submitted
          or published.
        </Text>
        <Text
          style={{ color: palette.ink, fontWeight: '600', marginBottom: 8 }}
        >
          Headline
        </Text>
        <TextInput
          value={draftTitle}
          onChangeText={setDraftTitle}
          accessibilityLabel="Draft headline"
          maxLength={100}
          style={[
            styles.searchBox,
            {
              color: palette.ink,
              borderColor: palette.rule,
              backgroundColor: palette.surfaceSoft,
              paddingVertical: 8,
            },
          ]}
        />
        <Text style={{ color: palette.ink, fontWeight: '600', marginTop: 12 }}>
          Category
        </Text>
        <View style={styles.chipList}>
          {FEED_CATEGORIES.map((c) => (
            <Pressable
              key={c}
              accessibilityRole="button"
              accessibilityState={{ selected: c === draftCategory }}
              onPress={() => {
                setDraftCategory(c);
                setDraftImageId(resolveFeedImage(c).id);
              }}
              style={[
                styles.categoryChip,
                {
                  backgroundColor:
                    c === draftCategory ? palette.tint : palette.surfaceSoft,
                },
              ]}
            >
              <Text
                style={{
                  color: c === draftCategory ? palette.accent : palette.ink,
                }}
              >
                {c}
              </Text>
            </Pressable>
          ))}
        </View>
        <Text style={{ color: palette.ink, fontWeight: '600', marginTop: 12 }}>
          Choose an illustration
        </Text>
        <View style={styles.chipList}>
          {imageChoices(draftCategory).map((image) => (
            <Pressable
              key={image.id}
              accessibilityRole="button"
              accessibilityLabel={`Choose ${image.label} image`}
              accessibilityState={{ selected: image.id === choice.id }}
              onPress={() => setDraftImageId(image.id)}
              style={[
                styles.imageOption,
                {
                  borderColor:
                    image.id === choice.id ? palette.accent : palette.rule,
                },
              ]}
            >
              <FeedIllustration image={image} />
              <Text
                style={{
                  color: palette.ink,
                  textAlign: 'center',
                  fontSize: 12,
                  marginTop: 5,
                }}
              >
                {image.label}
                {image.id === choice.id ? ' ✓' : ''}
              </Text>
            </Pressable>
          ))}
        </View>
        <Text style={{ color: palette.ink, fontWeight: '600', marginTop: 18 }}>
          Reader preview
        </Text>
        <View
          style={[
            styles.feedRow,
            { borderBottomWidth: 1, borderBottomColor: palette.rule },
          ]}
        >
          <FeedIllustration image={choice} />
          <View style={styles.feedCenter}>
            <Text style={[styles.byText, { color: palette.dim }]}>
              Local draft · {draftCategory}
            </Text>
            <Text style={[styles.feedTitle, { color: palette.ink }]}>
              {draftTitle.trim() || 'Untitled draft'}
            </Text>
          </View>
        </View>
        <Text
          style={[styles.localFootText, { color: palette.dim, marginTop: 14 }]}
        >
          This is a local preview, not a connected editor. Your choice is not
          saved after leaving the Feed.
        </Text>
      </ScrollView>
    );
  }

  const refreshControl =
    !demo && Platform.OS !== 'web' ? (
      <RefreshControl
        testID="feed-pull-to-refresh"
        refreshing={attempt > 0 && load === 'loading'}
        onRefresh={refreshStories}
        progressViewOffset={openArticle ? insets.top : undefined}
        colors={[palette.accent]}
        tintColor={palette.accent}
      />
    ) : undefined;

  if (openArticle)
    return (
      <ReaderArticle
        story={openArticle}
        demo={demo}
        onBack={closeArticle}
        refreshControl={refreshControl}
        refreshFailed={load === 'error'}
      />
    );

  return (
    <View
      style={[styles.container, { backgroundColor: palette.surface }]}
      onLayout={(event) => setViewportHeight(event.nativeEvent.layout.height)}
    >
      {/* Featured Wing Hero */}
      <View
        style={[styles.hero, { height: lowered + 28, paddingTop: insets.top }]}
      >
        <Image
          source={WING_HERO_IMAGE}
          style={styles.heroImage}
          resizeMode="cover"
        />
        <LinearGradient
          colors={[
            'rgba(3, 22, 40, 0.76)',
            'rgba(3, 22, 40, 0.08)',
            'rgba(4, 22, 43, 0.88)',
            '#041325',
          ]}
          locations={[0, 0.42, 0.74, 1]}
          style={StyleSheet.absoluteFill}
        />

        <View>
          <TabScreenHeader
            title="Feed"
            extraRight={
              <Pressable
                onPress={openSearch}
                accessibilityRole="button"
                accessibilityLabel="Search feed"
                style={styles.iconBtn}
              >
                <SearchIcon
                  color={query.trim() ? '#A4FFDA' : '#FFFFFF'}
                  size={19}
                />
              </Pressable>
            }
          />

          <View style={styles.subTabs}>
            {showForYou && (
              <Pressable
                onPress={() => {
                  setSubTab('for-you');
                  list.current?.scrollTo({ y: 0, animated: false });
                }}
                accessibilityRole="tab"
                accessibilityState={{ selected: subTab === 'for-you' }}
                style={styles.subTabBtn}
              >
                <Text
                  style={[
                    styles.subTabText,
                    subTab === 'for-you' && styles.subTabActive,
                  ]}
                >
                  For You
                </Text>
                {subTab === 'for-you' && <View style={styles.subTabBar} />}
              </Pressable>
            )}
            <Pressable
              onPress={() => {
                setSubTab('latest');
                list.current?.scrollTo({ y: 0, animated: false });
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: subTab === 'latest' }}
              style={styles.subTabBtn}
            >
              <Text
                style={[
                  styles.subTabText,
                  subTab === 'latest' && styles.subTabActive,
                ]}
              >
                Latest
              </Text>
              {subTab === 'latest' && <View style={styles.subTabBar} />}
            </Pressable>
          </View>
        </View>

        {!filtering && featured && (
          <Animated.View
            pointerEvents={showLead ? 'auto' : 'none'}
            aria-hidden={!showLead}
            accessibilityElementsHidden={!showLead}
            importantForAccessibility={
              showLead ? 'auto' : 'no-hide-descendants'
            }
            style={{ opacity: leadOpacity }}
          >
            <Pressable
              onPress={() => setOpenArticle(featured)}
              focusable={showLead}
              accessibilityRole="button"
              style={styles.featureBlock}
            >
              <View style={styles.tagRow}>
                <View style={styles.tagLine} />
                <Text style={styles.tagLabel}>
                  {demo ? 'SAMPLE · ' : ''}
                  {featured.tag.toUpperCase()}
                </Text>
              </View>
              <Text style={styles.featureTitle}>{featured.title}</Text>
              <View style={styles.metaRow}>
                <ProviderMark providerId={featured.providerId} size={20} />
                <Text style={styles.metaBold}>{featured.providerName}</Text>
                <Text style={styles.metaDot}>·</Text>
                <Text style={styles.metaText}>{featured.timeLabel}</Text>
              </View>
            </Pressable>
          </Animated.View>
        )}
      </View>

      <Animated.View
        style={[
          styles.feedSheet,
          {
            top: position,
            bottom: Platform.OS === 'ios' ? keyboardInset : 0,
            backgroundColor: palette.surface,
          },
        ]}
      >
        {Platform.OS === 'web' ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              detent === 'lowered' ? 'Raise feed sheet' : 'Lower feed sheet'
            }
            accessibilityHint="Drag or tap to move between the lead story and the full list."
            accessibilityState={{ expanded: detent === 'raised' }}
            onPress={toggleSheet}
            style={styles.grabberTarget}
          >
            <View style={[styles.grabber, { backgroundColor: palette.dim }]} />
          </Pressable>
        ) : (
          <View
            {...panResponder.panHandlers}
            accessible
            accessibilityRole="button"
            accessibilityLabel={
              detent === 'lowered' ? 'Raise feed sheet' : 'Lower feed sheet'
            }
            accessibilityHint="Drag or tap to move between the lead story and the full list."
            accessibilityState={{ expanded: detent === 'raised' }}
            accessibilityActions={[{ name: 'activate' }]}
            onAccessibilityTap={toggleSheet}
            onAccessibilityAction={(event) => {
              if (event.nativeEvent.actionName === 'activate') toggleSheet();
            }}
            style={styles.grabberTarget}
          >
            <View style={[styles.grabber, { backgroundColor: palette.dim }]} />
          </View>
        )}
        <View
          style={[styles.feedToolbar, reflow && styles.feedToolbarAtLargeType]}
        >
          <Text
            style={[
              styles.sectionTitle,
              styles.toolbarTitle,
              reflow && styles.toolbarTitleAtLargeType,
              { color: palette.ink },
            ]}
            accessibilityRole="header"
          >
            {filtering
              ? `${listItems.length} ${listItems.length === 1 ? 'result' : 'results'}`
              : subTab === 'for-you'
                ? 'For your wallet'
                : 'Latest stories'}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              activeCount ? `Filter feed, ${activeCount} active` : 'Filter feed'
            }
            onPress={toggleFilters}
            accessibilityState={{ expanded: showFilters }}
            style={[
              styles.filterButton,
              reflow && styles.filterButtonAtLargeType,
            ]}
          >
            <FilterIcon color={palette.accent} size={16} />
            <Text
              style={[
                styles.filterLabel,
                reflow && styles.filterLabelAtLargeType,
                { color: palette.accent },
              ]}
            >
              Filter{activeCount ? ` (${activeCount})` : ''}
            </Text>
          </Pressable>
        </View>
        <ScrollView
          ref={list}
          style={styles.container}
          refreshControl={refreshControl}
          contentContainerStyle={[
            styles.feedList,
            { paddingBottom: floatingTabBarClearance(insets.bottom) },
          ]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
          <View
            style={[
              styles.searchBox,
              {
                backgroundColor: palette.surfaceSoft,
                borderColor: palette.border,
              },
            ]}
          >
            <SearchIcon color={palette.dim} size={17} />
            <TextInput
              ref={searchInput}
              value={query}
              onChangeText={setQuery}
              onFocus={onSearchFocus}
              onBlur={cancelFocusRaise}
              accessibilityLabel="Search feed by title, summary, provider or tag"
              placeholder="Search feed"
              placeholderTextColor={palette.dim}
              autoCorrect={false}
              returnKeyType="search"
              style={[styles.searchInput, { color: palette.ink }]}
            />
            {query.length > 0 && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear feed search"
                onPress={() => setQuery('')}
                style={styles.clearSearch}
              >
                <Svg
                  width={16}
                  height={16}
                  viewBox="0 0 16 16"
                  accessible={false}
                >
                  <Path
                    d="m4 4 8 8m0-8-8 8"
                    stroke={palette.dim}
                    strokeWidth={1.7}
                    strokeLinecap="round"
                  />
                </Svg>
              </Pressable>
            )}
          </View>
          {demo && (
            <Text
              style={[
                styles.byText,
                styles.appliedFilters,
                { color: palette.dim },
              ]}
            >
              Guest demo · Sample stories
            </Text>
          )}
          {showFilters ? (
            <View style={styles.filterTopics}>
              {(['all', ...FEED_CATEGORIES] as const).map((topic) => {
                const selected = topic === category;
                return (
                  <Pressable
                    key={topic}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => setCategory(topic)}
                    style={[
                      styles.filterTopic,
                      reflow && styles.filterTopicAtLargeType,
                    ]}
                  >
                    <View
                      style={[
                        styles.topicPill,
                        {
                          backgroundColor: selected
                            ? palette.tint
                            : palette.surfaceSoft,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.filterTopicLabel,
                          { color: selected ? palette.accent : palette.dim },
                        ]}
                      >
                        {TOPICS[topic]}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ) : category !== 'all' ? (
            <Text
              style={[
                styles.byText,
                styles.appliedFilters,
                { color: palette.dim },
              ]}
            >
              Topic: {TOPICS[category]}
            </Text>
          ) : null}
          {onSwitchGuest && (
            <Pressable
              accessibilityRole="button"
              onPress={onSwitchGuest}
              style={styles.draftEntry}
            >
              <Text style={[styles.filterLabel, { color: palette.accent }]}>
                {demo ? 'Read public feed' : 'Return to guest demo'}
              </Text>
            </Pressable>
          )}
          {demo && __DEV__ && (
            <Pressable
              accessibilityRole="button"
              onPress={() => setShowDraftPreview(true)}
              style={styles.draftEntry}
            >
              <Text style={[styles.filterLabel, { color: palette.accent }]}>
                Try draft image picker · developer demo
              </Text>
            </Pressable>
          )}

          {!demo &&
            (load === 'error' ||
              (load === 'loading' && stories.length === 0)) && (
              <View style={styles.emptyBox}>
                <Text
                  accessibilityLiveRegion="polite"
                  style={[styles.emptyText, { color: palette.dim }]}
                >
                  {load === 'loading'
                    ? 'Loading published stories…'
                    : 'Couldn’t load the feed. Check your connection.'}
                </Text>
                {load === 'error' && (
                  <Pressable
                    accessibilityRole="button"
                    onPress={refreshStories}
                    style={styles.draftEntry}
                  >
                    <Text style={{ color: palette.accent }}>Retry</Text>
                  </Pressable>
                )}
              </View>
            )}
          {(demo || load === 'ready' || stories.length > 0) &&
            (visible.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={[styles.emptyText, { color: palette.dim }]}>
                  {filtering
                    ? 'No stories match. Try another search or clear the filters.'
                    : subTab === 'for-you'
                      ? 'No published stories match your wallet programs yet.'
                      : 'No stories have been published yet.'}
                </Text>
                {(filtering || subTab === 'for-you') && (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setQuery('');
                      setCategory('all');
                      if (!filtering) setSubTab('latest');
                    }}
                    style={styles.draftEntry}
                  >
                    <Text style={{ color: palette.accent }}>
                      {filtering ? 'Clear filters' : 'Browse Latest'}
                    </Text>
                  </Pressable>
                )}
              </View>
            ) : (
              listItems.map((item, idx) => {
                return (
                  <Pressable
                    key={item.id}
                    onPress={() => setOpenArticle(item)}
                    accessibilityRole="button"
                    style={({ pressed }) => [
                      styles.feedRow,
                      idx < listItems.length - 1 && {
                        borderBottomWidth: 1,
                        borderBottomColor: palette.rule,
                      },
                      pressed && { opacity: 0.75 },
                    ]}
                  >
                    <FeedIllustration
                      image={resolveFeedImage(item.topic, item.imageId)}
                    />

                    <View style={styles.feedCenter}>
                      <View style={styles.byRow}>
                        <ProviderMark providerId={item.providerId} size={17} />
                        <Text
                          style={[styles.byText, { color: palette.dim }]}
                          numberOfLines={1}
                        >
                          {item.providerName} · {item.timeLabel}
                        </Text>
                      </View>
                      <Text
                        style={[styles.feedTitle, { color: palette.ink }]}
                        numberOfLines={2}
                      >
                        {item.title}
                      </Text>
                    </View>
                  </Pressable>
                );
              })
            ))}

          {!demo && load === 'ready' && (
            <Pressable
              accessibilityRole="button"
              onPress={refreshStories}
              style={styles.draftEntry}
            >
              <Text style={[styles.filterLabel, { color: palette.accent }]}>
                Refresh stories
              </Text>
            </Pressable>
          )}
          <View style={[styles.localFoot, { borderTopColor: palette.rule }]}>
            <InfoIcon color={palette.dim} size={15} />
            <Text style={[styles.localFootText, { color: palette.dim }]}>
              {demo
                ? 'Example articles and offers stored locally for guest preview.'
                : 'Selected by LibreMiles editors. Wallet matches and searches stay on this device.'}
            </Text>
          </View>
        </ScrollView>
      </Animated.View>
    </View>
  );
}

export function ReaderArticle({
  story: openArticle,
  demo = false,
  preview = false,
  onBack: closeArticle,
  refreshControl,
  refreshFailed,
}: {
  story: DisplayStory;
  demo?: boolean;
  preview?: boolean;
  onBack: () => void;
  refreshControl?: React.ReactElement;
  refreshFailed?: boolean;
}) {
  const { palette, exitGuestToSignIn } = useWallet();
  const insets = useSafeAreaInsets();
  const swipeBack = useSwipeBack(true, closeArticle);
  const [linkFailed, setLinkFailed] = useState(false);
  const articleContent = (
    <ScrollView
      style={[styles.container, { backgroundColor: palette.surface }]}
      contentContainerStyle={{
        paddingBottom: floatingTabBarClearance(insets.bottom),
      }}
      refreshControl={refreshControl}
      showsVerticalScrollIndicator={false}
    >
      <View
        style={[
          styles.articleHero,
          { minHeight: 336 + insets.top, paddingTop: insets.top },
        ]}
      >
        <Image
          source={WING_HERO_IMAGE}
          style={styles.heroImage}
          resizeMode="cover"
        />
        <LinearGradient
          colors={[
            'rgba(3,22,40,0.72)',
            'rgba(4,22,43,0.45)',
            'rgba(4,19,37,0.96)',
          ]}
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.articleTopBar}>
          <Pressable
            onPress={closeArticle}
            accessibilityRole="button"
            style={styles.articleBack}
          >
            <ChevronLeftIcon color="#FFFFFF" size={20} />
            <Text style={styles.articleBackText}>
              {preview ? 'Review' : 'Feed'}
            </Text>
            <View style={styles.demoTag}>
              <Text style={styles.demoTagText}>
                {preview ? 'PRIVATE PREVIEW' : demo ? 'GUEST DEMO' : 'CURATED'}
              </Text>
            </View>
          </Pressable>

          {demo && (
            <Pressable
              onPress={exitGuestToSignIn}
              accessibilityRole="button"
              accessibilityLabel="Sign in"
              style={styles.guestSignInTopBtn}
            >
              <Text style={styles.guestSignInTopText}>Sign in</Text>
            </Pressable>
          )}
        </View>

        <View style={styles.featureBlock}>
          <View style={styles.tagRow}>
            <View style={styles.tagLine} />
            <Text style={styles.tagLabel}>{openArticle.tag.toUpperCase()}</Text>
          </View>
          <Text style={styles.articleTitle}>{openArticle.title}</Text>
          <View style={styles.metaRow}>
            <ProviderMark providerId={openArticle.providerId} size={20} />
            <Text style={styles.metaBold}>{openArticle.providerName}</Text>
            <Text style={styles.metaDot}>·</Text>
            <Text style={styles.metaText}>{openArticle.timeLabel}</Text>
          </View>
        </View>
      </View>

      <View style={[styles.sheet, { backgroundColor: palette.surface }]}>
        {refreshFailed && (
          <Text
            accessibilityLiveRegion="polite"
            style={[styles.articleBody, { color: palette.warning }]}
          >
            Couldn’t refresh this story. Pull down to try again.
          </Text>
        )}
        <Text style={[styles.articleIntro, { color: palette.ink }]}>
          {openArticle.summary}
        </Text>

        {openArticle.transferNote && (
          <View style={[styles.calcBox, { backgroundColor: palette.tint }]}>
            <Text style={[styles.calcTitle, { color: palette.accent }]}>
              {openArticle.transferNote}
            </Text>
            <Text style={[styles.calcSub, { color: palette.accent }]}>
              Local example illustration
            </Text>
          </View>
        )}

        {openArticle.body.map((paragraph, idx) => (
          <Text key={idx} style={[styles.articleBody, { color: palette.dim }]}>
            {paragraph}
          </Text>
        ))}

        {openArticle.curated && (
          <View
            style={[styles.calcBox, { backgroundColor: palette.surfaceSoft }]}
          >
            {openArticle.curated.deadline && (
              <Text style={[styles.calcTitle, { color: palette.ink }]}>
                {openArticle.curated.deadline}
              </Text>
            )}
            <Text style={[styles.byText, { color: palette.dim }]}>
              {openArticle.curated.sourceVerifiedAt
                ? `Official source · verified ${new Date(openArticle.curated.sourceVerifiedAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}`
                : 'Official source · awaiting verification'}
            </Text>
            <Pressable
              accessibilityRole="link"
              style={styles.draftEntry}
              onPress={() => {
                setLinkFailed(false);
                void Linking.openURL(openArticle.curated!.sourceUrl).catch(() =>
                  setLinkFailed(true),
                );
              }}
            >
              <Text style={[styles.calcTitle, { color: palette.accent }]}>
                {openArticle.curated.sourceName} ↗
              </Text>
              <Text style={[styles.byText, { color: palette.dim }]}>
                {openArticle.curated.sourceUrl}
              </Text>
            </Pressable>
            {linkFailed && (
              <Text style={{ color: palette.warning }}>
                Couldn’t open the source link. Try again.
              </Text>
            )}
          </View>
        )}
        <View style={[styles.localFoot, { borderTopColor: palette.rule }]}>
          <InfoIcon color={palette.dim} size={15} />
          <Text style={[styles.localFootText, { color: palette.dim }]}>
            {demo
              ? 'Local example article bundled in LibreMiles. No external feed service is used.'
              : preview
                ? 'Private draft. Nothing appears in Latest until an editor approves this revision.'
                : 'Published after editorial review.'}
          </Text>
        </View>
      </View>
    </ScrollView>
  );
  return (
    <View style={styles.container} {...swipeBack}>
      {articleContent}
    </View>
  );
}

/** Locally drawn SVG scenes. No network image URLs, stock art or user data. */
export function FeedIllustration({ image }: { image: FeedImage }) {
  return (
    <View
      accessible={false}
      style={[styles.thumb, { backgroundColor: image.color }]}
    >
      <Svg viewBox="0 0 80 80" width="100%" height="100%">
        <Circle cx="62" cy="17" r="12" fill="#FFFFFF" opacity="0.22" />
        <Path
          d="M0 64 Q20 50 38 58 T80 52 V80 H0Z"
          fill="#FFFFFF"
          opacity="0.14"
        />
        <Path
          d="M0 71 Q18 65 39 69 T80 65 V80 H0Z"
          fill="#091E32"
          opacity="0.18"
        />
        <Path
          d="M7 17q5-6 11 0h5M44 9q4-4 9 0h4"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="2"
          opacity="0.28"
        />
        {image.glyph === 'plane' && (
          <Path
            d="M10 47L34 40 20 20l7-2 21 19 16-4c5-1 8 2 4 5l-19 9-8 19-5 1 2-18-15 4-6 7-4 1 2-10z"
            fill="#F4FBFA"
          />
        )}
        {image.glyph === 'arrows' && (
          <>
            <Rect
              x="12"
              y="17"
              width="48"
              height="29"
              rx="5"
              fill="#D5F2E8"
              opacity="0.9"
            />
            <Path
              d="M19 25h28m-5-5 6 5-6 5M60 49H30m5-5-6 5 6 5"
              stroke="#FFFFFF"
              strokeWidth="4"
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        )}
        {image.glyph === 'hotel' && (
          <>
            <Path d="M12 68V29L40 12l28 17v39Z" fill="#F8E8D8" />
            <Path
              d="M23 33h9v9h-9zm19 0h9v9h-9zM23 48h9v9h-9zm19 0h9v20h-9z"
              fill="#A45A43"
            />
          </>
        )}
        {image.glyph === 'bed' && (
          <>
            <Rect x="13" y="36" width="54" height="23" rx="4" fill="#F3E9D6" />
            <Rect x="18" y="30" width="20" height="12" rx="4" fill="#FFFFFF" />
            <Path
              d="M13 58v9m54-9v9M13 44h54"
              stroke="#FFFFFF"
              strokeWidth="4"
            />
          </>
        )}
        {image.glyph === 'card' && (
          <>
            <Rect x="10" y="23" width="60" height="38" rx="7" fill="#F0D7AA" />
            <Path d="M10 34h60" stroke="#61324F" strokeWidth="7" />
            <Rect x="18" y="45" width="13" height="9" rx="2" fill="#B28246" />
          </>
        )}
        {image.glyph === 'lounge' && (
          <>
            <Path
              d="M17 47V29h12v13h22V29h12v18H17zm4 2v16m38-16v16"
              fill="#F6E4D6"
              stroke="#F6E4D6"
              strokeWidth="5"
              strokeLinejoin="round"
            />
            <Circle cx="40" cy="20" r="7" fill="#D2EBE7" />
          </>
        )}
        {image.glyph === 'book' && (
          <>
            <Path
              d="M12 19q17-4 28 4 11-8 28-4v42q-17-4-28 4-11-8-28-4z"
              fill="#E8F5ED"
            />
            <Path
              d="M40 23v42M18 30h15m14 0h15M18 39h15m14 0h15"
              stroke="#4F8080"
              strokeWidth="2"
              fill="none"
            />
          </>
        )}
        {image.glyph === 'route' && (
          <>
            <Path
              d="M17 58 Q38 54 35 37 T62 19"
              stroke="#BCEFDA"
              strokeWidth="3"
              strokeDasharray="4 3"
              fill="none"
            />
            <Circle cx="17" cy="58" r="6" fill="#FFFFFF" />
            <Circle cx="62" cy="19" r="6" fill="#FFFFFF" />
            <Path
              d="M50 54l8-3-4-7 3-1 7 6 5-1 1 3-6 3-3 6-2 1v-5l-4 1-2 2h-2z"
              fill="#FFFFFF"
            />
          </>
        )}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  feedSheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: 25,
    borderTopRightRadius: 25,
    overflow: 'hidden',
  },
  grabberTarget: {
    height: 44,
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingTop: 11,
  },
  grabber: { width: 38, height: 4.5, borderRadius: 4, opacity: 0.36 },
  feedToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    gap: 8,
  },
  feedToolbarAtLargeType: {
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: 0,
  },
  toolbarTitle: { flex: 1, minWidth: 0 },
  toolbarTitleAtLargeType: { flex: 0 },
  filterButton: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 5,
  },
  filterButtonAtLargeType: { alignSelf: 'flex-end', maxWidth: '100%' },
  filterLabelAtLargeType: { flexShrink: 1 },
  filterLabel: {
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
    fontSize: 14,
  },
  feedList: { paddingHorizontal: 20, paddingBottom: 24 },
  appliedFilters: { marginTop: 4, marginBottom: 8 },
  draftEntry: { minHeight: 44, justifyContent: 'center' },
  filterTopics: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 7,
    marginTop: -6,
    paddingBottom: 4,
  },
  filterTopic: {
    minWidth: 44,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  filterTopicAtLargeType: { maxWidth: '100%' },
  topicPill: {
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 6,
    minHeight: 28,
    justifyContent: 'center',
  },
  filterTopicLabel: {
    fontSize: 12.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  clearSearch: {
    width: 44,
    minHeight: 44,
    marginRight: -10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
    marginBottom: 12,
  },
  categoryChip: {
    paddingHorizontal: 12,
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: 22,
  },
  imageOption: {
    padding: 5,
    borderWidth: 2,
    borderRadius: 18,
    alignItems: 'center',
  },
  hero: {
    position: 'relative',
    justifyContent: 'space-between',
    paddingBottom: 46,
    overflow: 'hidden',
  },
  articleHero: {
    position: 'relative',
    justifyContent: 'space-between',
    paddingBottom: 44,
    overflow: 'hidden',
  },
  heroImage: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
  },
  demoTag: {
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.44)',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  demoTagText: {
    color: '#FFFFFF',
    fontSize: 9.5,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  tools: {
    flexDirection: 'row',
    gap: 2,
  },
  iconBtn: {
    width: 38,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subTabs: {
    flexDirection: 'row',
    gap: 22,
    marginTop: 6,
    paddingHorizontal: 20,
  },
  subTabBtn: {
    paddingVertical: 8,
    position: 'relative',
  },
  subTabText: {
    color: '#E1EDF6',
    fontSize: 15,
    fontFamily: FONT_FAMILY.medium,
    fontWeight: '600',
  },
  subTabActive: {
    color: '#FFFFFF',
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
  },
  subTabBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 3,
    borderRadius: 3,
    backgroundColor: '#A4FFDA',
  },
  featureBlock: {
    gap: 8,
    paddingHorizontal: 20,
  },
  tagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  tagLine: {
    width: 18,
    height: 2,
    backgroundColor: '#A4FFDA',
  },
  tagLabel: {
    color: '#A4FFDA',
    fontSize: 11,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: 1.2,
  },
  featureTitle: {
    color: '#FFFFFF',
    fontSize: 28,
    lineHeight: 31,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -1.1,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginTop: 2,
  },
  metaBold: {
    color: '#FFFFFF',
    fontSize: 13,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  metaDot: {
    color: '#DCE8F3',
  },
  metaText: {
    color: '#DCE8F3',
    fontSize: 13,
  },
  sheet: {
    marginTop: -24,
    borderTopLeftRadius: 25,
    borderTopRightRadius: 25,
    paddingHorizontal: 20,
    paddingTop: 22,
  },
  searchBox: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  searchInput: {
    flex: 1,
    minHeight: 42,
    fontFamily: FONT_FAMILY.medium,
    fontSize: 14,
  },
  sectionTitle: {
    fontSize: 21,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.7,
  },
  feedRow: {
    paddingVertical: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
  },
  thumb: {
    width: 72,
    height: 72,
    borderRadius: 15,
    overflow: 'hidden',
    position: 'relative',
  },
  miniCard: {
    position: 'absolute',
    width: 90,
    height: 56,
    borderRadius: 8,
    left: -6,
    top: 16,
    transform: [{ rotate: '-16deg' }],
    padding: 8,
    justifyContent: 'space-between',
  },
  miniCardText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.9,
  },
  miniChip: {
    width: 14,
    height: 10,
    borderRadius: 2,
    backgroundColor: '#F3D28B',
  },
  routeThumbInner: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  routeThumbCode: {
    color: '#9AF5D4',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
  },
  routeThumbLine: {
    width: 26,
    height: 1.5,
    backgroundColor: '#FFFFFF',
    opacity: 0.7,
  },
  feedCenter: {
    flex: 1,
    minWidth: 0,
    gap: 5,
  },
  byRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  byText: {
    fontSize: 12,
    fontFamily: FONT_FAMILY.medium,
    flexShrink: 1,
  },
  feedTitle: {
    fontSize: 16,
    lineHeight: 21,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.35,
  },
  bookmarkBtn: {
    width: 34,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBox: {
    paddingVertical: 24,
  },
  emptyText: {
    fontSize: 14,
  },
  localFoot: {
    marginTop: 12,
    paddingTop: 14,
    borderTopWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  localFootText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
  },
  articleTopBar: {
    height: 60,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  articleBack: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 44,
  },
  articleBackText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  articleTitle: {
    color: '#FFFFFF',
    fontSize: 28,
    lineHeight: 32,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -1.1,
  },
  articleIntro: {
    fontSize: 17,
    lineHeight: 25,
    fontFamily: FONT_FAMILY.medium,
    letterSpacing: -0.3,
  },
  calcBox: {
    borderRadius: 16,
    padding: 15,
    marginTop: 16,
    gap: 3,
  },
  calcTitle: {
    fontSize: 15.5,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
  },
  calcSub: {
    fontSize: 12,
  },
  articleBody: {
    fontSize: 15,
    lineHeight: 23,
    marginTop: 14,
  },
  guestSignInTopBtn: {
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginLeft: 4,
  },
  guestSignInTopText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
});
