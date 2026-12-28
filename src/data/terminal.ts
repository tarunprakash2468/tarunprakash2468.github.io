/** Shape of /terminal.json, fetched by the terminal the first time it opens. */
export interface TerminalData {
  about: { bio: string[]; focus: string };
  career: {
    heading: string;
    entries: { dates: string; role: string; org: string; note?: string }[];
  }[];
  writing: { title: string; date: string; url: string }[];
  media: { title: string; venue: string; category: string; date: string; url: string }[];
}
