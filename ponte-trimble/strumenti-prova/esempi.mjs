// "><(((º> sabusabu <º)))><"
// Documenti finti per le prove di trasferimento: imitano l'esportazione di un DMS (una
// cartella per commessa, sottocartelle per disciplina). Stessi nomi del DMS di prova di
// VFP Transfer (vfp-transfer/strumenti_prova/popola_seeddms.py), cosi' le due prove si
// confrontano. Li usano prova-trasferimento.mjs e test/travaso.test.js.
import fs from 'node:fs';
import path from 'node:path';

/** cartella -> [nome del file, contenuto] */
const ALBERO = {
  'Architettonico/Piante': [['PL-001 Pianta piano terra.pdf', 'pianta piano terra, prima emissione'], ['PL-002 Pianta primo piano.pdf', 'pianta primo piano']],
  'Architettonico/Prospetti': [['PR-001 Prospetto nord.pdf', 'prospetto nord']],
  Strutture: [['ST-010 Fondazioni.dwg', 'fondazioni, emissione A'], ['Relazione di calcolo – rev. è.pdf', 'nome con lettere accentate e trattino lungo']],
  'Impianti/Elettrico': [['EL-100 Schema quadro generale.pdf', 'schema quadro']],
  Contratti: [['Computo metrico.xlsx', 'computo, bozza']],
};

/** Un PDF minimo ma vero per i .pdf, testo riconoscibile per il resto. */
function contenuto(nome, testo) {
  return nome.toLowerCase().endsWith('.pdf')
    ? Buffer.from(`%PDF-1.4\n% ${testo}\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n`, 'utf8')
    : Buffer.from(nome + '\n' + testo + '\n', 'utf8');
}

/**
 * Crea (da zero) la cartella di esempio.
 * @param {string} cartella  dove crearla; se esiste viene svuotata
 * @returns {string[]} i file creati, come percorsi relativi con "/"
 */
export function creaEsempi(cartella) {
  fs.rmSync(cartella, { recursive: true, force: true });
  const creati = [];
  for (const [dove, file] of Object.entries(ALBERO)) {
    fs.mkdirSync(path.join(cartella, dove), { recursive: true });
    for (const [nome, testo] of file) {
      fs.writeFileSync(path.join(cartella, dove, nome), contenuto(nome, testo));
      creati.push(dove + '/' + nome);
    }
  }
  return creati.sort((a, b) => a.localeCompare(b, 'it'));
}

/** Riscrive un file di esempio con un contenuto diverso: come una nuova emissione dello stesso documento. */
export function modificaEsempio(cartella, relativo, testo) {
  fs.writeFileSync(path.join(cartella, relativo), contenuto(relativo, testo));
}

/**
 * Un archivio di esempio piu' grande, per la pagina Trasferimento: tre commesse, ognuna con
 * le sue discipline e qualche decina di documenti di peso diverso (da pochi KB a qualche MB),
 * come l'esportazione di un DMS vero.
 * @param {string} cartella  dove crearlo; se esiste viene svuotata
 * @returns {number} quanti file sono stati creati
 */
export function creaArchivioEsempio(cartella) {
  fs.rmSync(cartella, { recursive: true, force: true });
  const commesse = ['C-2024-015 Scuola Via Roma', 'C-2025-003 Palazzina Bianchi', 'C-2026-021 Viadotto Ragusa-Catania'];
  const discipline = {
    'Architettonico/Piante': ['PL', 'Pianta', '.pdf', 6], 'Architettonico/Prospetti': ['PR', 'Prospetto', '.pdf', 3],
    Strutture: ['ST', 'Tavola strutturale', '.dwg', 5], 'Impianti/Elettrico': ['EL', 'Schema elettrico', '.pdf', 4],
    'Impianti/Meccanico': ['ME', 'Schema meccanico', '.pdf', 3], 'Qualità/PCQ': ['PCQ', 'Piano controllo qualità', '.pdf', 5],
    'Contabilità/SAL': ['SAL', 'Stato avanzamento lavori', '.xlsx', 4], Contratti: ['CT', 'Contratto', '.pdf', 2],
  };
  let quanti = 0;
  commesse.forEach((commessa, c) => {
    for (const [dove, [sigla, nome, estensione, n]] of Object.entries(discipline)) {
      fs.mkdirSync(path.join(cartella, commessa, dove), { recursive: true });
      for (let i = 1; i <= n; i++) {
        const file = `${sigla}-${String(i * 10 + c).padStart(3, '0')} ${nome} ${i}${estensione}`;
        // peso deciso dal nome, non a caso: l'archivio e' identico a ogni creazione
        const kb = 4 + ((i * 37 + c * 91 + sigla.length * 13) % 60) * (sigla === 'ST' ? 40 : 6);
        const testa = contenuto(file, commessa + ' / ' + dove);
        fs.writeFileSync(path.join(cartella, commessa, dove, file), Buffer.concat([testa, Buffer.alloc(kb * 1024, (i + c) % 251)]));
        quanti++;
      }
    }
  });
  fs.mkdirSync(path.join(cartella, 'Da classificare'), { recursive: true });   // cartella vuota: deve comparire lo stesso
  return quanti;
}
