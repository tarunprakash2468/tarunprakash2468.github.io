import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://tarunprakash2468.github.io',
  output: 'static',
  trailingSlash: 'always',
  // Keep spaces between inline elements. Astro 7's default strips them at line breaks.
  compressHTML: true,
  integrations: [sitemap()],
  redirects: {
    // The Experience page's first address.
    '/resume/': '/experience/',
    // URLs from the previous Jekyll site.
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
