// @ts-check
import { defineConfig } from 'astro/config';

import tailwindcss from '@tailwindcss/vite';
import sitemap from '@astrojs/sitemap';

// https://astro.build/config
export default defineConfig({
  site: 'https://thermoprops.com',
  integrations: [
    sitemap({
      filter: (page) =>
        ![
          'https://thermoprops.com/r134a/saturated-temperature/',
          'https://thermoprops.com/r134a/saturated-pressure/',
          'https://thermoprops.com/r134a/superheated/',
          'https://thermoprops.com/r134a/isentropic-compression/',
        ].includes(page),
    }),
  ],
  vite: {
    plugins: [tailwindcss()]
  }
});