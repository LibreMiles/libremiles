import React, { useCallback, useMemo, useState } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import { BRAND_HEADER_ICON, WING_HERO_IMAGE } from '../data/assets';
import { FEED_ITEMS } from '../data/fixtures';
import { ContinuousHeader } from '../components/ContinuousHeader';
import { HeaderProfileButton } from '../components/HeaderProfileButton';
import {
  BellIcon,
  ChevronLeftIcon,
  InfoIcon,
  SearchIcon,
} from '../components/Icons';
import { ProviderMark } from '../components/ProviderMark';
import { useSwipeBack } from '../components/useSwipeBack';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';
import { FeedItem } from '../types/wallet';

export function FeedScreen() {
  const insets = useSafeAreaInsets();
  const { palette, isGuestMode, exitGuestToSignIn, setModal, setActiveTab } = useWallet();

  const [subTab, setSubTab] = useState<'for-you' | 'latest'>('latest');
  const [showSearch, setShowSearch] = useState(false);
  const [query, setQuery] = useState('');
  const [openArticle, setOpenArticle] = useState<FeedItem | null>(null);
  const closeArticle = useCallback(() => setOpenArticle(null), []);
  const swipeBack = useSwipeBack(isGuestMode && openArticle !== null, closeArticle);

  const featured = FEED_ITEMS[0]!;

  const listItems = useMemo(() => {
    if (!isGuestMode) return [];
    const base = FEED_ITEMS.slice(1);
    return base.filter((item) => {
      if (subTab === 'for-you' && item.category !== 'for-you') {
        return item.providerId === 'singapore-airlines' || item.providerId === 'hdfc';
      }
      if (query.trim()) {
        const q = query.trim().toLowerCase();
        return (
          item.title.toLowerCase().includes(q) ||
          item.providerName.toLowerCase().includes(q) ||
          item.tag.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [isGuestMode, query, subTab]);

  if (!isGuestMode) {
    return (
      <ScrollView
        style={[styles.container, { backgroundColor: palette.bg }]}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <ContinuousHeader
          topInset={insets.top}
          title="Feed"
          subtitle="Live partner updates are not connected yet"
          showAdd
          onAddPress={() => setModal({ type: 'add' })}
          compactBottom
        />

        <View style={styles.personalBody}>
          <View
            style={[
              styles.personalCard,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <View style={styles.personalCardHead}>
              <InfoIcon color={palette.accent} size={18} />
              <Text style={[styles.personalCardTitle, { color: palette.ink }]}>
                No live feed connected
              </Text>
            </View>
            <Text style={[styles.personalCardBody, { color: palette.dim }]}>
              Your signed-in personal wallet does not show sample stories or simulated route guides.
              Track your real balances in Wallet and upcoming dates in Expiries.
            </Text>
            <View style={styles.personalActionsRow}>
              <Pressable
                onPress={() => setActiveTab('expiries')}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.personalBtn,
                  { backgroundColor: palette.tint },
                  pressed && { opacity: 0.84 },
                ]}
              >
                <Text style={[styles.personalBtnText, { color: palette.accent }]}>
                  View expiries
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setModal({ type: 'add' })}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.personalBtn,
                  { backgroundColor: palette.accentButton },
                  pressed && { opacity: 0.88 },
                ]}
              >
                <Text style={[styles.personalBtnText, { color: palette.accentButtonText }]}>
                  Add account
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </ScrollView>
    );
  }

  if (openArticle) {
    const articleContent = (
      <ScrollView
        style={[styles.container, { backgroundColor: palette.surface }]}
        contentContainerStyle={{ paddingBottom: 32 }}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.articleHero, { height: 336 + insets.top, paddingTop: insets.top }]}>
          <Image
            source={WING_HERO_IMAGE}
            style={styles.heroImage}
            resizeMode="cover"
          />
          <LinearGradient
            colors={['rgba(3,22,40,0.72)', 'rgba(4,22,43,0.45)', 'rgba(4,19,37,0.96)']}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.articleTopBar}>
            <Pressable
              onPress={closeArticle}
              accessibilityRole="button"
              style={styles.articleBack}
            >
              <ChevronLeftIcon color="#FFFFFF" size={20} />
              <Text style={styles.articleBackText}>Feed</Text>
              <View style={styles.demoTag}>
                <Text style={styles.demoTagText}>GUEST DEMO</Text>
              </View>
            </Pressable>

            <Pressable
              onPress={exitGuestToSignIn}
              accessibilityRole="button"
              accessibilityLabel="Sign in"
              style={styles.guestSignInTopBtn}
            >
              <Text style={styles.guestSignInTopText}>Sign in</Text>
            </Pressable>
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

          <View style={[styles.localFoot, { borderTopColor: palette.rule }]}>
            <InfoIcon color={palette.dim} size={15} />
            <Text style={[styles.localFootText, { color: palette.dim }]}>
              Local example article bundled in LibreMiles. No external feed service is used.
            </Text>
          </View>
        </View>
      </ScrollView>
    );
    return <View style={styles.container} {...swipeBack}>{articleContent}</View>;
  }

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: palette.surface }]}
      contentContainerStyle={styles.scrollContent}
      showsVerticalScrollIndicator={false}
    >
      {/* Featured Wing Hero */}
      <View style={[styles.hero, { height: 390 + insets.top, paddingTop: insets.top }]}>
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
          <View style={styles.header}>
            <View style={styles.brandRow}>
              <Image source={BRAND_HEADER_ICON} style={styles.logo} resizeMode="contain" />
              <Text style={styles.brandText}>LibreMiles</Text>
              <View style={styles.demoTag}>
                <Text style={styles.demoTagText}>GUEST DEMO</Text>
              </View>
            </View>

            <View style={styles.tools}>
              <Pressable
                onPress={() => setShowSearch((s) => !s)}
                accessibilityRole="button"
                accessibilityLabel="Search feed"
                style={styles.iconBtn}
              >
                <SearchIcon color={showSearch ? '#A4FFDA' : '#FFFFFF'} size={19} />
              </Pressable>
              <Pressable
                onPress={() => setActiveTab('expiries')}
                accessibilityRole="button"
                accessibilityLabel="Expiry alerts"
                style={styles.iconBtn}
              >
                <BellIcon color="#FFFFFF" size={19} />
              </Pressable>
              <HeaderProfileButton />
            </View>
          </View>

          <View style={styles.subTabs}>
            <Pressable onPress={() => setSubTab('for-you')} style={styles.subTabBtn}>
              <Text style={[styles.subTabText, subTab === 'for-you' && styles.subTabActive]}>
                For You
              </Text>
              {subTab === 'for-you' && <View style={styles.subTabBar} />}
            </Pressable>
            <Pressable onPress={() => setSubTab('latest')} style={styles.subTabBtn}>
              <Text style={[styles.subTabText, subTab === 'latest' && styles.subTabActive]}>
                Latest
              </Text>
              {subTab === 'latest' && <View style={styles.subTabBar} />}
            </Pressable>
          </View>
        </View>

        <Pressable
          onPress={() => setOpenArticle(featured)}
          accessibilityRole="button"
          style={styles.featureBlock}
        >
          <View style={styles.tagRow}>
            <View style={styles.tagLine} />
            <Text style={styles.tagLabel}>{featured.tag.toUpperCase()}</Text>
          </View>
          <Text style={styles.featureTitle}>{featured.title}</Text>
          <View style={styles.metaRow}>
            <ProviderMark providerId={featured.providerId} size={20} />
            <Text style={styles.metaBold}>{featured.providerName}</Text>
            <Text style={styles.metaDot}>·</Text>
            <Text style={styles.metaText}>{featured.timeLabel}</Text>
          </View>
        </Pressable>
      </View>

      {/* Bottom Sheet Feed List */}
      <View style={[styles.sheet, { backgroundColor: palette.surface }]}>
        {showSearch && (
          <View
            style={[
              styles.searchBox,
              { backgroundColor: palette.surfaceSoft, borderColor: palette.rule },
            ]}
          >
            <SearchIcon color={palette.dim} size={17} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search local examples"
              placeholderTextColor={palette.dim}
              style={[styles.searchInput, { color: palette.ink }]}
            />
          </View>
        )}

        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: palette.ink }]}>
            {subTab === 'for-you' ? 'For your wallet' : 'Today'}
          </Text>
          <Text style={[styles.sectionDate, { color: palette.dim }]}>18 December</Text>
        </View>

        {listItems.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={[styles.emptyText, { color: palette.dim }]}>
              No feed items match the current filter.
            </Text>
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
                <FeedThumb item={item} />

                <View style={styles.feedCenter}>
                  <View style={styles.byRow}>
                    <ProviderMark providerId={item.providerId} size={17} />
                    <Text style={[styles.byText, { color: palette.dim }]} numberOfLines={1}>
                      {item.providerName} · {item.timeLabel}
                    </Text>
                  </View>
                  <Text style={[styles.feedTitle, { color: palette.ink }]} numberOfLines={2}>
                    {item.title}
                  </Text>
                </View>
              </Pressable>
            );
          })
        )}

        <View style={[styles.localFoot, { borderTopColor: palette.rule }]}>
          <InfoIcon color={palette.dim} size={15} />
          <Text style={[styles.localFootText, { color: palette.dim }]}>
            Example articles and offers stored locally for Milestone 1 preview.
          </Text>
        </View>
      </View>
    </ScrollView>
  );
}

function FeedThumb({ item }: { item: FeedItem }) {
  if (item.artType === 'hotel') {
    return (
      <View style={[styles.thumb, { backgroundColor: '#CDE6EC' }]}>
        <Svg viewBox="0 0 80 80" width="100%" height="100%">
          <Circle fill="#FFF3D3" cx="18" cy="22" r="11" />
          <Path fill="#B5694B" d="M4 80V45L43 18V80" />
          <Path fill="#743E36" d="M43 18l29 16v46H43" />
          <Path fill="#FBD8AA" d="M13 44v7h4v-7ZM13 56v7h4v-7ZM13 68v7h4v-7ZM24 44v7h4v-7ZM24 56v7h4v-7ZM24 68v7h4v-7ZM35 44v7h4v-7ZM35 56v7h4v-7ZM35 68v7h4v-7ZM50 44v7h4v-7ZM50 56v7h4v-7ZM50 68v7h4v-7ZM61 44v7h4v-7ZM61 56v7h4v-7ZM61 68v7h4v-7Z" />
        </Svg>
      </View>
    );
  }

  if (item.artType === 'card-pink' || item.artType === 'card-blue') {
    const isPink = item.artType === 'card-pink';
    return (
      <LinearGradient
        colors={isPink ? ['#F4DEE7', '#C9899D'] : ['#B9E1ED', '#628EA8']}
        style={styles.thumb}
      >
        <LinearGradient
          colors={isPink ? ['#561331', '#C7416B'] : ['#0C2444', '#217A86']}
          style={styles.miniCard}
        >
          <Text style={styles.miniCardText}>{item.cardLabel}</Text>
          <View style={styles.miniChip} />
        </LinearGradient>
      </LinearGradient>
    );
  }

  return (
    <LinearGradient colors={['#234D73', '#071C34']} style={styles.thumb}>
      <View style={styles.routeThumbInner}>
        <Text style={styles.routeThumbCode}>BOM</Text>
        <View style={styles.routeThumbLine} />
        <Text style={styles.routeThumbCode}>SIN</Text>
      </View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 28,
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
  header: {
    height: 60,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  logo: {
    width: 34,
    height: 34,
  },
  brandText: {
    color: '#FFFFFF',
    fontSize: 19,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.9,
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
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginBottom: 14,
  },
  searchInput: {
    flex: 1,
    fontSize: 14.5,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  sectionTitle: {
    fontSize: 21,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.7,
  },
  sectionDate: {
    fontSize: 12.5,
    fontFamily: FONT_FAMILY.medium,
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
  personalBody: {
    paddingHorizontal: 18,
    marginTop: -20,
  },
  personalCard: {
    borderRadius: 21,
    borderWidth: 1,
    padding: 18,
    gap: 10,
  },
  personalCardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  personalCardTitle: {
    fontSize: 16.5,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.4,
  },
  personalCardBody: {
    fontSize: 13.5,
    lineHeight: 20,
  },
  personalActionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  personalBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  personalBtnText: {
    fontSize: 13.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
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
