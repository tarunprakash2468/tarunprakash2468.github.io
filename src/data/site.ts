export const site = {
  name: 'Tarun Prakash',
  url: 'https://tarunprakash2468.github.io',
  location: 'Los Angeles, CA',
  jobTitle: 'Mission Operations Engineer',
  employer: { name: 'Nominal', url: 'https://www.nominal.io/' },
  email: 'tarunprakash2468@gmail.com',
  linkedin: 'https://www.linkedin.com/in/tarunprakash2468',
  resumePdf: '/files/resume.pdf',
  ga4Id: 'G-TLERQZ6MN6',
  description:
    'Tarun Prakash is a Mission Operations Engineer at Nominal. Previously national security space launch at Space Systems Command and dual-use startup investments at SpaceWERX.',
} as const;

export const nav = [
  { label: 'Writing', href: '/writing/' },
  { label: 'Media', href: '/media/' },
  { label: 'Resume', href: '/resume/' },
] as const;

/** Plain-text bio, used by the terminal's `about` command. */
export const bio = [
  "I'm a Mission Operations Engineer at Nominal, where I deploy software that accelerates hardware testing for mission-critical systems. Before joining Nominal, I spent a year in the U.S. government as a NobleReach Scholar, working on the National Security Space Launch program at Space Systems Command and supporting dual-use startup investments at SpaceWERX.",
  'I studied mechanical engineering at Purdue University and began my career working on hardware programs at SpaceX and Tesla. In parallel, I cofounded Nize Systems, an edtech company.',
] as const;

export const focus =
  "I'm interested in aerospace, particularly space systems, defense tech, and national security, with a focus on how startups and government partners deliver mission-critical capabilities.";
