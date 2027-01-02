import { FEED_CATEGORIES, type FeedCategory } from './feedCatalog';
import { POPULAR_PROVIDERS } from './providers';
import type { ProviderId } from '../types/wallet';

export type ReadStory = {
  id: string;
  topic: FeedCategory;
  providerIds: string[];
  title: string;
  summary: string;
  details: string | null;
  tags: string[];
  imageId: string | null;
  sourceName: string;
  sourceUrl: string;
  sourceVerifiedAt: string | null;
  publishedAt: string | null;
  deadline: string | null;
};
export const DEADLINE_KINDS = [
  'registration',
  'transfer',
  'booking',
  'travel',
  'other',
] as const;
type DeadlineKind = (typeof DEADLINE_KINDS)[number];
type DraftDeadline = {
  kind: DeadlineKind;
  on: string;
  at: string;
  zone: string;
};
export type Draft = ReadStory & {
  storyKey: string;
  revision: number;
  draftDeadline: DraftDeadline | null;
};
export type DraftInput = {
  key: string;
  title: string;
  summary: string;
  details: string;
  topic: FeedCategory;
  providerIds: string[];
  tags: string[];
  imageId: string;
  sourceName: string;
  sourceUrl: string;
  deadline?: DraftDeadline | null;
};

const text = (v: unknown): v is string =>
  typeof v === 'string' && v.trim() !== '';
const strings = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every(text);
const nullable = (v: unknown): v is string | null => v === null || text(v);
const instant = (v: unknown): v is string =>
  text(v) &&
  Number.isFinite(Date.parse(v)) &&
  /T.*(?:Z|[+-]\d\d:\d\d)$/i.test(v);
export const slug = (s: string) =>
  s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
export function sourceLink(value: string): boolean {
  try {
    const u = new URL(value);
    return (
      /^https:\/\/(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,}(?:[/?#][^\s\\]*)?$/.test(
        value,
      ) &&
      value.length <= 2048 &&
      u.protocol === 'https:' &&
      !u.username &&
      !u.password
    );
  } catch {
    return false;
  }
}
function invalid(): never {
  throw new Error(
    'Feed returned an unexpected response. Refresh and try again.',
  );
}
function decode(raw: unknown, published: boolean): ReadStory {
  if (!raw || typeof raw !== 'object') return invalid();
  const r = raw as Record<string, unknown>;
  if (
    !text(r.id) ||
    !FEED_CATEGORIES.includes(r.topic as FeedCategory) ||
    !strings(r.provider_ids) ||
    !text(r.title) ||
    !text(r.summary) ||
    !nullable(r.details) ||
    !strings(r.tags) ||
    !nullable(r.image_id) ||
    !text(r.source_name) ||
    !text(r.source_url) ||
    !sourceLink(r.source_url) ||
    r.locale !== 'en-IN' ||
    !(published
      ? instant(r.published_at) && instant(r.source_verified_at)
      : r.published_at === null && r.source_verified_at === null)
  )
    return invalid();
  let deadline: string | null = null;
  if (
    r.deadline_kind !== null ||
    r.deadline_on !== null ||
    r.deadline_at !== null ||
    r.deadline_zone !== null
  ) {
    if (
      !text(r.deadline_kind) ||
      !DEADLINE_KINDS.some((kind) => kind === r.deadline_kind)
    )
      return invalid();
    const label =
      r.deadline_kind === 'other'
        ? 'Deadline'
        : `${r.deadline_kind[0]!.toUpperCase() + r.deadline_kind.slice(1)} deadline`;
    if (
      text(r.deadline_on) &&
      /^\d{4}-\d{2}-\d{2}$/.test(r.deadline_on) &&
      r.deadline_at === null &&
      r.deadline_zone === null
    ) {
      deadline = `${label}: ${r.deadline_on}`;
    } else if (
      r.deadline_on === null &&
      instant(r.deadline_at) &&
      text(r.deadline_zone)
    ) {
      deadline =
        label +
        ': ' +
        new Intl.DateTimeFormat('en-IN', {
          timeZone: r.deadline_zone,
          dateStyle: 'medium',
          timeStyle: 'short',
        }).format(new Date(r.deadline_at)) +
        ' (' +
        r.deadline_zone +
        ')';
    } else return invalid();
  }
  return {
    id: r.id,
    topic: r.topic as FeedCategory,
    providerIds: r.provider_ids,
    title: r.title,
    summary: r.summary,
    details: r.details,
    tags: r.tags,
    imageId: r.image_id,
    sourceName: r.source_name,
    sourceUrl: r.source_url,
    sourceVerifiedAt: r.source_verified_at as string | null,
    publishedAt: r.published_at as string | null,
    deadline,
  };
}
function decodeDraft(raw: unknown, published = false): Draft {
  const story = decode(raw, published);
  const r = raw as Record<string, unknown>;
  if (
    !text(r.story_key) ||
    typeof r.revision !== 'number' ||
    !Number.isSafeInteger(r.revision) ||
    r.revision < 1
  )
    return invalid();
  return {
    ...story,
    storyKey: r.story_key,
    revision: r.revision,
    draftDeadline:
      story.deadline === null
        ? null
        : {
            kind: r.deadline_kind as DeadlineKind,
            on: (r.deadline_on as string | null) ?? '',
            at: (r.deadline_at as string | null) ?? '',
            zone: (r.deadline_zone as string | null) ?? '',
          },
  };
}

export function matchedStories<T extends ReadStory>(
  items: T[],
  held: readonly ProviderId[],
  view: 'latest' | 'for-you',
  topic: FeedCategory | 'all',
  query: string,
) {
  const programs = new Set<string>(held.filter((id) => id !== 'custom'));
  const norm = (s: string) =>
    s.normalize('NFKC').toLowerCase().replace(/[-_]/g, ' ');
  const words = norm(query).trim().split(/\s+/).filter(Boolean);
  return items.filter((s) => {
    if (view === 'for-you' && !s.providerIds.some((id) => programs.has(id)))
      return false;
    if (topic !== 'all' && s.topic !== topic) return false;
    const labels = s.providerIds.map(
      (id) => POPULAR_PROVIDERS.find((p) => p.id === id)?.programName ?? id,
    );
    const searchable = norm(
      [
        s.title,
        s.summary,
        s.sourceName,
        s.topic,
        ...s.providerIds,
        ...labels,
        ...s.tags,
      ].join(' '),
    );
    return words.every((word) => searchable.includes(word));
  });
}

function draftFields(d: DraftInput) {
  if (
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(d.key) ||
    d.key.length > 120 ||
    !d.title.trim() ||
    !d.summary.trim() ||
    !d.sourceName.trim() ||
    !sourceLink(d.sourceUrl)
  ) {
    throw new Error(
      'Add a story key, headline, brief, source name and valid HTTPS source link.',
    );
  }
  if (
    d.providerIds.length < 1 ||
    d.providerIds.length > 8 ||
    d.providerIds.some((id) => !POPULAR_PROVIDERS.some((p) => p.id === id))
  )
    throw new Error('Choose between 1 and 8 related wallet programs.');
  if (
    d.tags.length > 12 ||
    d.tags.some((t) => t.length > 48 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(t))
  )
    throw new Error('Use up to 12 short tags, each 48 characters or fewer.');
  const deadline = d.deadline;
  const on = deadline?.on.trim() || null;
  const at = deadline?.at.trim() || null;
  const zone = deadline?.zone.trim() || null;
  if (
    deadline &&
    !(on
      ? /^\d{4}-\d{2}-\d{2}$/.test(on) && !at && !zone
      : at && instant(at) && zone)
  )
    throw new Error(
      'Enter a date only, or a timestamp with offset and time zone.',
    );
  return {
    p_title: d.title.trim(),
    p_summary: d.summary.trim(),
    p_topic: d.topic,
    p_details: d.details.trim() || null,
    p_provider_ids: d.providerIds,
    p_tags: d.tags,
    p_image_id: d.imageId,
    p_source_name: d.sourceName.trim(),
    p_source_url: d.sourceUrl.trim(),
    p_deadline_kind: deadline?.kind ?? null,
    p_deadline_on: on,
    p_deadline_at: at,
    p_deadline_zone: zone,
  };
}

export function previewCorrection(story: Draft, d: DraftInput): ReadStory {
  const fields = draftFields(d);
  return decode(
    {
      id: story.id,
      locale: 'en-IN',
      source_verified_at: story.sourceVerifiedAt,
      published_at: story.publishedAt,
      ...Object.fromEntries(
        Object.entries(fields).map(([key, value]) => [key.slice(2), value]),
      ),
      image_id: fields.p_image_id || null,
    },
    true,
  );
}

export const EDITOR_PAGE_SIZE = 25;

export type FeedRpc = (
  name: string,
  args?: Record<string, unknown>,
) => PromiseLike<{ data: unknown; error: { code?: string } | null }>;
export function feedService(rpc: FeedRpc) {
  async function call(name: string, args?: Record<string, unknown>) {
    const { data, error } = await rpc(name, args);
    if (error) {
      if (error.code === '42501')
        throw new Error('Editor access is required. Go back to Profile.');
      if (
        error.code === '40001' ||
        error.code === 'P0001' ||
        error.code === 'P0002'
      )
        throw new Error(
          'This revision is no longer available. Refresh the queue before reviewing again.',
        );
      if (error.code === '23505')
        throw new Error(
          'A draft with this story key already exists. Check the queue.',
        );
      if (error.code === '23514' || error.code === '22023')
        throw new Error(
          'Check the source, related programs, tags, and story fields.',
        );
      throw new Error(
        'Feed request failed. Check your connection, then retry.',
      );
    }
    return data;
  }
  function rows(v: unknown): unknown[] {
    return Array.isArray(v) ? v : invalid();
  }
  function one(v: unknown): unknown {
    const a = rows(v);
    return a.length === 1 ? a[0] : invalid();
  }
  return {
    async latest() {
      return rows(
        await call('feed_list_published_v1', {
          p_locale: 'en-IN',
          p_limit: 50,
        }),
      ).map((r) => decode(r, true));
    },
    async isEditor() {
      return (await call('feed_is_editor_v1')) === true;
    },
    async drafts() {
      return rows(await call('feed_list_drafts_v1', { p_limit: 25 })).map(
        (row) => decodeDraft(row),
      );
    },
    async editorPublished(offset = 0) {
      return rows(
        await call('feed_list_editor_published_v1', {
          p_limit: EDITOR_PAGE_SIZE,
          p_offset: offset,
        }),
      ).map((row) => decodeDraft(row, true));
    },
    async correct(story: Draft, d: DraftInput, sourceChecked: boolean) {
      if (!sourceChecked || !story.publishedAt)
        throw new Error(
          'Verify the official source before publishing a correction.',
        );
      const corrected = decodeDraft(
        one(
          await call('feed_correct_published_v1', {
            ...draftFields(d),
            p_id: story.id,
            p_expected_revision: story.revision,
          }),
        ),
        true,
      );
      if (
        corrected.id !== story.id ||
        corrected.publishedAt !== story.publishedAt ||
        corrected.revision !== story.revision + 1
      )
        return invalid();
      return corrected;
    },
    async create(d: DraftInput) {
      return decodeDraft(
        one(
          await call('feed_create_draft_v1', {
            ...draftFields(d),
            p_story_key: d.key,
            p_locale: 'en-IN',
          }),
        ),
      );
    },
    async revise(story: Draft, d: DraftInput) {
      const revised = decodeDraft(
        one(
          await call('feed_revise_draft_v1', {
            ...draftFields(d),
            p_id: story.id,
            p_expected_revision: story.revision,
          }),
        ),
      );
      if (revised.id !== story.id || revised.revision !== story.revision + 1)
        return invalid();
      return revised;
    },
    async reject(d: Draft, reason: string) {
      const note = reason.trim();
      if (!note || note.length > 300 || /[\x00-\x1f\x7f]/.test(note))
        throw new Error('Enter a single-line reason of 1–300 characters.');
      const receipt = one(
        await call('feed_reject_draft_v1', {
          p_id: d.id,
          p_expected_revision: d.revision,
          p_reason: note,
        }),
      ) as { id?: unknown; revision?: unknown } | null;
      if (receipt?.id !== d.id || receipt.revision !== d.revision + 1)
        return invalid();
    },
    async approve(d: Draft, sourceChecked: boolean) {
      if (!sourceChecked)
        throw new Error('Check the official source before publishing.');
      return decode(
        one(
          await call('feed_approve_draft_v1', {
            p_id: d.id,
            p_expected_revision: d.revision,
          }),
        ),
        true,
      );
    },
  };
}
