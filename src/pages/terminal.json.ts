import type { APIRoute } from 'astro';
import { bio, focus } from '../data/site';
import type { TerminalData } from '../data/terminal';
import { essayPath, getEssays, getExperience, getMedia, type ExperienceGroup } from '../lib/content';
import { formatMonth, formatRange } from '../lib/dates';

const groups: [ExperienceGroup, string][] = [
  ['professional', 'Experience'],
  ['venture', 'Venture'],
  ['earlier', 'Earlier'],
  ['education', 'Education'],
];

export const GET: APIRoute = async () => {
  const career = await Promise.all(
    groups.map(async ([group, heading]) => ({
      heading,
      entries: (await getExperience(group)).map(({ data }) => ({
        dates: formatRange(data.start, data.end),
        role: data.role,
        org: data.org,
        note: data.note,
      })),
    })),
  );

  const data: TerminalData = {
    about: { bio: [...bio], focus },
    career,
    writing: (await getEssays()).map((essay) => ({
      title: essay.data.title,
      date: formatMonth(essay.data.date),
      url: essayPath(essay),
    })),
    media: (await getMedia()).map(({ data }) => ({
      title: data.title,
      venue: data.venue,
      category: data.category,
      date: formatMonth(data.date),
      url: data.link,
    })),
  };

  return new Response(JSON.stringify(data), {
    headers: { 'Content-Type': 'application/json' },
  });
};
