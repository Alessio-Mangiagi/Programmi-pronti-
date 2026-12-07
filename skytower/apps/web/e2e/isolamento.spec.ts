// "><(((º> sabusabu <º)))><"
// Isolamento dal browser e uso da tablet: un link copiato verso dati altrui non rivela nulla; su tablet
// cartelle e viewer restano utilizzabili.
import { devices, expect, test } from "@playwright/test";
import { apiAs, loginUi, projectAndFolder, uploadFile, uploadPdf, openInTab } from "./helpers";
import { textPdf } from "./pdf";

test("un link a una cartella altrui non mostra nulla", async ({ page, baseURL }) => {
  const des = await apiAs(baseURL, "des.lead@des.example");
  const { projectId, folderId } = await projectAndFolder(des, (n) => n === "Calcoli interni");
  await loginUi(page, "sub1.user@sub1.example");
  await page.goto(`/progetti/${projectId}/cartelle/${folderId}`);
  await expect(page.getByText("Cartella non trovata o non visibile.")).toBeVisible();
  await expect(page.getByText("Calcoli interni")).toHaveCount(0);
  await page.goto("/progetti/00000000-0000-4000-8000-000000000000/cartelle");
  await expect(page.getByText("Progetto non trovato")).toBeVisible();
});

test.describe("tablet", () => {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices["iPad (gen 7)"];
  test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });

  test("cartella e viewer PDF su tablet", async ({ page, baseURL }) => {
    const api = await apiAs(baseURL, "com.admin@com.example");
    const { projectId, folderId } = await projectAndFolder(api, (n) => n.startsWith("COM"));
    await loginUi(page, "com.admin@com.example");
    await uploadPdf(page, api, projectId, folderId, "PRJ01-COM-ZZ-00-RP-Z-0960.pdf", "Verbale tablet e2e", ["Verbale di cantiere"]);
    await page.reload();
    const width = page.viewportSize()!.width;
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);  // niente scroll orizzontale
    const tab = await openInTab(page, () => page.getByText("Verbale tablet e2e").dblclick());
    await expect(tab.locator('[data-page="1"] canvas')).toBeVisible({ timeout: 15_000 });
    await expect(tab.getByRole("button", { name: "Annota", exact: true })).toBeVisible();
    await expect(tab.getByRole("button", { name: "Chiudi" }).last()).toBeInViewport();
  });

  // U23: una tavola A3 orizzontale col pannello annotazioni aperto (com'è all'apertura) entra intera, senza tagli a
  // sinistra né scorrimento (pannello di 280 px sotto i 900 px e adattamento fino al 40%, pre-collaudo del 07/12/2026)
  test("tavola A3 su tablet col pannello annotazioni: intera", async ({ page, baseURL }) => {
    const api = await apiAs(baseURL, "com.admin@com.example");
    const { projectId, folderId } = await projectAndFolder(api, (n) => n.startsWith("COM"));
    await loginUi(page, "com.admin@com.example");
    const doc = await uploadFile(page, api, projectId, folderId, { name: "PRJ01-COM-ZZ-00-DR-Z-0961.pdf", mimeType: "application/pdf",
                                 buffer: textPdf(["Pianta piano terra A3"], [1190, 842]) }, "Tavola A3 tablet e2e");
    await page.goto(`/documenti/${doc.id}`);
    await expect(page.locator('[data-page="1"] canvas')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("button", { name: "Annotazioni", exact: true })).toHaveAttribute("aria-pressed", "true");
    const vista = page.getByRole("region", { name: "Contenuto del documento" });
    // dopo l'adattamento alla larghezza (lo zoom parte dal 125% e si adatta appena la prima pagina è letta)
    await expect.poll(() => vista.evaluate((s) => {
      const p = s.querySelector('[data-page="1"]')!.getBoundingClientRect(), r = s.getBoundingClientRect();
      return p.left >= r.left && p.right <= r.right && s.scrollWidth - s.clientWidth <= 1
        ? "intera" : `pagina ${p.left}-${p.right}, vista ${r.left}-${r.right}, scorrimento ${s.scrollWidth - s.clientWidth}`;
    }), { timeout: 10_000 }).toBe("intera");
  });
});
