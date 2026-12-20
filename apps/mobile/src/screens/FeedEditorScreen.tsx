import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ContinuousHeader } from '../components/ContinuousHeader';
import { Draft, DraftInput, feedFlags, ReadStory, slug } from '../data/curatedFeed';
import { liveConnection } from '../data/feedConnection';
import { FEED_CATEGORIES, imageChoices, resolveFeedImage } from '../data/feedCatalog';
import { POPULAR_PROVIDERS } from '../data/providers';
import { useWallet } from '../state/WalletContext';
import { asReaderStory, FeedIllustration, ReaderArticle } from './FeedScreen';

type Page = 'queue' | 'create' | 'review' | 'preview' | 'published';
const emptyForm = (): DraftInput => ({
  key: '',
  title: '',
  summary: '',
  details: '',
  sourceName: '',
  sourceUrl: '',
  topic: 'guides',
  tags: [],
  providerIds: [],
  imageId: 'guide-book',
});

function Action({
  label,
  onPress,
  disabled = false,
  primary = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  primary?: boolean;
}) {
  const { palette: p } = useWallet();
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      accessibilityState={{ disabled }}
      onPress={onPress}
      style={[
        s.action,
        { backgroundColor: primary ? p.accentButton : p.surfaceSoft, opacity: disabled ? 0.48 : 1 },
      ]}
    >
      <Text style={{ color: primary ? p.accentButtonText : p.accent, fontWeight: '700' }}>{label}</Text>
    </Pressable>
  );
}
function Field({
  label,
  value,
  onChange,
  limit,
  multi = false,
  url = false,
}: {
  label: string;
  value: string;
  onChange: (s: string) => void;
  limit: number;
  multi?: boolean;
  url?: boolean;
}) {
  const { palette: p } = useWallet();
  return (
    <View style={s.field}>
      <Text style={{ color: p.ink, fontWeight: '600' }}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        accessibilityLabel={label}
        multiline={multi}
        maxLength={limit}
        autoCapitalize={url ? 'none' : 'sentences'}
        autoCorrect={!url}
        keyboardType={url ? 'url' : 'default'}
        style={[
          s.input,
          {
            minHeight: multi ? 84 : 44,
            color: p.ink,
            backgroundColor: p.surfaceSoft,
            borderColor: p.border,
          },
        ]}
      />
    </View>
  );
}
function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const { palette: p } = useWallet();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[s.pill, { backgroundColor: selected ? p.tint : p.surfaceSoft }]}
    >
      <Text style={{ color: selected ? p.accent : p.dim }}>{label}</Text>
    </Pressable>
  );
}

/** Remounted on every identity change by Settings. The database rechecks role on every operation. */
export function FeedEditorScreen({ owner, onClose }: { owner: string; onClose: () => void }) {
  const { palette: p, authUser } = useWallet();
  const insets = useSafeAreaInsets();
  const [page, setPage] = useState<Page>('queue');
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [selected, setSelected] = useState<Draft | null>(null);
  const [published, setPublished] = useState<ReadStory | null>(null);
  const [form, setForm] = useState<DraftInput>(emptyForm);
  const [tags, setTags] = useState('');
  const [checked, setChecked] = useState(false);
  const [previewed, setPreviewed] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const lock = useRef(false);
  const alive = useRef(true);
  const list = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const allowed = feedFlags().editor && authUser?.id === owner;
  const change = (key: keyof DraftInput, value: DraftInput[keyof DraftInput]) =>
    setForm((prev) => ({ ...prev, [key]: value }));
  const reload = async () => {
    const rows = await liveConnection(owner).drafts();
    if (alive.current) {
      setDrafts(rows);
      setLoaded(true);
    }
  };
  async function run(fn: () => Promise<void>) {
    if (!allowed || lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage('');
    try {
      await fn();
    } catch (e) {
      if (alive.current)
        setMessage(e instanceof Error ? e.message : 'The feed request failed. Retry when connected.');
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
    }
  }
  useEffect(() => {
    alive.current = true;
    void run(reload);
    return () => {
      alive.current = false;
    };
  }, []); // owner-bound mount; Settings unmounts on sign-out or owner switch
  useEffect(() => {
    list.current?.scrollTo({ y: 0, animated: false });
  }, [page]);
  const review = (d: Draft) => {
    setSelected(d);
    setChecked(false);
    setPreviewed(false);
    setMessage('');
    setPage('review');
  };
  const queue = () => {
    setSelected(null);
    setPublished(null);
    setPage('queue');
    setLoaded(false);
    setDrafts([]);
    void run(reload);
  };
  const back = () => {
    if (busy) return;
    if (page === 'queue') onClose();
    else if (page === 'preview') setPage('review');
    else queue();
  };
  const create = () =>
    void run(async () => {
      const d = await liveConnection(owner).create({
        ...form,
        key: form.key.trim() || slug(form.title).slice(0, 120).replace(/-$/, ''),
        tags: [...new Set(tags.split(',').map(slug).filter(Boolean))],
      });
      if (alive.current) {
        setForm(emptyForm());
        setTags('');
        review(d);
      }
    });
  const approve = () =>
    void run(async () => {
      if (!selected || !previewed || !checked) return;
      const item = await liveConnection(owner).approve(selected, checked);
      if (alive.current) {
        setSelected(null);
        setChecked(false);
        setPublished(item);
        setPage('published');
      }
    });
  if (!allowed) return null;
  if (page === 'preview' && selected)
    return (
      <ReaderArticle
        story={asReaderStory(selected)}
        preview
        onBack={() => {
          setPreviewed(true);
          setPage('review');
        }}
      />
    );
  const heading = {
    queue: 'Review queue',
    create: 'New draft',
    review: 'Review draft',
    preview: 'Reader preview',
    published: 'Story published',
  }[page];
  return (
    <ScrollView
      ref={list}
      keyboardShouldPersistTaps="handled"
      style={{ flex: 1, backgroundColor: p.bg }}
      contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
    >
      <ContinuousHeader
        topInset={insets.top}
        title={heading}
        subtitle="Editorial workspace"
        backLabel={page === 'queue' ? 'Settings' : 'Queue'}
        onBack={back}
        compactBottom
      />
      <View style={[s.panel, { backgroundColor: p.surface, borderColor: p.border }]}>
        <Text style={[s.eyebrow, { color: p.accent }]}>
          EDITOR ONLY · {page === 'published' ? 'PUBLISHED' : 'PRIVATE WORKSPACE'}
        </Text>
        {message !== '' && (
          <Text accessibilityRole="alert" style={{ color: p.warning }}>
            {message}
          </Text>
        )}
        {page === 'queue' && (
          <>
            <Text style={[s.heading, { color: p.ink }]}>Awaiting review</Text>
            <Text style={{ color: p.dim }}>
              Check the source and the reader preview before publishing a story.
            </Text>
            {busy ? (
              <Text style={{ color: p.dim }}>Loading drafts…</Text>
            ) : loaded && drafts.length === 0 ? (
              <Text style={{ color: p.dim }}>The queue is clear.</Text>
            ) : null}
            {drafts.map((d) => (
              <Pressable
                key={d.id}
                accessibilityRole="button"
                disabled={busy}
                onPress={() => review(d)}
                style={[s.row, { borderColor: p.rule }]}
              >
                <FeedIllustration image={resolveFeedImage(d.topic, d.imageId ?? undefined)} />
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={{ color: p.dim }}>
                    {d.topic} · Revision {d.revision}
                  </Text>
                  <Text style={{ color: p.ink, fontWeight: '700' }}>{d.title}</Text>
                </View>
              </Pressable>
            ))}
            <Action
              label="New source-linked draft"
              disabled={busy}
              primary
              onPress={() => {
                setMessage('');
                setPage('create');
              }}
            />
            <Action label="Refresh queue" disabled={busy} onPress={queue} />
          </>
        )}
        {page === 'create' && (
          <>
            <Text style={[s.heading, { color: p.ink }]}>Start with the source</Text>
            <Text style={{ color: p.dim }}>
              Write an original brief. Saving a draft does not publish it.
            </Text>
            <Field
              label="Official source name"
              value={form.sourceName}
              onChange={(v) => change('sourceName', v)}
              limit={120}
            />
            <Field
              label="Official HTTPS source link"
              value={form.sourceUrl}
              onChange={(v) => change('sourceUrl', v)}
              limit={2048}
              url
            />
            <Field
              label="Headline"
              value={form.title}
              onChange={(v) => change('title', v)}
              limit={160}
            />
            <Field
              label="Story key (optional; defaults to headline)"
              value={form.key}
              onChange={(v) => change('key', v)}
              limit={120}
              url
            />
            <Field
              label="Brief"
              value={form.summary}
              onChange={(v) => change('summary', v)}
              limit={600}
              multi
            />
            <Field
              label="Article details (optional)"
              value={form.details}
              onChange={(v) => change('details', v)}
              limit={6000}
              multi
            />
            <Text style={{ color: p.ink, fontWeight: '600' }}>Topic</Text>
            <View style={s.wrap}>
              {FEED_CATEGORIES.map((topic) => (
                <Chip
                  key={topic}
                  label={topic}
                  selected={form.topic === topic}
                  onPress={() => setForm((v) => ({ ...v, topic, imageId: resolveFeedImage(topic).id }))}
                />
              ))}
            </View>
            <Text style={{ color: p.ink, fontWeight: '600' }}>Thumbnail</Text>
            <View style={s.wrap}>
              {imageChoices(form.topic).map((image) => (
                <Pressable
                  key={image.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: form.imageId === image.id }}
                  onPress={() => change('imageId', image.id)}
                  style={[s.art, { borderColor: form.imageId === image.id ? p.accent : p.border }]}
                >
                  <FeedIllustration image={image} />
                  <Text style={{ color: p.ink }}>{image.label}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={{ color: p.ink, fontWeight: '600' }}>Related wallet programs (choose 1–8)</Text>
            <View style={s.wrap}>
              {POPULAR_PROVIDERS.map((program) => (
                <Chip
                  key={program.id}
                  label={program.programName}
                  selected={form.providerIds.includes(program.id)}
                  onPress={() =>
                    setForm((v) => ({
                      ...v,
                      providerIds: v.providerIds.includes(program.id)
                        ? v.providerIds.filter((x) => x !== program.id)
                        : [...v.providerIds, program.id],
                    }))
                  }
                />
              ))}
            </View>
            <Field label="Tags (comma-separated)" value={tags} onChange={setTags} limit={300} />
            <Action
              label={busy ? 'Saving…' : 'Save private draft'}
              primary
              disabled={busy}
              onPress={create}
            />
          </>
        )}
        {page === 'review' && selected && (
          <>
            <Text style={{ color: p.dim }}>Draft · Revision {selected.revision}</Text>
            <Text style={[s.heading, { color: p.ink }]}>{selected.title}</Text>
            <Text style={{ color: p.dim }}>{selected.summary}</Text>
            <Text style={{ color: p.dim }}>Source: {selected.sourceName}</Text>
            <Text selectable style={{ color: p.dim }}>
              {selected.sourceUrl}
            </Text>
            <Action label="Open reader preview" disabled={busy} onPress={() => setPage('preview')} />
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked, disabled: busy }}
              disabled={busy}
              onPress={() => setChecked((v) => !v)}
              style={[s.confirm, { backgroundColor: checked ? p.tint : p.surfaceSoft }]}
            >
              <Text style={{ color: p.ink }}>
                {checked ? '☑' : '☐'} I checked the official source and verified this revision.
              </Text>
            </Pressable>
            {!previewed && (
              <Text style={{ color: p.dim }}>
                Open the reader preview and return here before publishing.
              </Text>
            )}
            <Action
              primary
              label={'Approve and publish revision ' + selected.revision}
              disabled={busy || !checked || !previewed}
              onPress={approve}
            />
            <Action label="Return to queue without publishing" disabled={busy} onPress={queue} />
          </>
        )}
        {page === 'published' && published && (
          <>
            <Text style={[s.heading, { color: p.ink }]}>{published.title}</Text>
            <Text style={{ color: p.dim }}>
              This story is now in Latest. Readers with a matching program will also see it in For You.
            </Text>
            <Action label="Back to review queue" onPress={queue} />
          </>
        )}
      </View>
    </ScrollView>
  );
}
const s = StyleSheet.create({
  panel: {
    padding: 18,
    borderRadius: 20,
    borderWidth: 1,
    gap: 14,
    marginHorizontal: 16,
    marginTop: -18,
  },
  eyebrow: { fontWeight: '700', fontSize: 11, letterSpacing: 1 },
  heading: { fontWeight: '700', fontSize: 22, letterSpacing: -0.5 },
  field: { gap: 6 },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    textAlignVertical: 'top',
  },
  wrap: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  pill: { minHeight: 44, paddingHorizontal: 12, borderRadius: 18, justifyContent: 'center' },
  art: { borderWidth: 2, borderRadius: 16, padding: 5, alignItems: 'center' },
  action: {
    minHeight: 46,
    paddingHorizontal: 15,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: {
    flexDirection: 'row',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    alignItems: 'center',
  },
  confirm: { minHeight: 48, padding: 12, borderRadius: 12, justifyContent: 'center' },
});
