import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { roverStops, type RoverStop } from '../data/rover';
import { formatRange } from '../lib/dates';

export const GET: APIRoute = async () => {
  const experience = new Map((await getCollection('experience')).map(({ id, data }) => [id, data]));

  const used = new Set(roverStops.flatMap(({ entries }) => entries));
  for (const id of experience.keys()) {
    if (!used.has(id)) console.warn(`[rover] "${id}" is not on any stop. See src/data/rover.ts.`);
  }

  const stops: RoverStop[] = roverStops
    .map(({ id, title, entries }) => ({
      id,
      title,
      entries: entries.flatMap((entry) => {
        const data = experience.get(entry);
        if (!data) return [];
        return {
          org: data.org,
          role: data.role,
          dates: formatRange(data.start, data.end),
          location: data.location,
          note: data.note,
          highlight: data.highlights[0],
        };
      }),
    }))
    .filter(({ entries }) => entries.length > 0);

  return new Response(JSON.stringify(stops), {
    headers: { 'Content-Type': 'application/json' },
  });
};
