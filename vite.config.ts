import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { securityHeaders } from './security/headers.mjs';
export default defineConfig({
  // Discover lazy preview/worker dependencies before users import documents;
  // optimizing them afterward can reload dev pages and lose in-memory files.
  optimizeDeps: {
    include: [
      'pdfjs-dist',
      'pdf-lib',
      '@pdf-lib/fontkit',
      '@dnd-kit/core',
      '@dnd-kit/sortable',
      '@dnd-kit/utilities',
    ],
  },
  plugins: [
    react(),
    {
      name: 'legal-directory-indexes',
      configureServer(server) {
        // Vite's public-file dev middleware does not resolve directory indexes.
        // Rewrite only these known static routes before the SPA fallback.
        server.middlewares.use((request, _response, next) => {
          const url = request.url ?? '';
          const queryAt = url.indexOf('?');
          const path = queryAt < 0 ? url : url.slice(0, queryAt);
          const query = queryAt < 0 ? '' : url.slice(queryAt);
          const route = path.replace(/\/$/, '');
          if (['/impressum', '/privacy', '/licenses'].includes(route)) {
            request.url = `${route}/index.html${query}`;
          }
          next();
        });
      },
    },
  ],
  preview: { headers: securityHeaders },
});
