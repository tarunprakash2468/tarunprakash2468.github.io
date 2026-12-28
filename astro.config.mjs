import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://tarunprakash2468.github.io',
  output: 'static',
  trailingSlash: 'always',
  integrations: [sitemap()],
  // URLs from the previous Jekyll site.
  redirects: {
    '/about/': '/',
    '/about.html': '/',
    '/sitemap/': '/',
    '/year-archive/': '/writing/',
    '/wordpress/blog-posts/': '/writing/',
    '/posts/2025-07-25-noblereach-scholars': '/writing/noblereach-scholars/',
    '/posts/2025-09-11-inside-government': '/writing/inside-government/',
    '/media/2020-04-kron4-covid-tracking': '/media/',
    '/media/2020-07-podcast-nize-systems': '/media/',
    '/media/2022-06-pleasanton-weekly-nize': '/media/',
    '/media/2022-10-purdue-space-program-rocket': '/media/',
    '/media/2023-12-berkeley-collider-cup': '/media/',
    '/media/2024-11-youtube-noblereach': '/media/',
    '/media/2025-01-afwerx-fed-supernova': '/media/',
  },
});
