import { getCollection, type CollectionEntry } from 'astro:content';

export type Essay = CollectionEntry<'writing'>;
export type MediaItem = CollectionEntry<'media'>;
export type Experience = CollectionEntry<'experience'>;

/** Newest first. Drafts show up in local dev only, marked in the title, never in a production build. */
export async function getEssays(): Promise<Essay[]> {
  const essays = await getCollection('writing', ({ data }) => import.meta.env.DEV || !data.draft);
  return essays
    .map((essay) =>
      essay.data.draft ? { ...essay, data: { ...essay.data, title: `[DRAFT] ${essay.data.title}` } } : essay,
    )
    .sort((a, b) => b.data.date.getTime() - a.data.date.getTime());
}

/** Newest first. */
export async function getMedia() {
  const media = await getCollection('media');
  return media.sort((a, b) => b.data.date.getTime() - a.data.date.getTime());
}

/** Most recently ended first. A current role counts as today. */
export async function getExperience(): Promise<Experience[]> {
  const entries = await getCollection('experience');
  const key = ({ data }: Experience) => `${data.end ?? '9999-12'} ${data.start ?? ''}`;
  return entries.sort((a, b) => key(b).localeCompare(key(a)));
}

/** Every role except education. */
export async function getRoles(): Promise<Experience[]> {
  return (await getExperience()).filter(({ data }) => data.group !== 'education');
}

export async function getEducation(): Promise<Experience[]> {
  return (await getExperience()).filter(({ data }) => data.group === 'education');
}

/** When a role ended, or now for a current one. */
export const roleDate = ({ data }: Experience) => (data.end ? new Date(`${data.end}-01T00:00:00Z`) : new Date());

const RECENT_COUNT = 4;
const RECENT_YEARS = 4;

/** What a home page section shows: the newest few from the last few years, as of the build. Expects newest first. */
export function recent<T>(entries: T[], dateOf: (entry: T) => Date): T[] {
  const cutoff = new Date();
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - RECENT_YEARS);
  return entries.filter((entry) => dateOf(entry) >= cutoff).slice(0, RECENT_COUNT);
}

export const essayPath = (essay: Essay) => `/writing/${essay.id}/`;

const WORDS_PER_MINUTE = 220;

export function readingTime(markdown = ''): number {
  return Math.max(1, Math.round(markdown.trim().split(/\s+/).length / WORDS_PER_MINUTE));
}
