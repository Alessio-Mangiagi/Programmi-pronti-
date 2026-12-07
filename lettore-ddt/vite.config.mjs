// "><(((º> sabusabu <º)))><"
// Configurazione di Vite 8: costruisce l'interfaccia React (static/) in dist/static.
// Estensione .mjs: il file usa "import" ma il package.json è CommonJS; con .js
// Vite 8 avvisa che il caricatore nativo dei prossimi Vite non lo accetterà.
//
// Perché c'è un override di Babel nel package.json: @vitejs/plugin-react 6 non
// usa più Babel (trasforma il JSX con Oxc, dentro Rolldown). Però dichiara come
// dipendenza facoltativa @rolldown/plugin-babel, che a sua volta accetta
// @babel/plugin-transform-runtime 7 o 8. npm, nel controllo dei conflitti, prova
// la versione 8, che vuole @babel/core 8, e si scontra con @babel/core 7 che jest
// (babel-jest, ts-jest, coverage) usa davvero. L'override
// "@babel/plugin-transform-runtime": "^7.29.0" tiene quella catena su Babel 7:
// il pacchetto non viene nemmeno installato, serve solo a far quadrare npm.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  root: 'static',
  build: {
    outDir: '../dist/static',
    emptyOutDir: true,
    // Vite 8 impacchetta con Rolldown: "rollupOptions" è diventato "rolldownOptions".
    rolldownOptions: {
      external: ['xlsx'],
      output: {
        globals: { xlsx: 'XLSX' },
      },
    },
  },
  define: {
    // XLSX è caricato come UMD globale via script tag in index.html
    'window.XLSX': 'window.XLSX',
  },
  server: {
    proxy: {
      '/api': 'http://localhost:5050',
    },
  },
});
