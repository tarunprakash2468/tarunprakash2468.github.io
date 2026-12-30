# tarunprakash2468.github.io

Source for [tarunprakash.me](https://tarunprakash.me/), built with [Astro](https://astro.build/) and deployed to GitHub Pages.

## Run it

Needs Node 22.23.4 or newer.

```bash
npm install
npm run dev       # http://localhost:4321, shows drafts
npm run build     # type check, then build to dist/
npm run preview   # serve dist/ locally
```

## Where things live

| To change | Edit |
| --- | --- |
| Essays | `src/content/writing/*.md`. `draft: true` keeps one out of the built site and sitemap; local dev shows it with `[DRAFT]` in front of the title. `description` is the text for search results and link previews; without it, the subtitle is used. `alsoOn` lists other places it ran, linked under the title. |
| Press, video, recognition | `src/content/media/media.yaml`. |
| Roles and education | `src/data/experience.yaml`. Feeds the home page, `/experience/`, and the terminal. |
| Name, links, bio, analytics ID | `src/data/site.ts`. The home page's About text is in `src/pages/index.astro`; keep the two in step. |
| Resume request email | `resumeRequest` in `src/data/site.ts`. Keep the PDF out of this repository, which is public; `.gitignore` skips `public/files/`. |
| Colors, type, layout | `src/styles/global.css` |
| Portrait | `src/assets/profile.png`. The untouched original is in `archive/` and is never published. |

The home page shows the newest four items from the last four years in Experience, Media, and Writing. The dates are checked at each build. To change either number, edit `RECENT_COUNT` and `RECENT_YEARS` in `src/lib/content.ts`.

## Terminal

The footer link, `` ` ``, or `⌘K` opens a small terminal. Its code loads on first open only. `rocket` is a launch-to-orbit game: `games/rocket.ts` draws it, and `games/rocket-flight.ts` holds the vehicle numbers and flight model. `rover` is a 3D collecting game: `games/rover.ts` runs it, and `games/rover/mementos.ts` holds the things to find. To add another game, write `src/scripts/games/<name>.ts` with a default export that matches `GameModule` in `types.ts`, then add its `load` function to the `games` registry in `src/scripts/terminal.ts`.

## Deploys

`.github/workflows/deploy.yml` builds pull requests and deploys pushes to `main`. In the repository settings, Pages must use **GitHub Actions** as its source and `tarunprakash.me` as its custom domain. DNS is at Cloudflare, with the proxy on and the SSL/TLS encryption mode set to **Full**. Cloudflare also hides email addresses in the page code, so email links need JavaScript.
