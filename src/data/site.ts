export const site = {
  name: 'Tarun Prakash',
  url: 'https://tarunprakash.me',
  location: 'Brooklyn, NY',
  employer: { name: 'Nominal', url: 'https://nominal.io/' },
  email: 'hello@tarunprakash.me',
  linkedin: 'https://www.linkedin.com/in/tarunprakash2468',
  /** Other profiles that are Tarun's, for search engines only. LinkedIn is the only one linked on the site. */
  otherProfiles: ['https://github.com/tarunprakash2468', 'https://tarunprakash2468.substack.com'],
  ga4Id: 'G-TLERQZ6MN6',
  /** Home page description for search engines and link previews. Leaves out the job title on purpose. */
  description: 'I work on getting new technology into the field faster, across aerospace, defense, and national security.',
} as const;

export const nav = [
  { label: 'Experience', href: '/experience/' },
  { label: 'Media', href: '/media/' },
  { label: 'Writing', href: '/writing/' },
] as const;

/** Opens an email asking for the resume. The PDF itself is never published: this repository is public. */
export const resumeRequest = `mailto:${site.email}?subject=${encodeURIComponent('Resume request')}&body=${encodeURIComponent(
  "Hi Tarun,\r\n\r\nCould you send me your resume?\r\n\r\nName:\r\nCompany:\r\nReason:\r\n",
)}`;

/** Plain-text bio, used by the terminal's `about` command. Keep in step with About in src/pages/index.astro. */
export const bio = [
  "I'm a Mission Operations Engineer at Nominal, the company behind the hardware intelligence platform that engineering teams use to test, manufacture, and operate mission-critical systems. I focus on aerospace and defense, where I own customer relationships from deployment and onboarding through long-term success, making sure each team gets real value from Nominal.",
  "I've seen what it takes to bring new technology into the world as both a founder and an engineer. I co-founded Nize, an edtech company, where I learned how to build a company and take a product from zero to one. While building, I was also studying mechanical engineering at Purdue University, which led me to internships at SpaceX and Tesla. There, I saw how great engineers solve problems quickly, and learned how to make each step from design to build, test, and operation faster, cheaper, and safer.",
  "I then joined the U.S. government as a NobleReach Scholar, through a one-year fellowship that places early-career professionals in federal agencies to work on emerging technology. At the U.S. Space Force's Space Systems Command, I helped certify Falcon 9 launch vehicles for national security missions. At SpaceWERX, the Space Force's innovation arm, I helped startups bring their technology into government use. Together, they showed me what it takes for the government to trust a new technology, and what it takes for a new company to get it there.",
] as const;

export const focus =
  "My focus is aerospace, defense, and national security, and how the public and private sectors can work together to field new technology faster. The government knows the mission, and private companies know how to build quickly, but promising technology too often stalls between the two. I've worked on both sides of that gap, and I want to spend my career helping to close it.";
