// "><(((º> sabusabu <º)))><"
// Cartelle condivise con un link (ADR-60): dalla cartella si sceglie un documento condiviso, "Condividi con un
// link" crea la cartella e mostra il link; chi lo apre SENZA account vede il file e lo scarica.
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { apiAs, loginUi, projectAndFolder, uploadPdf } from "./helpers";

test("link creato dalla cartella e scaricato senza account", async ({ page, browser, baseURL }) => {
  test.setTimeout(150_000);          // caricamento, pagina pubblica, scheda e Aree CDE in un solo percorso
  const des = await apiAs(baseURL, "des.lead@des.example");
  const { projectId, folderId } = await projectAndFolder(des, (n) => n === "Tavole architettoniche");
  await loginUi(page, "des.lead@des.example");
  const doc = await uploadPdf(page, des, projectId, folderId, "PRJ01-DES-ZZ-ZZ-RP-S-0785.pdf", "Relazione per il link e2e",
                              ["Relazione da mandare con un link"]);
  const shared = await des.post(`/api/revisions/${doc.current_revision_id}/transitions`,
                                { data: { to_state: "SHARED", suitability: "S2", reason: "Per informazione" } });
  expect(shared.ok(), await shared.text()).toBeTruthy();

  await page.goto(`/progetti/${projectId}/cartelle/${folderId}`);
  await page.getByLabel("Seleziona Relazione per il link e2e").check();
  await page.getByRole("button", { name: "Condividi con un link" }).click();
  const dialog = page.getByRole("dialog", { name: "Condividi con un link" });
  await dialog.getByLabel("Nome").fill("Per l'impresa e2e");
  await dialog.getByRole("button", { name: "Crea il link" }).click();
  const ready = page.getByRole("dialog", { name: "Link pronto" });
  const url = await ready.getByLabel("Link").inputValue();
  expect(url).toMatch(/\/condiviso\/[A-Za-z0-9_-]{43}$/);
  await ready.getByRole("button", { name: "Fatto" }).click();

  // chi riceve il link: browser senza sessione
  const anon = await browser.newContext();
  const guest = await anon.newPage();
  await guest.goto(url);
  await expect(guest.getByRole("heading", { name: "Per l'impresa e2e" })).toBeVisible();
  await expect(guest.getByText("Relazione per il link e2e")).toBeVisible();
  // senza indirizzo pubblico configurato, chi crea il link è avvisato che vale solo in ufficio (vedi sotto)
  // guardare senza scaricare: il PDF si apre nel visualizzatore della pagina
  await guest.getByRole("button", { name: "Guarda Relazione per il link e2e" }).click();
  const viewer = guest.getByRole("dialog", { name: "Relazione per il link e2e" });
  await expect(viewer.locator("canvas").first()).toBeVisible({ timeout: 15_000 });
  await viewer.getByRole("button", { name: "Chiudi" }).click();
  const [file] = await Promise.all([guest.waitForEvent("download"),
    guest.getByRole("link", { name: "Scarica Relazione per il link e2e" }).click()]);
  expect(file.suggestedFilename()).toBe("PRJ01-DES-ZZ-ZZ-RP-S-0785.pdf");
  expect(readFileSync(await file.path()).toString("latin1").startsWith("%PDF")).toBe(true);
  await anon.close();

  // nella scheda della commessa: la cartella, il conteggio e lo spegnimento del link
  await page.goto(`/progetti/${projectId}/link`);
  await expect(page.getByText("Questo link si apre solo dalla rete dell'ufficio")).toBeVisible();
  await page.getByRole("link", { name: "Per l'impresa e2e" }).click();
  await expect(page.getByText("File aperti o scaricati: 2")).toBeVisible();     // guardato + scaricato
  await page.getByLabel("Link attivo").uncheck();
  await expect(page.getByText("Link spento")).toBeVisible();
  const off = await (await browser.newContext()).newPage();
  await off.goto(url);
  await expect(off.getByText("Link disattivato da chi l'ha condiviso")).toBeVisible();

  // anche dalle Aree CDE, con più documenti scelti: in una cartella condivisa che c'è già
  await page.goto(`/progetti/${projectId}/documenti`);
  await page.getByRole("tab", { name: "Condiviso", exact: true }).click();
  await page.getByPlaceholder("Cerca", { exact: true }).fill("0785");
  await page.getByLabel("Seleziona PRJ01-DES-ZZ-ZZ-RP-S-0785").check();
  await page.getByRole("button", { name: "Condividi con un link (1)" }).click();
  const share = page.getByRole("dialog", { name: "Condividi con un link" });
  await share.getByLabel(/In «Per l'impresa e2e»/).check();
  await share.getByRole("button", { name: "Aggiungi e mostra il link" }).click();
  await expect(page.getByRole("dialog", { name: "Link pronto" })).toBeVisible();
});

test("link con password e mandato per email", async ({ page, browser, baseURL }) => {
  const des = await apiAs(baseURL, "des.lead@des.example");
  const { projectId, folderId } = await projectAndFolder(des, (n) => n === "Tavole architettoniche");
  await loginUi(page, "des.lead@des.example");
  const doc = await uploadPdf(page, des, projectId, folderId, "PRJ01-DES-ZZ-ZZ-RP-S-0786.pdf", "Computo per il fornitore e2e",
                              ["Computo metrico da mandare"]);
  const shared = await des.post(`/api/revisions/${doc.current_revision_id}/transitions`,
                                { data: { to_state: "SHARED", suitability: "S2", reason: "Per informazione" } });
  expect(shared.ok(), await shared.text()).toBeTruthy();
  const created = await des.post(`/api/projects/${projectId}/share-folders`,
                                 { data: { name: "Fornitore protetto e2e", document_ids: [doc.id], password: "Fornitore-2027" } });
  expect(created.ok(), await created.text()).toBeTruthy();
  const folder = await created.json();

  // chi riceve il link: prima la password
  const guest = await (await browser.newContext()).newPage();
  await guest.goto(`/condiviso/${folder.token}`);
  await expect(guest.getByRole("heading", { name: "Serve una password" })).toBeVisible();
  await guest.getByLabel("Password").fill("sbagliata");
  await guest.getByRole("button", { name: "Apri i documenti" }).click();
  await expect(guest.getByText("Password sbagliata")).toBeVisible();
  await guest.getByLabel("Password").fill("Fornitore-2027");
  await guest.getByRole("button", { name: "Apri i documenti" }).click();
  await expect(guest.getByRole("heading", { name: "Fornitore protetto e2e" })).toBeVisible();
  const [file] = await Promise.all([guest.waitForEvent("download"),
    guest.getByRole("link", { name: "Scarica Computo per il fornitore e2e" }).click()]);
  expect(file.suggestedFilename()).toBe("PRJ01-DES-ZZ-ZZ-RP-S-0786.pdf");

  // chi condivide: lo manda per email dal programma
  await page.goto(`/progetti/${projectId}/link/${folder.id}`);
  await expect(page.getByText("Protetto da password")).toBeVisible();
  await page.getByRole("button", { name: "Manda per email" }).click();
  const dialog = page.getByRole("dialog", { name: "Manda il link per email" });
  await dialog.getByLabel("Email dei destinatari").fill("fornitore@esempio.it");
  await dialog.getByLabel("Email dei destinatari").press("Enter");
  await dialog.getByLabel("Messaggio (facoltativo)").fill("Ecco il computo.");
  await expect(dialog.getByText("comunicala a parte")).toBeVisible();
  await dialog.getByRole("button", { name: "Manda", exact: true }).click();
  await expect(dialog.getByText("Email mandata a 1 persona")).toBeVisible();
  await dialog.getByRole("button", { name: "Chiudi" }).click();
  await expect(page.getByText(/fornitore@esempio\.it/)).toBeVisible();
});
