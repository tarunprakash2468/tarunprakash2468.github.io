/** Shape of /rover.json, fetched by the rover game when it starts. */
export interface RoverStop {
  id: string;
  title: string;
  entries: {
    org: string;
    role: string;
    dates: string;
    location: string;
    note?: string;
    highlight?: string;
  }[];
}

/**
 * The stops along the drive, in order. `entries` are ids from experience.yaml, which holds
 * all the facts. An unknown id is skipped, and so is a stop with no entries left.
 */
export const roverStops: { id: string; title: string; entries: string[] }[] = [
  { id: 'purdue', title: 'Purdue', entries: ['purdue', 'zucrow'] },
  { id: 'internships', title: 'Tesla and SpaceX', entries: ['tesla', 'spacex'] },
  { id: 'nize', title: 'Nize Systems', entries: ['nize-systems'] },
  {
    id: 'space-force',
    title: 'Space Force and SpaceWERX',
    entries: ['space-force', 'spacewerx'],
  },
  { id: 'nominal', title: 'Nominal', entries: ['nominal'] },
];
