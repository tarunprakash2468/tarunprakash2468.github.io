import { defineCollection } from 'astro:content';
import { glob, file } from 'astro/loaders';
import { z } from 'astro/zod';

const writing = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/writing' }),
  schema: z.object({
    title: z.string(),
    subtitle: z.string().optional(),
    /** For search results and link previews. Not shown on the page. Falls back to the subtitle. */
    description: z.string().optional(),
    date: z.coerce.date(),
    updatedDate: z.coerce.date().optional(),
    draft: z.boolean().default(false),
    tags: z.array(z.string()).default([]),
    /** Other places the essay ran. Linked under the title. */
    alsoOn: z.array(z.object({ name: z.string(), link: z.url() })).default([]),
  }),
});

const media = defineCollection({
  loader: file('./src/content/media/media.yaml'),
  schema: z.object({
    id: z.string(),
    title: z.string(),
    venue: z.string(),
    category: z.enum(['Press', 'Video', 'Podcast', 'Recognition', 'Feature']),
    date: z.coerce.date(),
    /** Not shown on the site. Kept in case summaries come back. */
    excerpt: z.string(),
    link: z.url(),
  }),
});

const yearMonth = z.string().regex(/^\d{4}-\d{2}$/, 'Use YYYY-MM');

const experience = defineCollection({
  loader: file('./src/data/experience.yaml'),
  schema: z.object({
    id: z.string(),
    group: z.enum(['professional', 'venture', 'earlier', 'education']),
    org: z.string(),
    /** The organization's website. Leave out if it has none. */
    link: z.url().optional(),
    role: z.string(),
    note: z.string().optional(),
    location: z.string(),
    start: yearMonth.optional(),
    /** Leave out for a current role. */
    end: yearMonth.optional(),
    /** Not shown on the site. Kept in case they come back. */
    highlights: z.array(z.string()).default([]),
  }),
});

export const collections = { writing, media, experience };
