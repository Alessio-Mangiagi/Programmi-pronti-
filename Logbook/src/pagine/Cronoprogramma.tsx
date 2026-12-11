// "><(((º> sabusabu <º)))><"
/**
 * Cronoprogramma dei progetti (/cronoprogramma, solo HR), 11/12/2026, proposta di interfaccia 8:
 * ogni progetto è una barra dalla data di inizio a quella di fine, sopra una scala di mesi, con
 * la linea di oggi. Dentro la barra la parte più scura è l'avanzamento dichiarato; il bordo rosso
 * segna i progetti indietro (tempo trascorso oltre l'avanzamento di più di 10 punti, come
 * nell'elenco e nella pagina del progetto). Un progetto senza data di fine ha la barra che sfuma
 * fino al bordo della finestra.
 *
 * Finestra di 12 mesi che parte da 3 mesi fa, spostabile di 3 mesi; "Tutto il periodo" la allarga
 * dal primo inizio all'ultima fine. Si apre dal pulsante "Cronoprogramma" nella pagina Progetti.
 *
 * Dati: GET /api/progetti (date, stato, colore) e l'avanzamento dalla Dashboard (src/andamento.ts):
 * nessuna rotta nuova.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { aggiungiGiorni, dataIso, formattaData, giorniNelMese } from '../../comune/date';
import { formattaOre } from '../../comune/orari';
import { usaAndamento } from '../andamento';
import { useAuth } from '../auth';
import { coloreProgetto } from '../colori';
import { Icona } from '../componenti/icone';
import { giorniFra, tempoTrascorso } from '../componenti/IndicatoriProgetto';
import { Avviso, Caricamento, IntestazionePagina, StatoVuoto } from '../componenti/ui';
import type { Progetto } from '../tipi';
import { usaDati } from '../usaDati';

const NOMI_MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

/** Primo giorno del mese di `iso` spostato di `n` mesi. */
function inizioMese(iso: string, n = 0): string {
  const indice = Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1 + n;
  return dataIso(Math.floor(indice / 12), (indice % 12) + 1, 1);
}
/** Ultimo giorno del mese di `iso`. */
function fineMese(iso: string): string {
  const anno = Number(iso.slice(0, 4));
  const mese = Number(iso.slice(5, 7));
  return dataIso(anno, mese, giorniNelMese(anno, mese));
}

export function Cronoprogramma() {
  const { oggi } = useAuth();
  const { dati: progetti, errore } = usaDati<Progetto[]>('/api/progetti');
  const andamento = usaAndamento(true);
  const [spostamento, setSpostamento] = useState(0);
  const [tutto, setTutto] = useState(false);
  const [anche, setAnche] = useState<'aperti' | 'tutti'>('aperti');

  const visibili = useMemo(
    () => (progetti ?? []).filter((p) => anche === 'tutti' || p.stato !== 'CHIUSO').sort((a, b) => a.dataInizio.localeCompare(b.dataInizio) || a.codice.localeCompare(b.codice)),
    [progetti, anche],
  );

  // Finestra: 12 mesi da 3 mesi fa (± spostamento) oppure tutto il periodo dei progetti visibili.
  const finestra = useMemo(() => {
    if (tutto && visibili.length) {
      const primo = visibili.reduce((m, p) => (p.dataInizio < m ? p.dataInizio : m), oggi);
      const ultimo = visibili.reduce((m, p) => (p.dataFine && p.dataFine > m ? p.dataFine : m), oggi);
      return { da: inizioMese(primo), a: fineMese(ultimo) };
    }
    const da = inizioMese(oggi, -3 + spostamento);
    return { da, a: aggiungiGiorni(inizioMese(da, 12), -1) };
  }, [tutto, visibili, oggi, spostamento]);

  const durata = giorniFra(finestra.da, finestra.a) + 1;
  /** Posizione percentuale di un giorno nella finestra, tenuta fra 0 e 100. */
  const pos = (iso: string) => Math.min(100, Math.max(0, (giorniFra(finestra.da, iso) / durata) * 100));
  const mesi: { iso: string; sinistra: number; larghezza: number }[] = [];
  for (let m = finestra.da; m <= finestra.a; m = inizioMese(m, 1)) {
    mesi.push({ iso: m, sinistra: pos(m), larghezza: pos(inizioMese(m, 1)) - pos(m) });
  }
  const oggiDentro = oggi >= finestra.da && oggi <= finestra.a;

  return (
    <>
      <IntestazionePagina
        titolo="Cronoprogramma"
        sottotitolo="I progetti nel tempo: durata, avanzamento dichiarato e ritardi"
        azioni={
          <Link to="/progetti" className="text-sm text-marchio hover:underline">
            ← Elenco dei progetti
          </Link>
        }
      />
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <div className="flex items-center gap-1">
          <button type="button" disabled={tutto} className="rounded p-1.5 text-marchio hover:bg-ghiaccio disabled:opacity-30" onClick={() => setSpostamento((s) => s - 3)} aria-label="Tre mesi prima">
            <Icona nome="sinistra" dimensione={18} />
          </button>
          <span className="min-w-[11rem] text-center font-medium text-testo-forte">
            {NOMI_MESI[Number(finestra.da.slice(5, 7)) - 1]} {finestra.da.slice(0, 4)} – {NOMI_MESI[Number(finestra.a.slice(5, 7)) - 1]} {finestra.a.slice(0, 4)}
          </span>
          <button type="button" disabled={tutto} className="rounded p-1.5 text-marchio hover:bg-ghiaccio disabled:opacity-30" onClick={() => setSpostamento((s) => s + 3)} aria-label="Tre mesi dopo">
            <Icona nome="destra" dimensione={18} />
          </button>
        </div>
        <label className="flex cursor-pointer items-center gap-1.5 text-gray-700">
          <input type="checkbox" className="h-4 w-4 accent-[#0c4577]" checked={tutto} onChange={(e) => setTutto(e.target.checked)} />
          Tutto il periodo
        </label>
        <select aria-label="Quali progetti" className="rounded border border-gray-300 bg-white px-2 py-1.5" value={anche} onChange={(e) => setAnche(e.target.value as typeof anche)}>
          <option value="aperti">Attivi e sospesi</option>
          <option value="tutti">Anche i chiusi</option>
        </select>
        <span className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-600">
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-6 rounded-sm bg-marchio/35" /> durata</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-6 rounded-sm bg-marchio" /> avanzamento dichiarato</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-6 rounded-sm border-2 border-[#c0392b]" /> indietro</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-3 w-0.5 bg-[#c0392b]" /> oggi</span>
        </span>
      </div>

      {errore && <Avviso tipo="errore">{errore}</Avviso>}
      {!progetti && !errore && <Caricamento />}
      {progetti && visibili.length === 0 && (
        <div className="scheda px-3">
          <StatoVuoto icona="cronoprogramma" titolo="Nessun progetto da mostrare" testo="I progetti compaiono qui dalla data di inizio alla data di fine scritte nella loro pagina." />
        </div>
      )}
      {progetti && visibili.length > 0 && (
        <div className="scheda overflow-x-auto">
          <div className="min-w-[46rem]">
            {/* Scala dei mesi. */}
            <div className="flex border-b border-gray-200">
              <div className="w-56 shrink-0 px-3 py-2 font-ui text-[0.7rem] font-semibold uppercase tracking-[0.05em] text-gray-500">Progetto</div>
              <div className="relative h-9 flex-1">
                {mesi.map((m) => (
                  <span key={m.iso} className="absolute inset-y-0 border-l border-gray-200 pl-1 pt-2 text-[0.7rem] text-gray-500" style={{ left: `${m.sinistra}%`, width: `${m.larghezza}%` }}>
                    {NOMI_MESI[Number(m.iso.slice(5, 7)) - 1]}
                    {m.iso.slice(5, 7) === '01' || m.iso === finestra.da ? ` ${m.iso.slice(2, 4)}` : ''}
                  </span>
                ))}
              </div>
            </div>
            {visibili.map((p) => {
              const a = andamento?.progetti.get(p.id);
              const fatto = a?.avanzamento?.percentuale ?? null;
              const tempo = tempoTrascorso(p.dataInizio, p.dataFine, oggi);
              const indietro = p.stato !== 'CHIUSO' && fatto != null && tempo != null && tempo - fatto > 10;
              const fine = p.dataFine ?? finestra.a;
              const fuori = fine < finestra.da || p.dataInizio > finestra.a;
              const sinistra = pos(p.dataInizio);
              const larghezza = Math.max(0.6, pos(aggiungiGiorni(fine, 1)) - sinistra);
              const colore = coloreProgetto(p);
              // Riempimento: il giorno a cui arriva l'avanzamento sulla durata intera (inizio + fatto% della durata),
              // riportato sulla parte di barra visibile; così regge anche se l'inizio è fuori dalla finestra.
              // Senza data di fine la durata non si sa: niente riempimento, la percentuale resta nell'etichetta.
              const arrivo = fatto != null && p.dataFine ? aggiungiGiorni(p.dataInizio, Math.round((fatto / 100) * (giorniFra(p.dataInizio, p.dataFine) + 1))) : null;
              const riempimento = arrivo ? Math.min(100, Math.max(0, ((pos(arrivo) - sinistra) / larghezza) * 100)) : null;
              const etichetta = [fatto != null ? `${fatto}%` : null, a?.minutiMese ? `${formattaOre(a.minutiMese)} h nel mese` : null, p.stato === 'SOSPESO' ? 'sospeso' : null].filter(Boolean).join(' · ');
              const titolo = `${p.codice} · dal ${formattaData(p.dataInizio)}${p.dataFine ? ` al ${formattaData(p.dataFine)}` : ', senza data di fine'}${fatto != null ? ` · avanzamento ${fatto}%` : ''}${tempo != null ? ` · tempo ${tempo}%` : ''}${indietro ? ' · indietro' : ''}`;
              return (
                <div key={p.id} className="flex border-b border-gray-100 last:border-0 hover:bg-ghiaccio/40">
                  <div className="w-56 shrink-0 px-3 py-1.5">
                    <Link to={`/progetti/${p.id}`} className="flex items-center gap-1.5 font-medium text-testo-forte hover:text-marchio hover:underline">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: colore }} />
                      <span className="truncate">{p.codice}</span>
                    </Link>
                    <span className="block truncate text-xs text-gray-500" title={p.nome}>
                      {p.nome}
                    </span>
                  </div>
                  <div className="relative flex-1">
                    {/* Linee dei mesi e di oggi. */}
                    {mesi.map((m) => (
                      <span key={m.iso} className="absolute inset-y-0 border-l border-gray-100" style={{ left: `${m.sinistra}%` }} />
                    ))}
                    {oggiDentro && <span className="absolute inset-y-0 z-[1] w-0.5 bg-[#c0392b]/70" style={{ left: `${pos(oggi)}%` }} title={`Oggi, ${formattaData(oggi)}`} />}
                    {fuori ? (
                      <span className="absolute inset-y-0 flex items-center px-2 text-xs text-gray-400" style={p.dataInizio > finestra.a ? { right: 0 } : { left: 0 }}>
                        {p.dataInizio > finestra.a ? `inizia il ${formattaData(p.dataInizio)} →` : `← finito il ${formattaData(fine)}`}
                      </span>
                    ) : (
                      <Link
                        to={`/progetti/${p.id}`}
                        title={titolo}
                        className={`absolute top-1/2 flex h-6 -translate-y-1/2 items-center overflow-hidden rounded ${indietro ? 'ring-2 ring-[#c0392b]' : ''} ${p.stato === 'SOSPESO' ? 'opacity-60' : ''}`}
                        style={{
                          left: `${sinistra}%`,
                          width: `${larghezza}%`,
                          // Senza data di fine la barra sfuma verso il bordo della finestra.
                          background: p.dataFine ? `${colore}55` : `linear-gradient(to right, ${colore}55 70%, ${colore}00)`,
                        }}
                      >
                        {riempimento != null && <span className="absolute inset-y-0 left-0" style={{ width: `${riempimento}%`, backgroundColor: colore }} />}
                        {/* Etichetta su fondo bianco: leggibile sia sulla parte scura (avanzamento) sia su quella chiara. */}
                        {etichetta && <span className="relative ml-1 truncate rounded bg-white/90 px-1.5 text-[0.68rem] font-semibold leading-4 text-testo-forte">{etichetta}</span>}
                      </Link>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
