export const site = {
  name: 'Tarun Prakash',
  url: 'https://tarunprakash2468.github.io',
  location: 'Brooklyn, NY',
  jobTitle: 'Mission Operations Engineer',
  employer: { name: 'Nominal', url: 'https://www.nominal.io/' },
  email: 'tarunprakash2468@gmail.com',
  linkedin: 'https://www.linkedin.com/in/tarunprakash2468',
  resumePdf: '/files/resume.pdf',
  ga4Id: 'G-TLERQZ6MN6',
  description:
    'Tarun Prakash is a Mission Operations Engineer at Nominal, a hardware intelligence platform. Previously a NobleReach Scholar with the U.S. Space Force and SpaceWERX.',
} as const;

export const nav = [
  { label: 'Experience', href: '/experience/' },
  { label: 'Media', href: '/media/' },
  { label: 'Writing', href: '/writing/' },
] as const;

/** Plain-text bio, used by the terminal's `about` command. Keep in step with About in src/pages/index.astro. */
export const bio = [
  "I'm a Mission Operations Engineer at Nominal, a hardware intelligence platform that connects hardware data, engineering context, and AI so teams can find problems and build better machines faster. I work on site with aerospace and defense customers to get Nominal running for their tests and live operations, and I train their engineers and operators to use it.",
  'Before Nominal, I spent a year in the U.S. government as a NobleReach Scholar. I reviewed Falcon 9 hardware for national security launches at Space Systems Command and worked on startup investments at SpaceWERX.',
  'I studied mechanical engineering at Purdue University and interned at SpaceX and Tesla. I also co-founded Nize Systems, an edtech company, in high school and helped run it through college.',
] as const;

export const focus =
  "I'm most interested in aerospace, defense, and national security, and in how startups and government can work together to get new technology into the field.";
