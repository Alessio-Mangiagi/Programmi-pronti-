// Compilazione dell'interfaccia del Lettore DDT (React) in public/, servita da Vercel come file statici.
// xlsx resta caricato come script UMD da lib/ (come nella suite), fuori dal bundle.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'url';

const radice = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  plugins: [react()],
  root: radice,
  base: '/',
  build: {
    outDir: fileURLToPath(new URL('../../public', import.meta.url)),
    emptyOutDir: false,
    rollupOptions: {
      external: ['xlsx'],
      output: { globals: { xlsx: 'XLSX' } },
    },
  },
  define: { 'window.XLSX': 'window.XLSX' },
  server: {
    // npm run dev del server su 3000: in sviluppo Vite gira su 5173 e inoltra le API
    proxy: Object.fromEntries(
      ['/auth', '/admin', '/guscio', '/magazzino', '/prompts', '/claude-to-excel', '/json-exports', '/ddt-check-duplicates',
        '/log-excel-validation', '/paniere', '/fornitori', '/project', '/ping', '/status', '/docs-api'].map((p) => [p, 'http://localhost:3000'])
    ),
  },
});
