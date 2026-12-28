import { getCollection, type CollectionEntry } from 'astro:content';

export type Essay = CollectionEntry<'writing'>;
export type Experience = CollectionEntry<'experience'>;
export type ExperienceGroup = Experience['data']['group'];

/** Newest first. Drafts show up in local dev only, never in a production build. */
export async function getEssays(): Promise<Essay[]> {
  const essays = await getCollection('writing', ({ data }) => import.meta.env.DEV || !data.draft);
  return essays.sort((a, b) => b.data.date.getTime() - a.data.date.getTime());
}

/** Newest first. */
export async function getMedia() {
  const media = await getCollection('media');
  return media.sort((a, b) => b.data.date.getTime() - a.data.date.getTime());
}

/** Newest first within the requested group. */
export async function getExperience(group: ExperienceGroup): Promise<Experience[]> {
  const entries = await getCollection('experience', ({ data }) => data.group === group);
  const key = ({ data }: Experience) => data.start ?? data.end ?? '';
  return entries.sort((a, b) => key(b).localeCompare(key(a)));
}

export const essayPath = (essay: Essay) => `/writing/${essay.id}/`;

const WORDS_PER_MINUTE = 220;

export function readingTime(markdown = ''): number {
  return Math.max(1, Math.round(markdown.trim().split(/\s+/).length / WORDS_PER_MINUTE));
}
