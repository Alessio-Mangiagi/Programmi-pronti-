// "><(((º> sabusabu <º)))><"
// FirmaBadge.tsx — esito della firma digitale di un DDT caricato in busta .p7m (06/11/2026), .tsd o
// .m7m (busta con la marca temporale accanto) o di un PDF firmato dentro (PAdES, 01/12/2026).
// Verde = firma valida, rosso = non valida, giallo = da verificare (revoca non controllabile, ente
// non negli elenchi ufficiali, certificato non qualificato). Il testo è il riepilogo del motore comune
// shared/firma; nel title (passando il mouse) i firmatari con i motivi e le note. Usato dalla conversione
// singola (app.tsx) e dal dettaglio della conversione automatica (batch/JobDetail.tsx), che prendono da qui
// anche le regole sui nomi dei file firmati: una sola copia per le due pagine.
import React from 'react';

export interface FirmaDdt {
  esito: 'valida' | 'non valida' | 'da verificare' | null;
  riepilogo: string;
  livelli: number;
  /** p7m, tsd, m7m (buste) o pades (PDF firmato dentro); assente negli esiti di prima del 01/12/2026. */
  formato?: string | null;
  firmatari: Array<{
    nome: string;
    codiceFiscale: string | null;
    ente: string | null;
    tipo: string | null;
    esito: string | null;
    data: string | null;
    motivi: string[];
    /** Informazioni che non cambiano l'esito (es. PDF aggiornato e firmato di nuovo). */
    note?: string[];
  }>;
}

/** File che si possono caricare: PDF (anche firmati dentro) e buste firmate .p7m, .tsd, .m7m. */
export const RX_FILE_AMMESSI = /\.(pdf|p7m|tsd|m7m)$/i;
/** Valore di `accept` dei campi file: le stesse estensioni, per la finestra di scelta del sistema. */
export const ACCEPT_FILE = '.pdf,.p7m,.tsd,.m7m';
/** Firma staccata: solo le firme, il documento è un altro file. Il server la rifiuta con lo stesso testo. */
export const RX_FIRMA_STACCATA = /\.p7s$/i;
export const MESSAGGIO_P7S =
  'Firma staccata .p7s: serve anche il documento firmato. Caricare la busta .p7m oppure il PDF e la firma in SkyTower';

/**
 * "DDT.pdf.p7m" → "DDT.pdf", anche con .tsd, .m7m (e .p7s): lo stesso che fa nomeSenzaP7m del motore della
 * firma, che il browser non può usare (è un modulo Node). Serve a dare all'Excel il nome del documento.
 */
export function nomeSenzaBusta(nome: string): string {
  return nome.replace(/(\.(p7m|tsd|m7m|p7s))+$/i, '');
}

const COLORI: Record<
  string,
  { bg: string; fg: string; bordo: string; icona: string; etichetta: string }
> = {
  valida: { bg: '#eaf7ee', fg: '#256b3a', bordo: '#65bc7b', icona: '✔', etichetta: 'Firma valida' },
  'non valida': {
    bg: '#fdecea',
    fg: '#a12a1f',
    bordo: '#e57368',
    icona: '✖',
    etichetta: 'Firma NON valida',
  },
  'da verificare': {
    bg: '#fff7e0',
    fg: '#8a5a00',
    bordo: '#f0b429',
    icona: '!',
    etichetta: 'Firma da verificare',
  },
};

/** Testo del tooltip: un firmatario per riga, con tipo di firma, data, eventuali motivi e note. */
export function dettaglioFirma(firma: FirmaDdt): string {
  return firma.firmatari
    .map((f) => {
      const data = f.data ? ` — ${new Date(f.data).toLocaleDateString('it-IT')}` : '';
      // motivi (perché non è valida) e note (es. "aggiornato e firmato di nuovo") sotto il firmatario
      const righe = [...f.motivi, ...(f.note || [])];
      const sotto = righe.length ? `\n   ${righe.join('\n   ')}` : '';
      return `${f.nome}${f.ente ? ` (${f.ente})` : ''}${f.tipo ? `, ${f.tipo}` : ''}${data}${sotto}`;
    })
    .join('\n');
}

export function FirmaBadge({ firma, compatto = false }: { firma: FirmaDdt; compatto?: boolean }) {
  const c = COLORI[firma.esito || ''] || COLORI['da verificare'];
  return (
    <span
      title={dettaglioFirma(firma)}
      aria-label={`Firma digitale: ${firma.riepilogo}`}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        background: c.bg,
        color: c.fg,
        border: `1px solid ${c.bordo}`,
        borderRadius: 999,
        padding: compatto ? '1px 8px' : '3px 10px',
        fontSize: compatto ? 11 : 12,
        fontWeight: 600,
        maxWidth: '100%',
        whiteSpace: compatto ? 'nowrap' : 'normal',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
      }}
    >
      <span aria-hidden="true">{c.icona}</span>
      <span>{compatto ? c.etichetta : firma.riepilogo || c.etichetta}</span>
    </span>
  );
}

export default FirmaBadge;
