import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAndroidBack } from '../components/useAndroidBack';
import { ContinuousHeader } from '../components/ContinuousHeader';
import {
  FloatingTabBar,
  floatingTabBarClearance,
} from '../components/BottomTabBar';
import { ClockIcon, FeedTabIcon, PlusIcon } from '../components/Icons';
import {
  DEADLINE_KINDS,
  type Draft,
  type DraftInput,
  EDITOR_PAGE_SIZE,
  type ReadStory,
  previewCorrection,
  slug,
} from '../data/curatedFeed';
import { liveConnection } from '../data/feedConnection';
import {
  FEED_CATEGORIES,
  imageChoices,
  resolveFeedImage,
} from '../data/feedCatalog';
import { POPULAR_PROVIDERS } from '../data/providers';
import { useWallet } from '../state/WalletContext';
import { asReaderStory, FeedIllustration, ReaderArticle } from './FeedScreen';
import { EditorStoryBrowser } from './EditorStoryBrowser';

type Page =
  | 'queue'
  | 'create'
  | 'edit'
  | 'review'
  | 'preview'
  | 'published'
  | 'live'
  | 'correction'
  | 'confirmCorrection'
  | 'correctionPreview'
  | 'corrected'
  | 'reject'
  | 'rejected';
const EDITOR_TABS = [
  { key: 'queue', label: 'Queue' },
  { key: 'create', label: 'New draft' },
  { key: 'live', label: 'Published' },
] as const;
type EditorTab = (typeof EDITOR_TABS)[number]['key'];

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
        {
          backgroundColor: primary ? p.accentButton : p.surfaceSoft,
          opacity: disabled ? 0.48 : 1,
        },
      ]}
    >
      <Text
        style={{
          color: primary ? p.accentButtonText : p.accent,
          fontWeight: '700',
        }}
      >
        {label}
      </Text>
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
function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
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

/** Remounted on every identity change by Profile. The database rechecks role on every operation. */
export function FeedEditorScreen({
  owner,
  onClose,
}: {
  owner: string;
  onClose: () => void;
}) {
  const { palette: p, authUser } = useWallet();
  const insets = useSafeAreaInsets();
  const [page, setPage] = useState<Page>('queue');
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [rejectionReason, setRejectionReason] = useState('');
  const [liveStories, setLiveStories] = useState<Draft[]>([]);
  const [liveOffset, setLiveOffset] = useState<number | null>(null);
  const [liveLoaded, setLiveLoaded] = useState(false);
  const [correction, setCorrection] = useState<{
    input: DraftInput;
    preview: ReadStory;
  } | null>(null);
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
  const newDraftBuffer = useRef<{ form: DraftInput; tags: string } | null>(
    null,
  );
  const allowed = authUser?.id === owner;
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
        setMessage(
          e instanceof Error
            ? e.message
            : 'The feed request failed. Retry when connected.',
        );
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
    }
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: Load once per mounted editor; changing owner remounts the editor.
  useEffect(() => {
    alive.current = true;
    void run(reload);
    return () => {
      alive.current = false;
    };
  }, []); // The Feed editor unmounts on sign-out and remounts when the owner changes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: Scroll to the top whenever pagination changes.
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
  const loadLive = (offset = 0) =>
    void run(async () => {
      const rows = await liveConnection(owner).editorPublished(offset);
      if (!alive.current) return;
      setLiveStories((current) =>
        offset === 0
          ? rows
          : [
              ...current,
              ...rows.filter(
                (row) => !current.some((visible) => visible.id === row.id),
              ),
            ],
      );
      setLiveOffset(
        rows.length === EDITOR_PAGE_SIZE ? offset + rows.length : null,
      );
      setLiveLoaded(true);
    });
  const openLive = () => {
    setSelected(null);
    setCorrection(null);
    setChecked(false);
    setPreviewed(false);
    setLiveStories([]);
    setLiveOffset(null);
    setLiveLoaded(false);
    setPage('live');
    loadLive();
  };
  const selectEditorTab = (tab: EditorTab) => {
    if (busy || page === tab) return;
    if (page === 'create') newDraftBuffer.current = { form, tags };
    if (tab === 'queue') queue();
    else if (tab === 'live') openLive();
    else {
      setMessage('');
      setForm(newDraftBuffer.current?.form ?? emptyForm());
      setTags(newDraftBuffer.current?.tags ?? '');
      setPage('create');
    }
  };
  const back = () => {
    if (busy) return;
    if (page === 'queue') onClose();
    else if (page === 'create') selectEditorTab('queue');
    else if (page === 'preview' || page === 'edit' || page === 'reject') {
      setMessage('');
      setPage('review');
    } else if (page === 'correctionPreview') setPage('confirmCorrection');
    else if (page === 'confirmCorrection') {
      setMessage('');
      setPage('correction');
    } else if (page === 'correction' || page === 'corrected') openLive();
    else queue();
  };
  const edit = (draft: Draft) => {
    setForm({
      key: draft.storyKey,
      title: draft.title,
      summary: draft.summary,
      details: draft.details ?? '',
      topic: draft.topic,
      tags: draft.tags,
      providerIds: draft.providerIds,
      imageId: draft.imageId ?? '',
      sourceName: draft.sourceName,
      sourceUrl: draft.sourceUrl,
      deadline: draft.draftDeadline,
    });
    setTags(draft.tags.join(', '));
    setMessage('');
    setPage(draft.publishedAt ? 'correction' : 'edit');
  };
  const openCorrection = (story: Draft) => {
    setSelected(story);
    setCorrection(null);
    edit(story);
  };
  const formInput = (): DraftInput => ({
    ...form,
    key: form.key.trim() || slug(form.title).slice(0, 120).replace(/-$/, ''),
    tags: [...new Set(tags.split(',').map(slug).filter(Boolean))],
  });
  const prepareCorrection = () => {
    if (!selected?.publishedAt) return;
    setMessage('');
    try {
      const input = formInput();
      setCorrection({ input, preview: previewCorrection(selected, input) });
      setChecked(false);
      setPreviewed(false);
      setPage('confirmCorrection');
    } catch (e) {
      setMessage(
        e instanceof Error ? e.message : 'Check the correction and try again.',
      );
    }
  };
  const publishCorrection = () =>
    void run(async () => {
      if (!selected || !correction || !checked || !previewed) return;
      const item = await liveConnection(owner).correct(
        selected,
        correction.input,
        checked,
      );
      if (!alive.current) return;
      setPublished(item);
      setSelected(null);
      setCorrection(null);
      setForm(emptyForm());
      setTags('');
      setPage('corrected');
    });
  const save = () =>
    void run(async () => {
      const input = formInput();
      const connection = liveConnection(owner);
      if (page === 'edit' && !selected) return;
      const d =
        page === 'edit' && selected
          ? await connection.revise(selected, input)
          : await connection.create(input);
      if (alive.current) {
        if (page === 'create') newDraftBuffer.current = null;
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
  const reject = () =>
    void run(async () => {
      if (!selected || selected.publishedAt) return;
      await liveConnection(owner).reject(selected, rejectionReason);
      if (!alive.current) return;
      setSelected(null);
      setRejectionReason('');
      setPage('rejected');
    });
  const returnFromPreview = () => {
    setPreviewed(true);
    setPage(page === 'correctionPreview' ? 'confirmCorrection' : 'review');
  };
  useAndroidBack(allowed, () => {
    if (busy || lock.current) return;
    if (page === 'live') onClose();
    else if (page === 'preview' || page === 'correctionPreview')
      returnFromPreview();
    else back();
  });
  if (!allowed) return null;
  if (page === 'correctionPreview' && correction)
    return (
      <ReaderArticle
        story={asReaderStory(correction.preview)}
        preview
        onBack={returnFromPreview}
      />
    );
  if (page === 'preview' && selected)
    return (
      <ReaderArticle
        story={asReaderStory(selected)}
        preview
        onBack={returnFromPreview}
      />
    );
  const heading = {
    queue: 'Review queue',
    create: 'New draft',
    edit: 'Edit draft',
    review: 'Review draft',
    preview: 'Reader preview',
    published: 'Story published',
    live: 'Published stories',
    correction: 'Edit published story',
    confirmCorrection: 'Review correction',
    correctionPreview: 'Reader preview',
    corrected: 'Correction published',
    reject: 'Reject draft',
    rejected: 'Draft rejected',
  }[page];
  const editorTab =
    page === 'queue' || page === 'create' || page === 'live' ? page : null;
  const content =
    page === 'queue' || page === 'live' ? (
      <EditorStoryBrowser
        key={page}
        mode={page}
        stories={page === 'queue' ? drafts : liveStories}
        busy={busy}
        loaded={page === 'queue' ? loaded : liveLoaded}
        error={message}
        onBack={onClose}
        onSelect={page === 'queue' ? review : openCorrection}
        onRefresh={page === 'queue' ? () => void run(reload) : () => loadLive()}
        onLoadOlder={
          page === 'live' && liveOffset !== null
            ? () => loadLive(liveOffset)
            : undefined
        }
      />
    ) : (
      <ScrollView
        ref={list}
        keyboardShouldPersistTaps="handled"
        style={{ flex: 1, backgroundColor: p.bg }}
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={{
          paddingBottom: editorTab
            ? floatingTabBarClearance(insets.bottom) + 10
            : insets.bottom + 24,
        }}
      >
        <ContinuousHeader
          topInset={insets.top}
          title={heading}
          subtitle="Editorial workspace"
          backLabel={
            page === 'correction' || page === 'corrected'
              ? 'Published stories'
              : page === 'confirmCorrection'
                ? 'Edit'
                : page === 'reject'
                  ? 'Review'
                  : 'Queue'
          }
          onBack={back}
          compactBottom
        />
        <View
          style={[
            s.panel,
            { backgroundColor: p.surface, borderColor: p.border },
          ]}
        >
          <Text style={[s.eyebrow, { color: p.accent }]}>
            EDITOR ONLY ·{' '}
            {page === 'published' || page === 'corrected'
              ? 'PUBLISHED'
              : 'PRIVATE WORKSPACE'}
          </Text>
          {message !== '' && (
            <Text accessibilityRole="alert" style={{ color: p.warning }}>
              {message}
            </Text>
          )}
          {(page === 'create' || page === 'edit' || page === 'correction') && (
            <>
              <Text style={[s.heading, { color: p.ink }]}>
                {page === 'correction'
                  ? 'Prepare a correction'
                  : page === 'edit'
                    ? 'Revise the story'
                    : 'Start with the source'}
              </Text>
              <Text style={{ color: p.dim }}>
                {page === 'correction'
                  ? 'The current version stays live until you publish this correction.'
                  : 'Write an original brief. Saving a draft does not publish it.'}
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
              {page === 'create' && (
                <Field
                  label="Story key (optional; defaults to headline)"
                  value={form.key}
                  onChange={(v) => change('key', v)}
                  limit={120}
                  url
                />
              )}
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
                    onPress={() =>
                      setForm((v) => ({
                        ...v,
                        topic,
                        imageId: resolveFeedImage(topic).id,
                      }))
                    }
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
                    style={[
                      s.art,
                      {
                        borderColor:
                          form.imageId === image.id ? p.accent : p.border,
                      },
                    ]}
                  >
                    <FeedIllustration image={image} />
                    <Text style={{ color: p.ink }}>{image.label}</Text>
                  </Pressable>
                ))}
              </View>
              <Text style={{ color: p.ink, fontWeight: '600' }}>
                Related wallet programs (choose 1–8)
              </Text>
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
              <Field
                label="Tags (comma-separated)"
                value={tags}
                onChange={setTags}
                limit={300}
              />
              <Text style={{ color: p.ink, fontWeight: '600' }}>
                Deadline (optional)
              </Text>
              <View style={s.wrap}>
                <Chip
                  label="None"
                  selected={!form.deadline}
                  onPress={() => change('deadline', null)}
                />
                {DEADLINE_KINDS.map((kind) => (
                  <Chip
                    key={kind}
                    label={kind}
                    selected={form.deadline?.kind === kind}
                    onPress={() =>
                      change('deadline', {
                        on: '',
                        at: '',
                        zone: '',
                        ...form.deadline,
                        kind,
                      })
                    }
                  />
                ))}
              </View>
              {form.deadline && (
                <>
                  <Text style={{ color: p.dim }}>
                    Use a date alone, or a timestamp with its time zone.
                  </Text>
                  <Field
                    label="Date (YYYY-MM-DD)"
                    value={form.deadline.on}
                    limit={10}
                    onChange={(on) =>
                      setForm((v) =>
                        v.deadline
                          ? { ...v, deadline: { ...v.deadline, on } }
                          : v,
                      )
                    }
                  />
                  <Field
                    label="Timestamp (ISO 8601 with offset)"
                    value={form.deadline.at}
                    limit={64}
                    url
                    onChange={(at) =>
                      setForm((v) =>
                        v.deadline
                          ? { ...v, deadline: { ...v.deadline, at } }
                          : v,
                      )
                    }
                  />
                  <Field
                    label="Time zone (e.g. Asia/Kolkata)"
                    value={form.deadline.zone}
                    limit={80}
                    url
                    onChange={(zone) =>
                      setForm((v) =>
                        v.deadline
                          ? { ...v, deadline: { ...v.deadline, zone } }
                          : v,
                      )
                    }
                  />
                </>
              )}
              <Action
                label={
                  busy
                    ? 'Saving…'
                    : page === 'correction'
                      ? 'Review correction'
                      : page === 'edit'
                        ? 'Save new private revision'
                        : 'Save private draft'
                }
                primary
                disabled={busy}
                onPress={page === 'correction' ? prepareCorrection : save}
              />
            </>
          )}
          {page === 'review' && selected && (
            <>
              <Text style={{ color: p.dim }}>
                Draft · Revision {selected.revision}
              </Text>
              <Text style={[s.heading, { color: p.ink }]}>
                {selected.title}
              </Text>
              <Text style={{ color: p.dim }}>{selected.summary}</Text>
              <Text style={{ color: p.dim }}>
                Source: {selected.sourceName}
              </Text>
              <Text selectable style={{ color: p.dim }}>
                {selected.sourceUrl}
              </Text>
              <Action
                label="Edit draft"
                disabled={busy}
                onPress={() => edit(selected)}
              />
              <Action
                label="Open reader preview"
                disabled={busy}
                onPress={() => setPage('preview')}
              />
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked, disabled: busy }}
                disabled={busy}
                onPress={() => setChecked((v) => !v)}
                style={[
                  s.confirm,
                  { backgroundColor: checked ? p.tint : p.surfaceSoft },
                ]}
              >
                <Text style={{ color: p.ink }}>
                  {checked ? '☑' : '☐'} I checked the official source and
                  verified this revision.
                </Text>
              </Pressable>
              {!previewed && (
                <Text style={{ color: p.dim }}>
                  Open the reader preview and return here before publishing.
                </Text>
              )}
              <Action
                primary
                label={`Approve and publish revision ${selected.revision}`}
                disabled={busy || !checked || !previewed}
                onPress={approve}
              />
              <Action
                label="Reject draft"
                disabled={busy}
                onPress={() => {
                  setMessage('');
                  setRejectionReason('');
                  setPage('reject');
                }}
              />
              <Action
                label="Return to queue without publishing"
                disabled={busy}
                onPress={queue}
              />
            </>
          )}
          {page === 'reject' && selected && (
            <>
              <Text style={[s.heading, { color: p.ink }]}>
                {selected.title}
              </Text>
              <Text style={{ color: p.dim }}>
                Reject revision {selected.revision}? It will leave the queue,
                stay private, and cannot be published.
              </Text>
              <Field
                label="Rejection reason (private)"
                value={rejectionReason}
                onChange={setRejectionReason}
                limit={300}
              />
              <Action
                primary
                label="Confirm rejection"
                disabled={busy || !rejectionReason.trim()}
                onPress={reject}
              />
              <Action label="Keep draft" disabled={busy} onPress={back} />
            </>
          )}
          {page === 'rejected' && (
            <>
              <Text style={{ color: p.dim }}>
                The draft was removed from the queue. The decision and reason
                were recorded privately.
              </Text>
              <Action label="Back to review queue" onPress={queue} />
            </>
          )}
          {page === 'confirmCorrection' && selected && correction && (
            <>
              <Text style={{ color: p.dim }}>
                Correction to published revision {selected.revision}
              </Text>
              <Text style={[s.heading, { color: p.ink }]}>
                {correction.preview.title}
              </Text>
              <Text style={{ color: p.dim }}>{correction.preview.summary}</Text>
              <Text style={{ color: p.dim }}>
                Source: {correction.preview.sourceName}
              </Text>
              <Text selectable style={{ color: p.dim }}>
                {correction.preview.sourceUrl}
              </Text>
              <Action label="Edit correction" disabled={busy} onPress={back} />
              <Action
                label="Open reader preview"
                disabled={busy}
                onPress={() => setPage('correctionPreview')}
              />
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked, disabled: busy }}
                disabled={busy}
                onPress={() => setChecked((v) => !v)}
                style={[
                  s.confirm,
                  { backgroundColor: checked ? p.tint : p.surfaceSoft },
                ]}
              >
                <Text style={{ color: p.ink }}>
                  {checked ? '☑' : '☐'} I checked the official source and
                  verified this correction.
                </Text>
              </Pressable>
              {!previewed && (
                <Text style={{ color: p.dim }}>
                  Open the reader preview and return here before publishing.
                </Text>
              )}
              <Action
                primary
                label="Publish correction"
                disabled={busy || !checked || !previewed}
                onPress={publishCorrection}
              />
              <Action
                label="Discard correction"
                disabled={busy}
                onPress={openLive}
              />
            </>
          )}
          {page === 'corrected' && published && (
            <>
              <Text style={[s.heading, { color: p.ink }]}>
                {published.title}
              </Text>
              <Text style={{ color: p.dim }}>
                The corrected version is live. The story keeps its original
                publication date.
              </Text>
              <Action label="Back to published stories" onPress={openLive} />
            </>
          )}
          {page === 'published' && published && (
            <>
              <Text style={[s.heading, { color: p.ink }]}>
                {published.title}
              </Text>
              <Text style={{ color: p.dim }}>
                This story is now in Latest. Readers with a matching program
                will also see it in For You.
              </Text>
              <Action label="Back to review queue" onPress={queue} />
            </>
          )}
        </View>
      </ScrollView>
    );
  return (
    <View style={s.workspace}>
      {content}
      {editorTab && (
        <View pointerEvents="box-none" style={s.editorDock}>
          <FloatingTabBar
            items={EDITOR_TABS}
            activeKey={editorTab}
            onSelect={selectEditorTab}
            bottomInset={insets.bottom}
            label="Feed editor navigation"
            disabled={busy}
            renderIcon={(key, color) => {
              if (key === 'queue') return <ClockIcon color={color} size={22} />;
              if (key === 'create') return <PlusIcon color={color} size={22} />;
              return <FeedTabIcon color={color} size={22} />;
            }}
          />
        </View>
      )}
    </View>
  );
}
const s = StyleSheet.create({
  workspace: { flex: 1 },
  editorDock: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 50,
    elevation: 50,
  },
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
  pill: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 18,
    justifyContent: 'center',
  },
  art: { borderWidth: 2, borderRadius: 16, padding: 5, alignItems: 'center' },
  action: {
    minHeight: 46,
    paddingHorizontal: 15,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirm: {
    minHeight: 48,
    padding: 12,
    borderRadius: 12,
    justifyContent: 'center',
  },
});
