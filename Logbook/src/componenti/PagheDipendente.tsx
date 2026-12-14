// "><(((º> sabusabu <º)))><"
/**
 * Paga oraria per periodo nella scheda dipendente (30/11/2026, solo HR). Richiesta dell'utente: una paga
 * diversa per periodo, «da gennaio a settembre paga X, da ottobre a febbraio dell'anno dopo paga Y».
 * Una riga per periodo: dal mese, al mese (vuoto = in corso), costo lordo obbligatorio, paga netta facoltativa.
 * Regole e messaggi in comune/paghe.ts (gli stessi del server); qui solo i campi.
 * Il mese si sceglie con mese + anno e non con <input type="month">: Firefox, il browser dell'ufficio,
 * non ha il selettore del mese e mostrerebbe una casella di testo da riempire a mano.
 */
import { aggiungiPeriodo, meseLeggibile, pagaDelMese, RE_MESE_PAGA } from '../../comune/paghe';
import { Campo, classiInput, Pulsante } from './ui';

/** Riga del modulo: testi come nei campi ("AAAA-MM", importi "27,80"). `chiave` solo per React. */
export type RigaPaga = { chiave: number; dalMese: string; alMese: string; lordo: string; netto: string };

const MESI = ['Gen', 'Feb', 'Mar', 'Apr', 'Mag', 'Giu', 'Lug', 'Ago', 'Set', 'Ott', 'Nov', 'Dic'];
let prossimaChiave = 1;
export const nuovaRiga = (dalMese = '', alMese = '', lordo = '', netto = ''): RigaPaga => ({ chiave: prossimaChiave++, dalMese, alMese, lordo, netto });

/**
 * Mese + anno → "AAAA-MM" (anche a metà, es. "-10": il controllo lo segnala come mese non valido). Usato anche
 * dalle tariffe per progetto del timesheet (TariffeProgetto.tsx).
 */
export function CampoMese({ valore, onChange, vuoto, errore, etichetta }: { valore: string; onChange: (v: string) => void; vuoto?: string; errore?: string; etichetta: string }) {
  const [anno = '', mese = ''] = valore.split('-');
  const componi = (a: string, m: string) => onChange(a || m ? `${a}-${m}` : '');
  return (
    <div className="flex gap-1.5">
      <select aria-label={`${etichetta}: mese`} className={`${classiInput(errore)} w-[5.5rem]`} value={mese} onChange={(e) => componi(anno, e.target.value)}>
        <option value="">{vuoto ?? '—'}</option>
        {MESI.map((n, i) => (
          <option key={n} value={String(i + 1).padStart(2, '0')}>{n}</option>
        ))}
      </select>
      <input
        aria-label={`${etichetta}: anno`}
        inputMode="numeric"
        maxLength={4}
        placeholder="anno"
        className={`${classiInput(errore)} w-[4.5rem] text-right`}
        value={anno}
        onChange={(e) => componi(e.target.value.replace(/\D/g, ''), mese)}
      />
    </div>
  );
}

export function PagheDipendente({ righe, onChange, errori, oggi }: { righe: RigaPaga[]; onChange: (r: RigaPaga[]) => void; errori: Record<string, string>; oggi: string }) {
  const err = (i: number, campo: string) => errori[`paghe.${i}.${campo}`];
  const cambia = (chiave: number, campo: keyof Omit<RigaPaga, 'chiave'>, valore: string) => onChange(righe.map((r) => (r.chiave === chiave ? { ...r, [campo]: valore } : r)));
  // paga in corso, per la riga di riepilogo (solo righe complete)
  const complete = righe.filter((r) => RE_MESE_PAGA.test(r.dalMese)).map((r) => ({ ...r, alMese: RE_MESE_PAGA.test(r.alMese) ? r.alMese : null, lordoCent: 0, nettoCent: null }));
  const inCorso = pagaDelMese(complete, oggi.slice(0, 7));

  return (
    <div>
      <p className="mb-3 text-xs text-gray-500">
        Una riga per periodo, da un mese a un mese compresi; l'ultimo può restare <em>in corso</em>. Il costo di ogni giornata usa la
        paga del suo mese. Costo lordo (costo aziendale) obbligatorio, paga netta facoltativa.
      </p>
      {righe.length === 0 && <p className="mb-3 text-sm italic text-gray-500">Nessuna paga: le ore di questo dipendente non hanno costo nei report.</p>}
      <div className="space-y-2">
        {righe.map((r, i) => (
          <div key={r.chiave} className="flex flex-wrap items-start gap-3 rounded border border-gray-200 p-2.5 [&>*]:min-w-0">
            <Campo etichetta="Dal mese" obbligatorio errore={err(i, 'dalMese')}>
              <CampoMese etichetta="Dal mese" valore={r.dalMese} errore={err(i, 'dalMese')} onChange={(v) => cambia(r.chiave, 'dalMese', v)} />
            </Campo>
            <Campo etichetta="Al mese" errore={err(i, 'alMese')} aiuto="Vuoto = in corso">
              <CampoMese etichetta="Al mese" vuoto="in corso" valore={r.alMese} errore={err(i, 'alMese')} onChange={(v) => cambia(r.chiave, 'alMese', v)} />
            </Campo>
            <Campo etichetta="Costo lordo (€/ora)" obbligatorio errore={err(i, 'lordoCent')} className="w-[9rem]">
              <input inputMode="decimal" aria-label="Costo lordo (€/ora)" className={`${classiInput(err(i, 'lordoCent'))} text-right`} value={r.lordo} onChange={(e) => cambia(r.chiave, 'lordo', e.target.value)} />
            </Campo>
            <Campo etichetta="Paga netta (€/ora)" errore={err(i, 'nettoCent')} className="w-[9rem]">
              <input inputMode="decimal" aria-label="Paga netta (€/ora)" className={`${classiInput(err(i, 'nettoCent'))} text-right`} value={r.netto} onChange={(e) => cambia(r.chiave, 'netto', e.target.value)} />
            </Campo>
            <Pulsante className="mt-6" onClick={() => onChange(righe.filter((x) => x.chiave !== r.chiave))} aria-label={`Togli il periodo ${i + 1}`}>
              Togli
            </Pulsante>
          </div>
        ))}
      </div>
      {errori.paghe && <p className="mt-2 text-sm text-errore">{errori.paghe}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Pulsante onClick={() => onChange(aggiungiPeriodo(righe, oggi.slice(0, 7), (dal) => nuovaRiga(dal)))}>+ Aggiungi periodo</Pulsante>
        <span className="text-xs text-gray-500">
          {inCorso ? `In corso a ${meseLeggibile(oggi.slice(0, 7))}: il periodo che comincia a ${meseLeggibile(inCorso.dalMese)}` : `Nessun periodo copre ${meseLeggibile(oggi.slice(0, 7))}`}
        </span>
      </div>
    </div>
  );
}
