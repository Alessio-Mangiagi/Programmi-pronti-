// "><(((º> sabusabu <º)))><"
// Ricevere file con un link (ADR-61): chi riceve il link manda un file SENZA account, chi l'ha creato lo trova
// nella casella «Ricevuti» e lo accetta nel CDE con il naming della commessa.
import { expect, test } from "@playwright/test";
import { apiAs, loginUi, projectAndFolder } from "./helpers";
import { textPdf } from "./pdf";

test("file mandato senza account e accettato nel CDE", async ({ page, browser, baseURL }) => {
  const des = await apiAs(baseURL, "des.lead@des.example");
  const { projectId, folderId } = await projectAndFolder(des, (n) => n === "Tavole architettoniche");
  await loginUi(page, "des.lead@des.example");

  // chi crea la richiesta: dalla scheda «Condivisi con link» → «Ricevere file»
  await page.goto(`/progetti/${projectId}/link`);
  await page.getByRole("button", { name: "Ricevere file" }).click();
  await page.getByRole("button", { name: "Nuova richiesta di file" }).click();
  const dialog = page.getByRole("dialog", { name: "Nuova richiesta di file" });
  await dialog.getByLabel("Nome").fill("Computo dall'impresa e2e");
  await dialog.getByLabel("Cartella dove finiranno i file accettati").click();
  await page.getByRole("option", { name: /Tavole architettoniche$/ }).click();
  await dialog.getByRole("button", { name: "Crea il link" }).click();
  const url = await page.getByLabel("Link", { exact: true }).inputValue();
  expect(url).toMatch(/\/ricevi\/[A-Za-z0-9_-]{43}$/);

  // chi riceve il link: senza account
  const guest = await (await browser.newContext()).newPage();
  await guest.goto(url);
  await expect(guest.getByRole("heading", { name: "Computo dall'impresa e2e" })).toBeVisible();
  await guest.getByLabel("Il tuo nome e l'azienda").fill("Impresa Verdi");
  await guest.getByTestId("file-input").setInputFiles([
    { name: "computo verdi.pdf", mimeType: "application/pdf", buffer: textPdf(["Computo metrico Verdi"]) },
    { name: "installa.exe", mimeType: "application/octet-stream", buffer: Buffer.from("MZ") },
  ]);
  await expect(guest.getByText("Formato non accettato")).toBeVisible();
  await guest.getByRole("button", { name: "Manda 1 file" }).click();
  await expect(guest.getByText("File ricevuto: Des Lead li trova nella sua casella")).toBeVisible();

  // di nuovo chi ha creato la richiesta: lo accetta nella cartella
  await page.reload();
  await expect(page.getByText("computo verdi.pdf")).toBeVisible();
  await expect(page.getByText("Impresa Verdi")).toBeVisible();
  await page.getByRole("button", { name: "Accetta computo verdi.pdf" }).click();
  const accept = page.getByRole("dialog", { name: "Accetta nel CDE" });
  await accept.getByLabel("Titolo").fill("Computo Verdi e2e");
  await accept.getByRole("button", { name: "Accetta" }).click();
  await expect(accept).toBeHidden();
  await expect(page.getByText(/^PRJ01-DES-/)).toBeVisible();
  // nella cartella del CDE, in lavorazione
  await page.goto(`/progetti/${projectId}/cartelle/${folderId}`);
  await expect(page.getByText("Computo Verdi e2e")).toBeVisible();
});
