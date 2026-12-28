import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { site } from '../data/site';
import { essayPath, getEssays } from '../lib/content';

export async function GET(context: APIContext) {
  const essays = await getEssays();
  return rss({
    title: `${site.name}: Writing`,
    description: 'Essays on national security space, government, and startups.',
    site: context.site ?? site.url,
    customData: '<language>en-us</language>',
    items: essays.map((essay) => ({
      title: essay.data.title,
      description: essay.data.subtitle,
      pubDate: essay.data.date,
      categories: essay.data.tags,
      link: essayPath(essay),
    })),
  });
}
