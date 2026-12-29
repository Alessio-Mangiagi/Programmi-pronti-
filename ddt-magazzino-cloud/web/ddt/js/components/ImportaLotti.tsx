// "><(((º> sabusabu <º)))><"
/**
 * ImportaLotti.tsx — vista «A lotti» della scheda Importa (21/12/2026).
 *
 * Perché esiste. Con Gemini i PDF lunghi vanno divisi in parti (oltre 20-25 DDT salta delle righe): nella
 * vista classica c'è una sola casella per la risposta, quindi con quattro parti si perde il conto di
 * quale è stata letta e quale no. Qui ogni PDF è una riga di un elenco con il suo stato: in coda →
 * prompt copiato → letta → Excel scaricato / nel paniere.
 *
 * Fa le stesse cose della vista classica, con gli stessi passaggi del programma:
 *   - tipo di documento (preset e prompt personalizzati) e «Costruisci prompt»;
 *   - «Leggi» copia il prompt e apre Gemini (lo fa app.tsx: stessa funzione della vista classica);
 *   - la risposta si incolla dagli appunti o a mano, e viene controllata subito;
 *   - «Anteprima» apre l'anteprima di sempre (controlli, doppioni, scarico dell'Excel con salvataggio
 *     nella commessa e carico in magazzino, oppure «metti nel paniere»);
 *   - «Metti nel paniere» porta tutte le parti lette nel paniere qui sotto, dove si uniscono in un Excel.
 *
 * Come si inserisce: app.tsx la mostra al posto di ImportTab quando la vista scelta è «A lotti». È un
 * componente a sé (non definito dentro App) perché App ridisegna tutto a ogni cambio di stato: dentro,
 * l'elenco si rimonterebbe e la risposta in corso di incolla andrebbe persa. L'elenco resta nel browser
 * (localStorage 'cosedil-lotto') per riprendere dopo una pausa. Il PDF non lascia il PC: serve solo il nome.
 * L'esito di una riga (Excel scaricato, messa nel paniere dall'anteprima) arriva da app.tsx con l'evento
 * 'lotto-esito'.
 */
import React from 'react';
import { S } from '../styles';
import { leggiRisposta, riassuntoRisposta } from '../rispostaJson';
import { aggiungiAlPaniere } from './PaniereTab';

interface PromptVoce { id: string; label: string; description: string; text: string; custom?: boolean }

type Stato = 'coda' | 'attesa' | 'letta';
interface Riga {
  id: string;
  /** Nome del PDF ('' = lettura senza file: il nome lo riporta Gemini nel JSON). */
  nome: string;
  stato: Stato;
  json?: string;
  righe?: number;
  fogli?: number;
  totale?: string;
  esito?: 'scaricato' | 'paniere';
}

const CHIAVE = 'cosedil-lotto';
const BLU = '#0c4577';
const VERDE = '#2f7d48';

function carica(): { promptId: string; righe: Riga[] } {
  try {
    const s = JSON.parse(localStorage.getItem(CHIAVE) || 'null');
    if (s && Array.isArray(s.righe)) return { promptId: String(s.promptId || ''), righe: s.righe };
  } catch { /* elenco rovinato: si riparte vuoti */ }
  return { promptId: '', righe: [] };
}

const nuovoId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const pillola = (sfondo: string, colore: string): React.CSSProperties => ({
  display: 'inline-block', borderRadius: 999, padding: '2px 10px', fontSize: 12, fontWeight: 600, background: sfondo, color: colore, whiteSpace: 'nowrap',
});

export function ImportaLotti({
  prompts,
  notify,
  onLeggi,
  onAnteprima,
  onCostruisci,
  aperture,
}: {
  prompts: PromptVoce[];
  notify: (msg: string, type?: string) => void;
  /** Copia il prompt negli appunti e apre Gemini (stessa funzione della vista classica). */
  onLeggi: (promptText: string) => void | Promise<void>;
  /** Apre l'anteprima di sempre per la risposta di una riga. */
  onAnteprima: (json: string, nomeFile: string, idRiga: string) => void;
  onCostruisci: () => void;
  /** Quante volte è stato aperto Gemini (lo stesso contatore della vista classica). */
  aperture: number;
}) {
  const iniziale = React.useMemo(carica, []);
  const [promptId, setPromptId] = React.useState(iniziale.promptId);
  const [righe, setRighe] = React.useState<Riga[]>(iniziale.righe);
  const [sopra, setSopra] = React.useState(false);
  // riga con la casella per incollare a mano aperta, e il suo testo
  const [aMano, setAMano] = React.useState('');
  const [testo, setTesto] = React.useState('');
  const [occupato, setOccupato] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement>(null);

  // Il tipo di documento: quello salvato se esiste ancora, altrimenti il primo dell'elenco.
  const prompt = prompts.find((p) => p.id === promptId) || prompts[0];

  React.useEffect(() => {
    try { localStorage.setItem(CHIAVE, JSON.stringify({ promptId: prompt?.id || '', righe })); } catch { /* spazio finito: l'elenco resta solo a schermo */ }
  }, [righe, prompt?.id]);

  // Esito arrivato dall'anteprima (app.tsx): Excel scaricato o estrazione messa nel paniere.
  React.useEffect(() => {
    const ascolta = (e: Event) => {
      const d = (e as CustomEvent<{ id: string; esito: Riga['esito'] }>).detail;
      if (d?.id) setRighe((prev) => prev.map((r) => (r.id === d.id ? { ...r, esito: d.esito } : r)));
    };
    window.addEventListener('lotto-esito', ascolta);
    return () => window.removeEventListener('lotto-esito', ascolta);
  }, []);

  const cambia = (id: string, dati: Partial<Riga>) => setRighe((prev) => prev.map((r) => (r.id === id ? { ...r, ...dati } : r)));

  const aggiungiFile = (files: File[]) => {
    const pdf = files.filter((f) => /\.(pdf|p7m)$/i.test(f.name));
    if (!pdf.length) { notify('Solo file PDF', 'error'); return; }
    if (pdf.some((f) => /\.p7m$/i.test(f.name))) notify('I PDF firmati (.p7m) non si aprono in Gemini: allega lì il PDF non firmato.', 'info');
    const gia = new Set(righe.map((r) => r.nome));
    const nuove = pdf
      .map((f) => f.name.replace(/(\.p7m)+$/i, ''))
      .filter((n) => !gia.has(n))
      .map((nome): Riga => ({ id: nuovoId(), nome, stato: 'coda' }));
    if (nuove.length < pdf.length) notify('Alcuni file erano già nell’elenco: non li ho aggiunti due volte.', 'info');
    setRighe((prev) => [...prev, ...nuove]);
  };

  const leggi = async (r: Riga) => {
    if (!prompt) { notify('Prompt non ancora caricati dal server: riprova tra un attimo', 'error'); return; }
    await onLeggi(prompt.text);
    cambia(r.id, { stato: 'attesa', json: undefined, righe: undefined, fogli: undefined, totale: undefined, esito: undefined });
  };

  const accetta = (r: Riga, risposta: string): boolean => {
    try {
      const letta = leggiRisposta(risposta);
      cambia(r.id, { stato: 'letta', json: letta.json, esito: undefined, ...riassuntoRisposta(letta.parsed) });
      setAMano('');
      setTesto('');
      return true;
    } catch (e) {
      notify(`Risposta non valida: ${(e as Error).message}. Copia di nuovo la risposta di Gemini.`, 'error');
      return false;
    }
  };

  const incolla = async (r: Riga) => {
    let appunti = '';
    try { appunti = await navigator.clipboard.readText(); } catch { /* permesso negato: si incolla a mano */ }
    if (appunti.trim() && appunti.includes('"sheets"')) { accetta(r, appunti); return; }
    // negli appunti non c'è una risposta (o il browser non li fa leggere): casella per incollare a mano
    setAMano(r.id);
    setTesto('');
    if (appunti.trim()) notify('Negli appunti non c’è una risposta di Gemini: copiala e incollala nella casella.', 'info');
  };

  const mettiNelPaniere = async () => {
    const pronte = righe.filter((r) => r.stato === 'letta' && r.json && !r.esito);
    if (!pronte.length) return;
    setOccupato(true);
    let fatte = 0;
    try {
      for (const r of pronte) {
        const parsed = JSON.parse(r.json!);
        const nomeJson = typeof parsed.fileName === 'string' && parsed.fileName.trim() && !/[[\]]/.test(parsed.fileName) ? parsed.fileName.trim() : '';
        await aggiungiAlPaniere({ label: r.nome || nomeJson || 'estrazione', source: 'chat', data: parsed });
        cambia(r.id, { esito: 'paniere' });
        fatte++;
      }
      notify(`${fatte} ${fatte === 1 ? 'parte messa' : 'parti messe'} nel paniere: uniscile in un solo Excel dal riquadro qui sotto.`, 'success');
    } catch (e) {
      notify(`Errore dopo ${fatte} parti: ${(e as Error).message}`, 'error');
    } finally {
      setOccupato(false);
    }
  };

  const svuota = () => {
    if (righe.some((r) => r.stato === 'letta' && !r.esito) && !window.confirm('Ci sono parti lette non ancora scaricate né messe nel paniere. Svuotare lo stesso l’elenco?')) return;
    setRighe([]);
    setAMano('');
  };

  const lette = righe.filter((r) => r.stato === 'letta').length;
  const daPaniere = righe.filter((r) => r.stato === 'letta' && !r.esito).length;
  const prossima = righe.find((r) => r.stato !== 'letta');
  const totaleRighe = righe.reduce((s, r) => s + (r.righe || 0), 0);

  return (
    <div style={{ ...S.card, borderLeft: `4px solid ${BLU}` }}>
      <div style={S.cardTitle}>Lettura a lotti con Gemini</div>
      <p style={{ fontSize: 14, color: '#434549', margin: '0 0 16px', lineHeight: 1.6, maxWidth: '75ch' }}>
        Metti in elenco i PDF da leggere, anche le parti di un PDF lungo. Per ognuno: <strong>Leggi</strong> copia il prompt e apre
        Gemini, lì alleghi il PDF e incolli; poi torni qui e premi <strong>Incolla la risposta</strong>.
      </p>

      {/* 1 · tipo di documento */}
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 14 }}>
        <label htmlFor="lotto-tipo" style={{ fontSize: 13, fontWeight: 600, color: '#434549' }}>Tipo di documento</label>
        <select
          id="lotto-tipo"
          value={prompt?.id || ''}
          onChange={(e) => setPromptId(e.target.value)}
          disabled={!prompts.length}
          title={prompt?.description}
          style={{ padding: '9px 12px', borderRadius: 8, border: '1.5px solid #c9d3de', fontSize: 14, minWidth: 240, background: '#fff' }}
        >
          {!prompts.length && <option value="">Carico i prompt dal server…</option>}
          {prompts.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
        <button onClick={onCostruisci} style={{ ...S.btn('secondary'), fontSize: 13, padding: '8px 14px', borderStyle: 'dashed' }}>
          Costruisci prompt
        </button>
        {prompt?.description && <span style={{ fontSize: 12, color: '#8a8d92' }}>{prompt.description}</span>}
      </div>

      {/* 2 · i PDF del lotto */}
      <input ref={fileRef} type="file" accept=".pdf,.p7m" multiple style={{ display: 'none' }}
        onChange={(e) => { aggiungiFile(Array.from(e.target.files || [])); e.target.value = ''; }} />
      <div
        role="button"
        tabIndex={0}
        onClick={() => fileRef.current?.click()}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileRef.current?.click(); } }}
        onDragOver={(e) => { e.preventDefault(); setSopra(true); }}
        onDragLeave={() => setSopra(false)}
        onDrop={(e) => { e.preventDefault(); setSopra(false); aggiungiFile(Array.from(e.dataTransfer.files)); }}
        style={{
          border: `2px dashed ${sopra ? BLU : '#b9c9da'}`, borderRadius: 12, padding: righe.length ? '12px 16px' : '26px 16px', textAlign: 'center',
          background: sopra ? '#dfeaf5' : '#eef4fa', color: BLU, cursor: 'pointer', marginBottom: 14, transition: 'all 0.15s ease',
        }}
      >
        <strong style={{ fontSize: 15 }}>{sopra ? 'Rilascia i PDF qui' : righe.length ? 'Aggiungi altri PDF' : 'Trascina qui i PDF da leggere'}</strong>
        <div style={{ fontSize: 13, marginTop: 2 }}>o clicca per sceglierli · restano sul tuo PC, qui serve solo il nome (diventa il nome dell’Excel)</div>
      </div>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 6 }}>
        <button onClick={() => setRighe((prev) => [...prev, { id: nuovoId(), nome: '', stato: 'coda' }])} style={{ ...S.btn('secondary'), fontSize: 13, padding: '7px 14px' }}>
          Aggiungi una lettura senza scegliere il file
        </button>
        {aperture > 0 && <span style={{ fontSize: 12, color: '#8a8d92' }}>Gemini aperto {aperture} {aperture === 1 ? 'volta' : 'volte'}</span>}
      </div>

      {righe.length > 0 && (
        <>
          {/* avanzamento */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap', marginTop: 14 }}>
            <strong style={{ color: BLU, fontSize: 15 }}>{lette} di {righe.length} {righe.length === 1 ? 'lettura fatta' : 'letture fatte'}</strong>
            <span aria-live="polite" style={{ fontSize: 13, color: '#5d6168' }}>{totaleRighe > 0 ? `${totaleRighe} righe estratte finora` : 'Nessuna risposta ancora'}</span>
          </div>
          <div style={{ height: 8, background: '#e8ebef', borderRadius: 99, overflow: 'hidden', margin: '6px 0 12px' }}>
            <div style={{ height: '100%', width: `${(lette / righe.length) * 100}%`, background: VERDE, transition: 'width 0.3s ease' }} />
          </div>

          {/* elenco */}
          <div style={{ border: '1px solid #e1e4e8', borderRadius: 10, overflow: 'hidden' }}>
            {righe.map((r, i) => {
              const corrente = prossima?.id === r.id;
              return (
                <div key={r.id} style={{ padding: '12px 14px', borderTop: i ? '1px solid #e1e4e8' : 'none', background: corrente ? '#eef4fa' : '#fff' }}>
                  <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                    <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                      <div style={{ fontWeight: corrente ? 700 : 600, color: '#23262b', overflowWrap: 'anywhere' }}>
                        {r.nome || <span style={{ fontStyle: 'italic', color: '#5d6168' }}>Senza file: il nome lo riporta Gemini</span>}
                      </div>
                      <div style={{ fontSize: 13, color: '#5d6168', marginTop: 3, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        {r.stato === 'coda' && <span style={pillola('#eef0f3', '#5d6168')}>In coda</span>}
                        {r.stato === 'attesa' && (
                          <>
                            <span style={pillola('#fff6e5', '#8a5200')}>Prompt copiato</span>
                            <span>In Gemini allega {r.nome ? 'questo PDF' : 'il PDF'} e incolla con Ctrl+V; poi torna qui.</span>
                          </>
                        )}
                        {r.stato === 'letta' && (
                          <>
                            <span style={pillola('#edf7f0', VERDE)}>Letta</span>
                            <span>{r.righe} {r.righe === 1 ? 'riga' : 'righe'} · {r.fogli} {r.fogli === 1 ? 'foglio' : 'fogli'}{r.totale ? ` · ${r.totale}` : ''}</span>
                            {r.esito === 'scaricato' && <span style={pillola('#eef4fa', BLU)}>Excel scaricato</span>}
                            {r.esito === 'paniere' && <span style={pillola('#eef4fa', BLU)}>Nel paniere</span>}
                          </>
                        )}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                      {r.stato === 'coda' && (
                        <button onClick={() => leggi(r)} disabled={!prompt} style={{ ...S.btn(corrente ? 'primary' : 'secondary'), fontSize: 13, padding: '8px 16px' }}>Leggi</button>
                      )}
                      {r.stato === 'attesa' && (
                        <>
                          <button onClick={() => incolla(r)} style={{ ...S.btn('primary'), fontSize: 13, padding: '8px 16px' }}>Incolla la risposta</button>
                          <button onClick={() => leggi(r)} title="Copia di nuovo il prompt e riapre Gemini" style={{ ...S.btn('secondary'), fontSize: 13, padding: '8px 12px' }}>Riapri Gemini</button>
                        </>
                      )}
                      {r.stato === 'letta' && (
                        <>
                          <button onClick={() => onAnteprima(r.json!, r.nome, r.id)} style={{ ...S.btn(r.esito ? 'secondary' : 'success'), fontSize: 13, padding: '8px 16px' }}>
                            Anteprima e scarica
                          </button>
                          <button onClick={() => leggi(r)} title="Rifà la lettura: copia il prompt e riapre Gemini" style={{ ...S.btn('secondary'), fontSize: 13, padding: '8px 12px' }}>Rifai</button>
                        </>
                      )}
                      <button
                        onClick={() => { setRighe((prev) => prev.filter((x) => x.id !== r.id)); if (aMano === r.id) setAMano(''); }}
                        aria-label={`Togli ${r.nome || 'questa lettura'} dall'elenco`}
                        title="Togli dall'elenco"
                        style={{ border: 'none', background: 'transparent', color: '#8a8d92', fontSize: 18, cursor: 'pointer', padding: '4px 8px', lineHeight: 1 }}
                      >×</button>
                    </div>
                  </div>
                  {aMano === r.id && (
                    <div style={{ marginTop: 10 }}>
                      <textarea
                        autoFocus
                        value={testo}
                        onChange={(e) => setTesto(e.target.value)}
                        placeholder="Incolla qui la risposta di Gemini (Ctrl+V)"
                        aria-label={`Risposta di Gemini per ${r.nome || 'questa lettura'}`}
                        style={{ width: '100%', minHeight: 110, padding: 10, borderRadius: 8, border: '2px solid #c9d3de', fontSize: 12, fontFamily: 'monospace', resize: 'vertical', boxSizing: 'border-box' }}
                      />
                      <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                        <button onClick={() => accetta(r, testo)} disabled={!testo.trim()} style={{ ...S.btn('primary'), fontSize: 13, padding: '7px 16px', opacity: testo.trim() ? 1 : 0.5 }}>Conferma</button>
                        <button onClick={() => { setAMano(''); setTesto(''); }} style={{ ...S.btn('secondary'), fontSize: 13, padding: '7px 14px' }}>Annulla</button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* piede: promemoria e azioni sul lotto */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginTop: 14 }}>
            <div style={{ flex: '1 1 300px', background: '#fff6e5', borderLeft: '4px solid #b26a00', borderRadius: 6, padding: '9px 13px', fontSize: 13, color: '#5c3900' }}>
              In Gemini usa il modello <strong>Pro</strong> e una <strong>chat nuova per ogni PDF</strong>. Oltre 20-25 DDT dividi il PDF in più parti.
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button onClick={svuota} style={{ ...S.btn('secondary'), fontSize: 13, padding: '9px 14px' }}>Svuota l’elenco</button>
              <button
                onClick={mettiNelPaniere}
                disabled={!daPaniere || occupato}
                title="Porta nel paniere le parti lette non ancora scaricate: lì si uniscono in un solo Excel"
                style={{ ...S.btn('success'), fontSize: 14, padding: '9px 18px', opacity: !daPaniere || occupato ? 0.5 : 1 }}
              >
                {occupato ? 'Un attimo…' : daPaniere ? `Metti nel paniere ${daPaniere === 1 ? 'la parte letta' : `le ${daPaniere} parti lette`}` : 'Metti nel paniere le parti lette'}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
