import type { APIRoute } from 'astro';
import { bio, focus } from '../data/site';
import type { TerminalData } from '../data/terminal';
import { essayPath, getEssays, getExperience, getMedia, getRoles } from '../lib/content';
import { formatMonth, formatRange } from '../lib/dates';

export const GET: APIRoute = async () => {
  const career = [
    { heading: 'Work', entries: await getRoles() },
    { heading: 'Education', entries: await getExperience('education') },
  ].map(({ heading, entries }) => ({
    heading,
    entries: entries.map(({ data }) => ({
      dates: formatRange(data.start, data.end),
      role: data.role,
      org: data.org,
      note: data.note,
    })),
  }));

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
