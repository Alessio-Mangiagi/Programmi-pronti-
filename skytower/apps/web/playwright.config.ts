// "><(((º> sabusabu <º)))><"
// Test end-to-end nel browser contro un ambiente usa-e-getta: `cde dev --reset` su una cartella dati propria
// (mai .devdata dell'istanza di sviluppo) con porte dedicate, e la build della SPA servita da `vite preview`.
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const PYTHON = process.env.PYTHON
  // prima l'ambiente di questo PC (.venv-<NOMEPC>): con la cartella condivisa fra due PC il .venv dell'altro
  // esiste ma non parte (shared/avvia/ambiente-python.bat spiega la regola)
  ?? [resolve(ROOT, `.venv-${(process.env.COMPUTERNAME ?? "").toUpperCase()}/Scripts/python.exe`), resolve(ROOT, ".venv/Scripts/python.exe"), resolve(ROOT, ".venv/bin/python")].find(existsSync)
  ?? "python";
// Password degli utenti demo dell'ambiente usa-e-getta (prove di sicurezza del 30/12/2026). `cde dev` non carica
// più gli account demo con la password pubblica che stava nel README, e la rifiuta anche se gliela si chiede: qui se
// ne genera una casuale a ogni esecuzione, la si passa a `cde dev` con SKYTOWER_DEMO_PASSWORD (webServer più sotto)
// e i test la leggono da e2e/helpers.ts. Sta in una variabile d'ambiente con un nome solo nostro
// (CDE_E2E_DEMO_PASSWORD) perché i processi worker di Playwright ricaricano questo file: la ereditano dal processo
// principale, che l'ha già impostata, quindi qui non si rigenera e server e test usano la stessa. Volutamente NON
// si usa la SKYTOWER_DEMO_PASSWORD di chi lancia i test: è la password della sua istanza di sviluppo e finirebbe
// nelle tracce dei test falliti.
export const DEMO_PASSWORD = process.env.CDE_E2E_DEMO_PASSWORD ?? `E2e-${randomBytes(18).toString("base64url")}`;
process.env.CDE_E2E_DEMO_PASSWORD = DEMO_PASSWORD;
const API_PORT = 8310;
const WEB_PORT = 4310;
export const IDP_PORT = 4320;
export const OFFICE_PORT = 4330;
export const OFFICE_SECRET = "segreto-onlyoffice-e2e-0123456789abcdef";
const OFFICE = `http://127.0.0.1:${OFFICE_PORT}`;   // Document Server OnlyOffice finto
// firma digitale .p7m (ADR-55): firma.spec.ts mette qui il certificato del suo ente certificatore di prova
export const FIRMA_ANCORE = join(tmpdir(), "cde-e2e-firma-ancore");
const S3 = `http://127.0.0.1:${API_PORT + 1000}`;   // S3 emulato al posto del bucket regionale
// stessa CSP della produzione (modules/cde-platform/edge.tf, spa_csp): tutti i test girano sotto questa politica
export const SPA_CSP = [
  "default-src 'self'", `script-src 'self' 'wasm-unsafe-eval' ${OFFICE}`, "worker-src 'self' blob:", "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${S3}`, "font-src 'self' data:", `connect-src 'self' ${S3}`, `frame-src 'self' blob: ${S3} ${OFFICE}`,
  "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
].join("; ");

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 1000 } } }],
  webServer: [
    {
      // IdP OpenID Connect finto per sso.spec.ts
      command: `node e2e/mock-idp.mjs ${IDP_PORT}`,
      url: `http://127.0.0.1:${IDP_PORT}/health`,
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      // Document Server OnlyOffice finto per office.spec.ts
      command: `node e2e/mock-onlyoffice.mjs ${OFFICE_PORT}`,
      url: `${OFFICE}/health`,
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: `"${PYTHON}" -m cde_api.cli dev --reset --data-dir "${join(tmpdir(), "cde-e2e")}" --port ${API_PORT} --s3-port ${API_PORT + 1000}`,
      cwd: resolve(ROOT, "apps/api"),
      // ambiente usa-e-getta: ogni test fa il proprio login, il limite anti-forzatura di produzione li bloccherebbe
      // la SPA di prova gira su un altro origin: chiavi di sicurezza e ritorno dal single sign-on puntano lì
      env: { SKYTOWER_DEMO_PASSWORD: DEMO_PASSWORD,
             CDE_LOGIN_RATE_LIMIT: "1000/minute", CDE_WEB_BASE_URL: `http://localhost:${WEB_PORT}`,
             CDE_WEBAUTHN_ORIGINS: `["http://localhost:${WEB_PORT}"]`,
             CDE_ONLYOFFICE_URL: OFFICE, CDE_ONLYOFFICE_JWT_SECRET: OFFICE_SECRET,
             // buste .p7m: niente rete né elenchi eIDAS veri, l'esito dipende solo dall'ente di prova (FIRMA_ANCORE)
             CDE_FIRMA_RETE: "false", FIRMA_ANCORE_EXTRA: FIRMA_ANCORE, FIRMA_CACHE_DIR: join(tmpdir(), "cde-e2e-firma-cache") },
      url: `http://127.0.0.1:${API_PORT}/health`,
      reuseExistingServer: false,
      timeout: 180_000,
      stdout: "ignore",
      stderr: "ignore",
    },
    {
      command: `npm run build && npx vite preview --port ${WEB_PORT} --strictPort`,
      env: { CDE_API_URL: `http://127.0.0.1:${API_PORT}`, CDE_PREVIEW_CSP: SPA_CSP },
      url: `http://localhost:${WEB_PORT}`,
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
