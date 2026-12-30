// Tipi del gate SSO condiviso, per le app TypeScript (lettore-ddt).
// L'implementazione è cosedil-sso.js; qui non si importa express di proposito:
// shared/ non ha node_modules, e i tipi strutturali bastano perché il
// middleware risulti assegnabile a un RequestHandler di Express.

export interface CosedilIdentity {
  username: string | null;
  nome: string | null;
  ruolo: string | null;
  email: string | null;
  /** admin del primo id app passato al gate (vedi CosedilSSOOptions.app) */
  admin: boolean;
  /** id app che ha dato l'accesso (con più id: il primo a cui l'utente è abilitato) */
  app?: string;
  /**
   * true = abilitato proprio a quell'id; false = entra solo perché è abilitato a un'app che quell'id
   * comprende (es. solo Magazzino dentro "DDT e Magazzino"); undefined = portale che non lo dice.
   */
  diretto?: boolean;
  /** proprietario della suite (portale dall'11/11/2026): solo lui dà o toglie l'admin nelle app */
  proprietario?: boolean;
}

export interface CosedilSSOOptions {
  /** URL del portale a cui mandare il browser per il login; default COSEDIL_PORTAL_PUBBLICO, poi COSEDIL_PORTAL, poi http://localhost:8080 */
  portal?: string;
  /**
   * id app nel registro del portale (ddt, agente, confronta, ocr, scadenzario, auguri). Più id (es.
   * ['ddt', 'magazzino'] per "DDT e Magazzino"): entra chi è abilitato ad almeno uno; l'admin è quello del primo.
   */
  app?: string | string[];
  /** prefissi di rotta riservati agli admin (403 ai non-admin) */
  adminPaths?: string[];
  /** l'intera app è riservata agli admin */
  adminOnly?: boolean;
  /** portale irraggiungibile: true = passa, false = blocca. Default: COSEDIL_SSO_FAIL (closed) */
  failOpen?: boolean;
}

// "><(((º> sabusabu <º)))><"
export interface VerifyResult {
  ok: boolean;
  /** 403 del portale con motivo "cambia-password": sessione valida ma password ancora provvisoria */
  cambiaPassword?: boolean;
  reachable: boolean;
  admin: boolean;
  username: string | null;
  nome: string | null;
  ruolo: string | null;
  email: string | null;
  diretto?: boolean;
  proprietario?: boolean;
  exp: number;
}

/** Profilo del portale per un programma con account propri (POST /api/suite/profilo, CONTRATTI § 12). */
export interface ProfiloPortale {
  ok: boolean;
  /** false = portale giù o SSO spento: l'app tiene l'account com'è (con una riga di log) */
  reachable: boolean;
  status: number;
  errore: string;
  /** false = nessun utente del portale con quel login: account solo dell'app, da non toccare */
  trovato: boolean;
  username?: string;
  nome?: string | null;
  email?: string | null;
  ruolo?: string | null;
  /** ruolo admin del portale e account attivo (mai la regola IP) */
  admin?: boolean;
  proprietario?: boolean;
  disattivato?: boolean;
  mustChange?: boolean;
  /** account attivo e programma fra i suoi nel portale */
  abilitato?: boolean;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Req = { url?: string; headers: { accept?: string; cookie?: string; [k: string]: any } };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Res = { statusCode: number; setHeader(k: string, v: string): any; end(body?: string): any };
type Next = (err?: unknown) => void;

declare function cosedilSSO(opts?: CosedilSSOOptions): (req: Req, res: Res, next: Next) => Promise<void>;

export declare function cosedilSocketIO(
  opts?: Pick<CosedilSSOOptions, 'app' | 'adminOnly' | 'failOpen'>
): (socket: { handshake: { headers: { cookie?: string } } }, next: Next) => Promise<void>;

export declare function verificaSessione(cookie: string | undefined, app?: string): Promise<VerifyResult>;
export declare function profiloPortale(login: string, app: string, opzioni?: { timeout?: number }): Promise<ProfiloPortale>;
export declare function leggiSid(cookie?: string): string;
/** True se la richiesta è per un file statico che il gate lascia passare senza login (regole nel README). */
export declare function eAsset(url?: string, metodo?: string): boolean;
/** Il percorso come lo instrada Express (minuscolo, decodificato, senza barre doppie); null se è un trucco ("#", ".."). */
export declare function percorsoNormale(url?: string): string | null;
export declare const PORTAL: string;
export declare const PORTAL_PUBBLICO: string;
export declare const FAIL_OPEN: boolean;

/** Azione registrata nel portale quando la rotta va a buon fine (status < 400). */
export interface CosedilEventoRotta {
  /** default 'POST' */
  metodo?: string;
  /** percorso esatto (senza query) o RegExp */
  percorso: string | RegExp;
  /** testo mostrato nella plancia, es. "DDT convertito in Excel" */
  azione: string;
  /** dettaglio opzionale (es. nome file), letto a risposta finita */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  dettaglio?: (req: any) => string | undefined | null;
}

export interface CosedilAttivitaOptions {
  app: string;
  eventi?: CosedilEventoRotta[];
}

type ReqAttivita = Req & { method?: string; path?: string };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ResAttivita = Res & { on?(ev: 'finish', cb: () => void): any };

export declare function cosedilAttivita(
  opts: CosedilAttivitaOptions
): (req: ReqAttivita, res: ResAttivita, next: Next) => void;
export declare function segnalaPresenza(cookie: string | undefined, app: string, ora?: number): boolean;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export declare function registraEvento(req: any, app: string, azione: string, dettaglio?: string): Promise<boolean>;
export declare const EVENTI: string;

export default cosedilSSO;
