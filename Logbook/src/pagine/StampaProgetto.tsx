// "><(((º> sabusabu <º)))><"
/**
 * Stampa del progetto con tutti i dati e i costi (11/12/2026, richiesta: «la possibilità di
 * stampare il progetto con tutti i dati e i costi», per la versione installata e per quella online).
 *
 * Pagina /progetti/:id/stampa, solo amministratori (in App.tsx dentro <SoloAdmin>: ci sono i costi
 * orari, dati riservati di HR). Ci si arriva dal pulsante "Stampa progetto" della pagina del
 * progetto (pagine/SchedaProgetto.tsx). A schermo è un foglio A4 da controllare; "Stampa / PDF"
 * apre la stampa del browser (anche "Salva come PDF"). In stampa spariscono menu, intestazione e
 * comandi (.no-print in src/index.css) e il foglio va in A4 verticale (@page scheda).
 *
 * Contenuto, tutto da una chiamata sola GET /api/costi-progetti/:id/scheda
 * (server/rotte/costi-progetti.ts):
 * - dati del progetto (codice, cliente, stato, date, ore massime, commessa SkyTower, descrizione,
 *   avanzamento dichiarato);
 * - riepilogo dei costi: ore lavorate, manodopera lorda e netta, note spese (approvate e
 *   rimborsate), costo totale, confronto col preventivo;
 * - dipendenti assegnati; manodopera per dipendente e per mese; note spese una per una;
 * - documentazione e note del progetto (si possono togliere dalla stampa con le spunte).
 */
import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { formattaData, oggiIso } from '../../comune/date';
import { formattaEuro } from '../../comune/importi';
import { formattaOre } from '../../comune/orari';
import { useAuth } from '../auth';
import { Icona } from '../componenti/icone';
import { Avviso, Caricamento, Pulsante } from '../componenti/ui';
import { conPercorso } from '../percorso';
import type { Progetto } from '../tipi';
import { usaDati } from '../usaDati';

type Stato = Progetto['stato'];
type StatoSpesa = 'RICHIESTA' | 'APPROVATA' | 'RIFIUTATA' | 'RIMBORSATA';
type Scheda = {
  progetto: {
    id: number; codice: string; nome: string; cliente: string | null; stato: Stato; dataInizio: string; dataFine: string | null;
    maxMinutiGiorno: number | null; descrizione: string | null; commessaSkytower: string | null; colore: string | null;
  };
  assegnati: { id: number; nome: string; cognome: string; matricola: string; mansione: string | null; stato: string; caposquadra: boolean }[];
  manodopera: {
    minuti: number; costoLordoCent: number; costoNettoCent: number; senzaCosto: number; primoGiorno: string | null; ultimoGiorno: string | null;
    perDipendente: { dipendenteId: number; nome: string; minuti: number; costoOrarioLordoCent: number | null; costoOrarioVaria: boolean; costoLordoCent: number | null; costoNettoCent: number | null }[];
    perMese: { mese: string; minuti: number; costoLordoCent: number; costoNettoCent: number }[];
  };
  preventivo: { manodoperaCent: number | null; ore: number | null; percentualeCosto: number | null; percentualeOre: number | null };
  noteSpese: {
    elenco: { id: number; data: string; categoria: string; descrizione: string; importoCent: number; stato: StatoSpesa; dipendente: string }[];
    approvateCent: number; rimborsateCent: number; inAttesaCent: number; rifiutateCent: number;
  };
  costi: { manodoperaLordoCent: number; manodoperaNettoCent: number; noteSpeseCent: number; totaleCent: number };
  avanzamento: { percentuale: number; data: string } | null;
  documentazione: { id: number; data: string; titolo: string; nota: string | null; percentuale: number | null; conFile: boolean; autore: string }[];
  note: { id: number; testo: string; creatoIl: string; autore: string }[];
};

const STATI_PROGETTO: Record<Stato, string> = { ATTIVO: 'Attivo', SOSPESO: 'Sospeso', CHIUSO: 'Chiuso' };
const STATI_SPESA: Record<StatoSpesa, string> = { RICHIESTA: 'In attesa', APPROVATA: 'Approvata', RIFIUTATA: 'Rifiutata', RIMBORSATA: 'Rimborsata' };
const CATEGORIE: Record<string, string> = { VITTO: 'Vitto', ALLOGGIO: 'Alloggio', TRASPORTO: 'Trasporto', CARBURANTE: 'Carburante', MATERIALE: 'Materiale', ALTRO: 'Altro' };
const nomeMese = (m: string) => new Intl.DateTimeFormat('it-IT', { month: 'long', year: 'numeric' }).format(new Date(`${m}-15T12:00:00`));
const ore = (minuti: number) => `${formattaOre(minuti)} h`;
const percento = (p: number | null) => (p == null ? '' : ` (${p.toLocaleString('it-IT')}%)`);

/** Titolo di sezione del foglio. */
function Sezione({ titolo, children, nota }: { titolo: string; children: ReactNode; nota?: ReactNode }) {
  return (
    <section className="sezione-stampa mt-5">
      <h2 className="mb-1.5 border-b-2 border-marchio pb-0.5 font-display text-[1.02rem] font-medium text-marchio">{titolo}</h2>
      {children}
      {nota && <p className="mt-1 text-[0.72rem] text-gray-500">{nota}</p>}
    </section>
  );
}

/** Coppia etichetta / valore dei dati del progetto. */
const Dato = ({ etichetta, children, largo }: { etichetta: string; children: ReactNode; largo?: boolean }) => (
  <div className={largo ? 'col-span-full' : ''}>
    <dt className="font-ui text-[0.66rem] font-semibold uppercase tracking-[0.05em] text-gray-500">{etichetta}</dt>
    <dd className="whitespace-pre-line text-[0.86rem] text-testo-forte">{children || '—'}</dd>
  </div>
);

/** Riquadro del riepilogo dei costi. */
const Cifra = ({ etichetta, valore, dettaglio, forte }: { etichetta: string; valore: string; dettaglio?: string; forte?: boolean }) => (
  <div className={`rounded border px-3 py-2 ${forte ? 'border-marchio bg-ghiaccio' : 'border-gray-200'}`}>
    <div className="font-ui text-[0.66rem] font-semibold uppercase tracking-[0.05em] text-gray-500">{etichetta}</div>
    <div className={`cifre font-display text-[1.1rem] font-medium leading-tight ${forte ? 'text-marchio' : 'text-testo-forte'}`}>{valore}</div>
    {dettaglio && <div className="text-[0.7rem] text-gray-500">{dettaglio}</div>}
  </div>
);

const th = 'border-b border-gray-300 px-1.5 py-1 text-left font-semibold';
const td = 'border-b border-gray-100 px-1.5 py-0.5 align-top';
const destra = 'text-right whitespace-nowrap';

export function StampaProgetto() {
  const { id } = useParams();
  const { utente } = useAuth();
  const { dati, errore } = usaDati<Scheda>(`/api/costi-progetti/${id}/scheda`);
  // Parti facoltative della stampa: documentazione e note possono essere lunghe.
  const [conDocumentazione, setConDocumentazione] = useState(true);
  const [conNote, setConNote] = useState(true);

  if (errore) return <Avviso tipo="errore">{errore}</Avviso>;
  if (!dati) return <Caricamento testo="Preparazione della stampa…" />;
  const { progetto: p, manodopera: m, preventivo: prev, noteSpese: ns, costi } = dati;
  const totaleSpese = ns.elenco.reduce((t, s) => t + s.importoCent, 0);
  // La colonna del ruolo serve solo se nel progetto c'è almeno un caposquadra.
  const conCaposquadra = dati.assegnati.some((a) => a.caposquadra);
  // Note spese fuori dal costo, solo le voci che ci sono.
  const escluse = [ns.inAttesaCent ? `in attesa ${formattaEuro(ns.inAttesaCent)}` : '', ns.rifiutateCent ? `rifiutate ${formattaEuro(ns.rifiutateCent)}` : ''].filter(Boolean).join(', ');

  return (
    <>
      {/* Comandi: solo a schermo. */}
      <div className="no-print mb-4 flex flex-wrap items-center gap-3">
        <Link to={`/progetti/${p.id}`} className="text-sm text-marchio hover:underline">
          ← Torna al progetto
        </Link>
        <span className="flex-1" />
        <label className="flex items-center gap-1.5 text-sm">
          <input type="checkbox" checked={conDocumentazione} onChange={(e) => setConDocumentazione(e.target.checked)} /> Documentazione
        </label>
        <label className="flex items-center gap-1.5 text-sm">
          <input type="checkbox" checked={conNote} onChange={(e) => setConNote(e.target.checked)} /> Note del progetto
        </label>
        <Pulsante variante="primario" onClick={() => window.print()}>
          <Icona nome="stampa" dimensione={16} /> Stampa / PDF
        </Pulsante>
      </div>

      {/* Il foglio: a schermo largo come un A4, in stampa la pagina intera. */}
      <article className="stampa-scheda mx-auto max-w-[210mm] bg-white p-6 text-gray-800 shadow-[0_4px_24px_rgba(12,69,119,0.10)] sm:p-10">
        {/* Intestazione del foglio: un div e non <header>, perché in stampa src/index.css nasconde ogni
            <header> (quello dell'app con utente ed Esci). */}
        <div className="flex items-start justify-between gap-4 border-b border-gray-200 pb-3">
          <div>
            <div className="sopratitolo">Scheda progetto</div>
            <h1 className="font-display text-[1.5rem] font-medium leading-tight text-testo-forte">
              {p.codice} · {p.nome}
            </h1>
            <p className="text-sm text-gray-600">{[p.cliente, STATI_PROGETTO[p.stato]].filter(Boolean).join(' · ')}</p>
          </div>
          <div className="shrink-0 text-right">
            <img src={conPercorso('/logo-cosedil.png')} alt="Cosedil" className="ml-auto h-10 w-auto" />
            <p className="mt-1 text-[0.7rem] text-gray-500">
              Copilota · stampata il {formattaData(oggiIso())}
              {utente ? ` da ${utente.nomeVisualizzato}` : ''}
            </p>
          </div>
        </div>

        <Sezione titolo="Dati del progetto">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
            <Dato etichetta="Codice">{p.codice}</Dato>
            <Dato etichetta="Cliente">{p.cliente}</Dato>
            <Dato etichetta="Stato">{STATI_PROGETTO[p.stato]}</Dato>
            <Dato etichetta="Commessa SkyTower">{p.commessaSkytower}</Dato>
            <Dato etichetta="Inizio">{formattaData(p.dataInizio)}</Dato>
            <Dato etichetta="Fine">{p.dataFine ? formattaData(p.dataFine) : 'non prevista'}</Dato>
            <Dato etichetta="Ore massime al giorno">{p.maxMinutiGiorno ? `${formattaOre(p.maxMinutiGiorno)} per dipendente` : 'nessun limite'}</Dato>
            <Dato etichetta="Avanzamento dichiarato">{dati.avanzamento ? `${dati.avanzamento.percentuale}% al ${formattaData(dati.avanzamento.data)}` : 'non dichiarato'}</Dato>
            <Dato etichetta="Ore registrate">{m.primoGiorno ? `dal ${formattaData(m.primoGiorno)} al ${formattaData(m.ultimoGiorno!)}` : 'nessuna'}</Dato>
            <Dato etichetta="Dipendenti assegnati">{String(dati.assegnati.length)}</Dato>
            <Dato etichetta="Descrizione" largo>{p.descrizione}</Dato>
          </dl>
        </Sezione>

        <Sezione
          titolo="Riepilogo dei costi"
          nota={
            <>
              Manodopera: ore registrate × paga oraria del dipendente nel mese di ogni giornata. Note spese: solo approvate e rimborsate
              {ns.inAttesaCent ? `; in attesa di decisione ${formattaEuro(ns.inAttesaCent)}, non contate` : ''}.
              {m.senzaCosto > 0 && ` Attenzione: ${m.senzaCosto === 1 ? '1 dipendente ha' : `${m.senzaCosto} dipendenti hanno`} ore in mesi senza paga oraria, quindi la manodopera è parziale.`}
            </>
          }
        >
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            <Cifra etichetta="Ore lavorate" valore={ore(m.minuti)} dettaglio={prev.ore ? `su ${prev.ore.toLocaleString('it-IT')} h preventivate${percento(prev.percentualeOre)}` : undefined} />
            <Cifra etichetta="Manodopera lorda" valore={formattaEuro(costi.manodoperaLordoCent)} dettaglio={prev.manodoperaCent ? `su ${formattaEuro(prev.manodoperaCent)} di preventivo${percento(prev.percentualeCosto)}` : undefined} />
            <Cifra etichetta="Manodopera netta" valore={formattaEuro(costi.manodoperaNettoCent)} dettaglio="paga netta, dove indicata" />
            <Cifra etichetta="Note spese" valore={formattaEuro(costi.noteSpeseCent)} dettaglio={`${ns.elenco.filter((s) => s.stato === 'APPROVATA' || s.stato === 'RIMBORSATA').length} approvate o rimborsate`} />
            <Cifra etichetta="Costo totale" valore={formattaEuro(costi.totaleCent)} dettaglio="manodopera lorda + note spese" forte />
          </div>
        </Sezione>

        <Sezione titolo={`Dipendenti assegnati (${dati.assegnati.length})`}>
          {dati.assegnati.length === 0 ? (
            <p className="text-sm text-gray-500">Nessun dipendente assegnato.</p>
          ) : (
            <table className="cifre w-full text-[0.8rem]">
              <thead>
                <tr>
                  <th className={th}>Dipendente</th>
                  <th className={th}>Matricola</th>
                  <th className={th}>Mansione</th>
                  {conCaposquadra && <th className={th}>Ruolo nel progetto</th>}
                </tr>
              </thead>
              <tbody>
                {dati.assegnati.map((a) => (
                  <tr key={a.id}>
                    <td className={td}>
                      {a.cognome} {a.nome}
                      {a.stato !== 'ATTIVO' && <span className="text-gray-500"> (non più attivo)</span>}
                    </td>
                    <td className={td}>{a.matricola}</td>
                    <td className={td}>{a.mansione ?? ''}</td>
                    {conCaposquadra && <td className={td}>{a.caposquadra ? 'Caposquadra' : ''}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Sezione>

        <Sezione titolo="Manodopera per dipendente">
          {m.perDipendente.length === 0 ? (
            <p className="text-sm text-gray-500">Nessuna ora registrata sul progetto.</p>
          ) : (
            <table className="cifre w-full text-[0.8rem]">
              <thead>
                <tr>
                  <th className={th}>Dipendente</th>
                  <th className={`${th} ${destra}`}>Ore</th>
                  <th className={`${th} ${destra}`}>Costo orario lordo</th>
                  <th className={`${th} ${destra}`}>Costo lordo</th>
                  <th className={`${th} ${destra}`}>Costo netto</th>
                </tr>
              </thead>
              <tbody>
                {m.perDipendente.map((d) => (
                  <tr key={d.dipendenteId}>
                    <td className={td}>{d.nome}</td>
                    <td className={`${td} ${destra}`}>{formattaOre(d.minuti)}</td>
                    <td className={`${td} ${destra}`}>{d.costoOrarioVaria ? 'varia nel tempo' : d.costoOrarioLordoCent != null ? formattaEuro(d.costoOrarioLordoCent) : 'non indicata'}</td>
                    <td className={`${td} ${destra}`}>{formattaEuro(d.costoLordoCent)}</td>
                    <td className={`${td} ${destra}`}>{d.costoNettoCent ? formattaEuro(d.costoNettoCent) : '—'}</td>
                  </tr>
                ))}
                <tr className="font-semibold">
                  <td className={td}>Totale</td>
                  <td className={`${td} ${destra}`}>{formattaOre(m.minuti)}</td>
                  <td className={td} />
                  <td className={`${td} ${destra}`}>{formattaEuro(m.costoLordoCent)}</td>
                  <td className={`${td} ${destra}`}>{formattaEuro(m.costoNettoCent)}</td>
                </tr>
              </tbody>
            </table>
          )}
        </Sezione>

        {m.perMese.length > 0 && (
          <Sezione titolo="Manodopera per mese">
            <table className="cifre w-full text-[0.8rem]">
              <thead>
                <tr>
                  <th className={th}>Mese</th>
                  <th className={`${th} ${destra}`}>Ore</th>
                  <th className={`${th} ${destra}`}>Costo lordo</th>
                  <th className={`${th} ${destra}`}>Costo netto</th>
                </tr>
              </thead>
              <tbody>
                {m.perMese.map((r) => (
                  <tr key={r.mese}>
                    <td className={`${td} capitalize`}>{nomeMese(r.mese)}</td>
                    <td className={`${td} ${destra}`}>{formattaOre(r.minuti)}</td>
                    <td className={`${td} ${destra}`}>{formattaEuro(r.costoLordoCent)}</td>
                    <td className={`${td} ${destra}`}>{r.costoNettoCent ? formattaEuro(r.costoNettoCent) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Sezione>
        )}

        <Sezione titolo={`Note spese (${ns.elenco.length})`}>
          {ns.elenco.length === 0 ? (
            <p className="text-sm text-gray-500">Nessuna nota spese collegata al progetto.</p>
          ) : (
            <table className="cifre w-full text-[0.8rem]">
              <thead>
                <tr>
                  <th className={th}>Data</th>
                  <th className={th}>Dipendente</th>
                  <th className={th}>Categoria</th>
                  <th className={th}>Descrizione</th>
                  <th className={th}>Stato</th>
                  <th className={`${th} ${destra}`}>Importo</th>
                </tr>
              </thead>
              <tbody>
                {ns.elenco.map((s) => (
                  <tr key={s.id} className={s.stato === 'RIFIUTATA' ? 'text-gray-400 line-through' : ''}>
                    <td className={`${td} whitespace-nowrap`}>{formattaData(s.data)}</td>
                    <td className={td}>{s.dipendente}</td>
                    <td className={td}>{CATEGORIE[s.categoria] ?? s.categoria}</td>
                    <td className={td}>{s.descrizione}</td>
                    <td className={td}>{STATI_SPESA[s.stato]}</td>
                    <td className={`${td} ${destra}`}>{formattaEuro(s.importoCent)}</td>
                  </tr>
                ))}
                <tr className="font-semibold">
                  <td className={td} colSpan={5}>Contate nel costo (approvate e rimborsate)</td>
                  <td className={`${td} ${destra}`}>{formattaEuro(costi.noteSpeseCent)}</td>
                </tr>
                {totaleSpese !== costi.noteSpeseCent && (
                  <tr className="text-gray-500">
                    <td className={td} colSpan={5}>
                      Tutte le note, comprese quelle non contate ({escluse})
                    </td>
                    <td className={`${td} ${destra}`}>{formattaEuro(totaleSpese)}</td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </Sezione>

        {conDocumentazione && (
          <Sezione titolo={`Documentazione (${dati.documentazione.length})`}>
            {dati.documentazione.length === 0 ? (
              <p className="text-sm text-gray-500">Nessuna documentazione.</p>
            ) : (
              <table className="cifre w-full text-[0.8rem]">
                <thead>
                  <tr>
                    <th className={th}>Giorno</th>
                    <th className={th}>Titolo e nota</th>
                    <th className={`${th} ${destra}`}>Avanz.</th>
                    <th className={th}>Autore</th>
                    <th className={th}>File</th>
                  </tr>
                </thead>
                <tbody>
                  {dati.documentazione.map((d) => (
                    <tr key={d.id}>
                      <td className={`${td} whitespace-nowrap`}>{formattaData(d.data)}</td>
                      <td className={td}>
                        <span className="font-medium">{d.titolo}</span>
                        {d.nota && <span className="block text-gray-600">{d.nota}</span>}
                      </td>
                      <td className={`${td} ${destra}`}>{d.percentuale != null ? `${d.percentuale}%` : ''}</td>
                      <td className={td}>{d.autore}</td>
                      <td className={td}>{d.conFile ? 'sì' : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Sezione>
        )}

        {conNote && dati.note.length > 0 && (
          <Sezione titolo={`Note del progetto (${dati.note.length})`}>
            <ul className="space-y-1.5 text-[0.82rem]">
              {dati.note.map((n) => (
                <li key={n.id} className="border-l-2 border-gray-200 pl-2">
                  <span className="whitespace-pre-line">{n.testo}</span>
                  <span className="block text-[0.7rem] text-gray-500">
                    {n.autore}, {formattaData(n.creatoIl.slice(0, 10))}
                  </span>
                </li>
              ))}
            </ul>
          </Sezione>
        )}

        <footer className="mt-6 border-t border-gray-200 pt-2 text-[0.68rem] text-gray-500">
          Documento riservato: contiene costi orari e importi. Cosedil S.p.A. · Copilota, scheda del progetto {p.codice}.
        </footer>
      </article>
    </>
  );
}
