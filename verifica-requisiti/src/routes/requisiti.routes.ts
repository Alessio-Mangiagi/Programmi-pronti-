/**
 * requisiti.routes.ts — CRUD delle checklist di requisiti.
 *
 * Dal 01/12/2026 (voce 23) leggere le checklist resta di tutti quelli che entrano; crearle, cambiarle ed
 * eliminarle solo chi può (puoModificareChecklist: amministratori + username abilitati in data/permessi.json),
 * e l'elenco degli abilitati lo cambiano solo gli amministratori. POST /api/requisiti/prova prova un requisito
 * su un documento già letto, per l'editor a campi (non salva nulla).
 */
import express, { NextFunction, Request, Response } from 'express';
import { requireAdmin, requireAuth } from '../middleware/auth';
import { editoriChecklist, impostaEditoriChecklist, puoModificareChecklist } from '../models/permessi';
import { trovaDocumento } from '../models/archivio';
import { valutaRequisito } from '../services/regole';
import { param } from './helpers';
import logger from '../utils/logger';
import { utenteDi } from '../middleware/auth';
import { aggiornaSet, creaSet, elencaSet, eliminaSet, trovaSet } from '../models/requisiti';
import { Requisito, TipoRegola } from '../tipi';

const router = express.Router();

const TIPI_REGOLA: TipoRegola[] = ['presenza', 'assenza', 'regex', 'scadenza', 'numero', 'manuale', 'firma'];

/** Errori di compilazione, in italiano: il set arriva da un form, non da un client fidato. */
function erroriRequisito(r: Requisito, i: number): string[] {
  const errori: string[] = [];
  const dove = `Requisito ${i + 1}`;
  if (!r.codice?.trim()) errori.push(`${dove}: manca il codice.`);
  if (!r.titolo?.trim()) errori.push(`${dove}: manca il titolo.`);
  if (!r.regola || !TIPI_REGOLA.includes(r.regola.tipo)) {
    // "><(((º> sabusabu <º)))><"
    errori.push(`${dove}: tipo di regola non valido (ammessi: ${TIPI_REGOLA.join(', ')}).`);
    return errori;
  }

  const { tipo, termini, pattern } = r.regola;
  if ((tipo === 'presenza' || tipo === 'assenza') && (!termini || termini.length === 0)) {
    errori.push(`${dove}: la regola "${tipo}" vuole almeno un termine da cercare.`);
  }
  if (['regex', 'scadenza', 'numero'].includes(tipo)) {
    if (!pattern) {
      errori.push(`${dove}: la regola "${tipo}" vuole un pattern.`);
    } else {
      const motivo = motivoPatternRifiutato(pattern);
      if (motivo) errori.push(`${dove}: ${motivo}`);
    }
  }
  return errori;
}

/**
 * Il pattern viene da un form e gira (new RegExp) su tutto il testo OCR di ogni documento verificato:
 * un'espressione con backtracking catastrofico ("(a+)+") bloccherebbe il processo per minuti, per
 * tutti (revisione di sicurezza del 03/11/2026). Si rifiutano: lunghezza oltre 100, quantificatori
 * annidati (gruppo quantificato seguito da un altro quantificatore), backreference, lookaround.
 * Ritorna il motivo in italiano, o null se il pattern va bene.
 */
export function motivoPatternRifiutato(pattern: string): string | null {
  if (pattern.length > 100) return 'pattern troppo lungo (massimo 100 caratteri).';
  if (/\\[1-9]/.test(pattern)) return 'pattern non ammesso: i riferimenti a gruppi (\\1) non sono consentiti.';
  if (/\(\?<?[=!]/.test(pattern)) return 'pattern non ammesso: lookahead e lookbehind non sono consentiti.';
  // "(x+)+", "(x*){2,}", "(x{1,3})*": un quantificatore subito dentro la chiusura di un gruppo e uno subito fuori
  if (/[+*}?]\)[+*{]/.test(pattern)) return 'pattern non ammesso: quantificatori annidati (es. "(a+)+") sono consentiti solo senza ripetizione del gruppo.';
  try {
    new RegExp(pattern);
  } catch (e) {
    return `pattern non valido — ${(e as Error).message}`;
  }
  return null;
}

function validaSet(body: { nome?: string; requisiti?: Requisito[] }): string[] {
  const errori: string[] = [];
  if (!body.nome?.trim()) errori.push('Manca il nome della checklist.');
  (body.requisiti ?? []).forEach((r, i) => errori.push(...erroriRequisito(r, i)));
  return errori;
}

/** Guardia delle scritture: 403 con un messaggio che dice a chi chiedere il permesso. */
function requireEditorChecklist(req: Request, res: Response, next: NextFunction): void {
  if (!puoModificareChecklist(req.cosedil)) {
    res.status(403).json({ error: 'Non sei abilitato a modificare le checklist: lo abilita un amministratore.' });
    return;
  }
  req.utente = utenteDi(req);
  next();
}

// ── GET /api/requisiti — tutte le checklist ─────────────────────────────────
router.get('/api/requisiti', requireAuth, (req: Request, res: Response) => {
  res.json({ set: elencaSet() });
});

// ── GET /api/requisiti/:id ──────────────────────────────────────────────────
router.get('/api/requisiti/:id', requireAuth, (req: Request, res: Response) => {
  const set = trovaSet(param(req.params, 'id'));
  if (!set) return res.status(404).json({ error: 'Checklist non trovata' });
  res.json({ set });
});

// ── POST /api/requisiti — nuova checklist ───────────────────────────────────
router.post('/api/requisiti', requireAuth, requireEditorChecklist, (req: Request, res: Response) => {
  const errori = validaSet(req.body);
  if (errori.length > 0) return res.status(400).json({ error: errori.join(' ') });

  const set = creaSet(req.body);
  logger.info(`Nuova checklist "${set.nome}" da ${utenteDi(req)}`);
  res.status(201).json({ set });
});

// ── PUT /api/requisiti/:id ──────────────────────────────────────────────────
router.put('/api/requisiti/:id', requireAuth, requireEditorChecklist, (req: Request, res: Response) => {
  const errori = validaSet({ nome: req.body.nome ?? 'x', requisiti: req.body.requisiti });
  if (errori.length > 0) return res.status(400).json({ error: errori.join(' ') });

  const set = aggiornaSet(param(req.params, 'id'), req.body);
  if (!set) return res.status(404).json({ error: 'Checklist non trovata' });
  res.json({ set });
});

// ── DELETE /api/requisiti/:id ───────────────────────────────────────────────
// Le verifiche già eseguite restano: sono la prova di com'era il controllo
// quel giorno, e devono sopravvivere alla checklist che le ha prodotte.
router.delete('/api/requisiti/:id', requireAuth, requireEditorChecklist, (req: Request, res: Response) => {
  if (!eliminaSet(param(req.params, 'id'))) return res.status(404).json({ error: 'Checklist non trovata' });
  logger.info(`Checklist ${param(req.params, 'id')} eliminata da ${utenteDi(req)}`);
  res.json({ ok: true });
});

// ── POST /api/requisiti/prova — un requisito provato su un documento letto ──
// Per l'editor a campi: si vede subito se un pattern o dei termini trovano quello che servono, senza salvare
// la checklist né creare una verifica. Lettura: basta l'accesso.
router.post('/api/requisiti/prova', requireAuth, (req: Request, res: Response) => {
  const requisito = req.body?.requisito as Requisito | undefined;
  if (!requisito || typeof requisito !== 'object') return res.status(400).json({ error: 'Manca il requisito da provare.' });
  const errori = erroriRequisito({ ...requisito, codice: requisito.codice || 'PROVA', titolo: requisito.titolo || 'Prova' }, 0);
  if (errori.length > 0) return res.status(400).json({ error: errori.join(' ').replace('Requisito 1: ', '') });
  const doc = trovaDocumento(String(req.body?.documentoId ?? ''));
  if (!doc) return res.status(404).json({ error: 'Documento non trovato.' });
  if (doc.stato !== 'pronto') return res.status(409).json({ error: 'Il documento non è ancora stato letto: riprovare quando è «pronto».' });
  res.json({ risultato: valutaRequisito({ ...requisito, id: 'prova', obbligatorio: requisito.obbligatorio !== false }, doc) });
});

// ── Permesso di modifica (solo amministratori) ──────────────────────────────
router.get('/api/permessi/checklist', requireAdmin, (_req: Request, res: Response) => {
  res.json(editoriChecklist());
});

router.put('/api/permessi/checklist', requireAdmin, (req: Request, res: Response) => {
  try {
    const p = impostaEditoriChecklist(req.body?.editori, utenteDi(req));
    logger.info(`Abilitati a modificare le checklist: ${p.editorChecklist.join(', ') || 'nessuno'} (da ${utenteDi(req)})`);
    res.json(p);
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});

export default router;
