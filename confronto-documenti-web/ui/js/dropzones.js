// "><(((º> sabusabu <º)))><"
// dropzones.js — gestione drag&drop / click delle due aree di caricamento file.
import { $, fmtSize } from './dom.js';
import { state } from './state.js';

// Estensioni accettate. Tenere allineata a IMAGE/PDF/DOCX/TEXT_EXTS in
// confronta_pdf.py: qui è solo un filtro UX, il server è la validazione vera.
// Documenti firmati digitalmente: il server apre la busta e verifica la firma
// (apri_busta in server.py), poi confronta il documento contenuto:
//   .p7m = busta CAdES col documento e le firme;
//   .tsd / .m7m = la stessa busta con la marca temporale accanto (Dike, ArubaSign).
// I PDF firmati DENTRO (PAdES) sono normali .pdf: la firma la trova il server.
export const ALLOWED = ['.pdf', '.png', '.jpg', '.jpeg', '.tif', '.tiff', '.bmp',
                        '.webp', '.gif', '.docx', '.txt', '.md', '.csv', '.p7m', '.tsd', '.m7m',
                        // Excel: .xlsx/.xlsm si confrontano (un foglio = una pagina); gli altri si lasciano
                        // passare perché il server dica cosa fare (salvarli come .xlsx)
                        '.xlsx', '.xlsm', '.xls', '.xlsb', '.ods'];

export const isAllowed = f => !!f && ALLOWED.some(ext => f.name.toLowerCase().endsWith(ext));

// Firma staccata (.p7s): dentro ci sono solo le firme, il documento firmato è un
// altro file, e il confronto prende un file per lato. Invece di ignorarlo in
// silenzio come un formato qualunque, si dice subito cosa caricare. Stesso testo
// di MSG_STACCATA in server.py, che resta il controllo vero (anche per SkyTower).
export const MSG_STACCATA = 'Firma staccata .p7s: serve anche il documento firmato. Caricare la busta .p7m oppure il PDF';
const isFirmaStaccata = f => !!f && f.name.toLowerCase().trimEnd().endsWith('.p7s');

const zones = {};   // 'a'|'b' → elemento della dropzone, registrato da wireDrop

// Mette un file nel lato `key` ('a'|'b'): valida l'estensione, salva il file
// nello state e aggiorna la card. Usata dalle dropzone e dal cassetto cartella
// (folder.js), che ascolta 'docs:change' per segnare i file scelti.
export function assignFile(key, f) {
  const zone = zones[key];
  if (!zone) return;
  if (isFirmaStaccata(f)) { alert('«' + f.name + '» — ' + MSG_STACCATA + '.'); return; }
  if (!isAllowed(f)) return;
  state[key] = f;
  zone.classList.add('filled');
  zone.querySelector('.fname').textContent = f.name;
  zone.querySelector('.fmeta').textContent = fmtSize(f.size) + ' · pronto';
  $('#go').disabled = !(state.a && state.b);   // abilita "Avvia" solo con entrambi i file
  document.dispatchEvent(new CustomEvent('docs:change'));
}

// Collega una dropzone allo stato. `id` = selettore del box, `key` = 'a'|'b'.
export function wireDrop(id, key) {
  const zone = $(id), input = zone.querySelector('input');
  zones[key] = zone;
  zone.addEventListener('click', () => input.click());                    // click sull'area = apri file picker
  input.addEventListener('change', () => {                                 // scelta dal picker
    assignFile(key, input.files[0]);
    input.value = '';   // così si può riscegliere lo stesso file (per esempio dopo l'avviso sul .p7s)
  });
  // dragover/leave: solo feedback visivo (.over); preventDefault serve a
  // permettere il drop (di default il browser aprirebbe il file).
  zone.addEventListener('dragover', e => { e.preventDefault(); zone.classList.add('over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('over'));
  zone.addEventListener('drop', e => {
    e.preventDefault(); zone.classList.remove('over');
    // File trascinato dal PC, oppure una riga del cassetto cartella (state.dragged).
    assignFile(key, e.dataTransfer.files[0] || state.dragged);
    state.dragged = null;
  });
}
