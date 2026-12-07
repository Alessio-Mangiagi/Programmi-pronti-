// "><(((º> sabusabu <º)))><"
// Configurazione di ESLint 10 nel formato "flat" (l'unico che ESLint 10 legge).
// Sostituisce il vecchio .eslintrc.js: stesse regole, scritte come elenco di oggetti.
// typescript-eslint ora è un pacchetto unico: porta con sé parser e plugin,
// che prima stavano in @typescript-eslint/parser e @typescript-eslint/eslint-plugin.
import { defineConfig, globalIgnores } from 'eslint/config';
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettierPlugin from 'eslint-plugin-prettier';
import prettierConfig from 'eslint-config-prettier/flat';
import globals from 'globals';

export default defineConfig(
  // Cartelle mai da controllare: la build, le dipendenze e le librerie copiate in static/lib.
  globalIgnores(['dist/', 'node_modules/', 'static/lib/']),

  // Equivale a "eslint:recommended" + "plugin:@typescript-eslint/recommended" del vecchio file.
  js.configs.recommended,
  tseslint.configs.recommended,

  // Spegne le regole di stile che litigherebbero con Prettier (era "extends: prettier").
  prettierConfig,

  {
    // Senza questo elenco ESLint 10 salterebbe i .jsx passati dallo script di lint.
    files: ['**/*.{ts,tsx,js,jsx,mjs,cjs}'],
    plugins: { prettier: prettierPlugin },
    languageOptions: {
      // Come "env: { node, es2020 }": il codice gira sotto Node.
      globals: { ...globals.node, ...globals.es2020 },
    },
    rules: {
      // La formattazione sbagliata è un errore: la sistema "npm run lint:fix".
      'prettier/prettier': 'error',
      // I catch vuoti sono voluti (errori ignorati di proposito), gli altri blocchi vuoti no.
      'no-empty': ['error', { allowEmptyCatch: true }],
      // Il trattino basso davanti al nome segna "non usato di proposito".
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
          ignoreRestSiblings: true,
        },
      ],
      '@typescript-eslint/explicit-function-return-type': 'off',
      // "any" resta un avviso, non blocca il lint.
      '@typescript-eslint/no-explicit-any': 'warn',
      // Regole entrate in "recommended" solo con ESLint 10: le spengo per tenere
      // le stesse regole di prima. Segnalano 17 punti del codice che vanno
      // guardati a parte; "preserve-caught-error" vorrebbe new Error(msg, { cause }),
      // che con lib ES2020 del tsconfig TypeScript non accetta.
      'no-useless-assignment': 'off',
      'preserve-caught-error': 'off',
    },
  }
);
