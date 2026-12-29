/**
 * Schema del database. Idempotente (CREATE ... IF NOT EXISTS): si applica a ogni avvio di un'istanza.
 *
 * Tre gruppi di tabelle:
 *  - comuni: utenti (accesso singolo), sessioni, tentativi di login, commesse, registro attività,
 *    impostazioni (prompt personalizzati);
 *  - DDT: export salvati (l'archivio che nella suite stava in data/<commessa>/json_exports), convalide,
 *    paniere, progetti WBS/SAL in salvataggio automatico;
 *  - Magazzino: le stesse tabelle del Magazzino Operativo (SQLite) portate su Postgres. Le giacenze non sono
 *    una tabella ma la vista `giacenze`, somma dei movimenti per articolo e ubicazione.
 *
 * I campi "attivo" e "principale" del magazzino restano interi 0/1 come nell'originale: la pagina li
 * confronta così.
 */
import type { Db } from './index';
import { creaAdminDaAmbiente } from '../sicurezza/utenti';

export const UBICAZIONE_DEFAULT = 'Deposito centrale';

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS utenti (
  id uuid PRIMARY KEY,
  username text NOT NULL UNIQUE,
  nome text NOT NULL,
  hash text NOT NULL,
  ruolo text NOT NULL DEFAULT 'utente' CHECK (ruolo IN ('admin','utente')),
  attivo boolean NOT NULL DEFAULT true,
  deve_cambiare boolean NOT NULL DEFAULT true,
  commesse text[] NOT NULL DEFAULT '{}',
  versione_sessione integer NOT NULL DEFAULT 1,
  creato_il timestamptz NOT NULL DEFAULT now(),
  creato_da text,
  ultimo_accesso timestamptz
);

CREATE TABLE IF NOT EXISTS sessioni (
  sid text PRIMARY KEY,
  dati jsonb NOT NULL,
  scade timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessioni_scade ON sessioni(scade);

CREATE TABLE IF NOT EXISTS tentativi (
  chiave text PRIMARY KEY,
  falliti integer NOT NULL DEFAULT 0,
  bloccato_fino timestamptz,
  aggiornato timestamptz NOT NULL DEFAULT now()
);

-- Richieste di account dalla pagina di accesso (16/11/2026): l'amministratore riceve un'email e approva
-- o rifiuta. La password scelta da chi chiede è già cifrata (scrypt); decisa la richiesta, il suo hash
-- si cancella (approvata: passa all'account; rifiutata: non serve più).
CREATE TABLE IF NOT EXISTS richieste_account (
  id uuid PRIMARY KEY,
  username text NOT NULL,
  nome text NOT NULL,
  email text NOT NULL,
  hash text NOT NULL DEFAULT '',
  nota text,
  ip text,
  stato text NOT NULL DEFAULT 'in_attesa' CHECK (stato IN ('in_attesa','approvata','rifiutata')),
  creato_il timestamptz NOT NULL DEFAULT now(),
  email_admin boolean NOT NULL DEFAULT false,
  deciso_da text,
  deciso_il timestamptz,
  motivo text
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_richieste_username_attesa ON richieste_account(username) WHERE stato = 'in_attesa';
ALTER TABLE utenti ADD COLUMN IF NOT EXISTS email text;
-- Account "solo i suoi cantieri" (20/11/2026): nel Magazzino vede e usa solo le ubicazioni delle sue commesse
ALTER TABLE utenti ADD COLUMN IF NOT EXISTS magazzino_limitato boolean NOT NULL DEFAULT false;
-- Password dimenticata (16/11/2026): stessa tabella, tipo 'password', riferita all'account esistente
ALTER TABLE richieste_account ADD COLUMN IF NOT EXISTS tipo text NOT NULL DEFAULT 'account' CHECK (tipo IN ('account','password'));
ALTER TABLE richieste_account ADD COLUMN IF NOT EXISTS utente_id uuid;

-- Accesso con le credenziali del Portale della suite (18/12/2026, server/sicurezza/portale.ts).
-- utenti_portale: copia di chi nel Portale può usare questo programma, spedita e firmata dal Portale.
-- salt e hash sono quelli di utenti.json del Portale: scrypt(password, salt) a 64 byte, in esadecimale.
CREATE TABLE IF NOT EXISTS utenti_portale (
  username text PRIMARY KEY,
  nome text NOT NULL,
  email text NOT NULL DEFAULT '',
  admin boolean NOT NULL DEFAULT false,
  salt text NOT NULL,
  hash text NOT NULL
);
-- biglietti_portale: biglietti d'ingresso già usati (uno vale una volta sola); le righe scadute si
-- tolgono a ogni ingresso.
CREATE TABLE IF NOT EXISTS biglietti_portale (
  jti text PRIMARY KEY,
  scade timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS commesse (
  codice text PRIMARY KEY,
  nome text NOT NULL DEFAULT '',
  stato text NOT NULL DEFAULT 'attiva' CHECK (stato IN ('attiva','sospesa','chiusa')),
  cliente text,
  indirizzo text,
  note text,
  creato_il timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS attivita (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ts timestamptz NOT NULL DEFAULT now(),
  programma text NOT NULL DEFAULT 'ddt',
  utente text,
  ip text,
  azione text NOT NULL,
  oggetto text,
  oggetto_id integer,
  commessa text,
  descrizione text
);
CREATE INDEX IF NOT EXISTS idx_att_ts ON attivita(ts);
CREATE INDEX IF NOT EXISTS idx_att_utente ON attivita(utente);

CREATE TABLE IF NOT EXISTS impostazioni (
  chiave text PRIMARY KEY,
  valore jsonb NOT NULL,
  aggiornato timestamptz NOT NULL DEFAULT now()
);

-- ------------------------------------------------------------------ DDT
CREATE TABLE IF NOT EXISTS ddt_export (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  commessa text NOT NULL,
  nome text NOT NULL,
  dati jsonb NOT NULL,
  salvato_il timestamptz NOT NULL DEFAULT now(),
  utente text,
  UNIQUE (commessa, nome)
);

CREATE TABLE IF NOT EXISTS ddt_convalide (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ts timestamptz NOT NULL DEFAULT now(),
  utente_id uuid,
  username text,
  commessa text,
  file text NOT NULL,
  convalidato boolean NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS paniere (
  id uuid PRIMARY KEY,
  commessa text NOT NULL,
  etichetta text NOT NULL,
  fonte text NOT NULL,
  aggiunto_il timestamptz NOT NULL DEFAULT now(),
  aggiunto_da text,
  fogli text[] NOT NULL DEFAULT '{}',
  righe integer NOT NULL DEFAULT 0,
  ddt text[] NOT NULL DEFAULT '{}',
  dati jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_paniere_commessa ON paniere(commessa);

CREATE TABLE IF NOT EXISTS progetti (
  commessa text NOT NULL,
  utente text NOT NULL,
  dati jsonb NOT NULL,
  aggiornato timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (commessa, utente)
);

-- ------------------------------------------------------------------ Magazzino
CREATE TABLE IF NOT EXISTS ubicazioni (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codice text NOT NULL UNIQUE,
  nome text NOT NULL UNIQUE,
  tipo text NOT NULL DEFAULT 'cantiere' CHECK (tipo IN ('deposito','cantiere','officina','fornitore','altro')),
  commessa text,
  indirizzo text,
  lat double precision,
  lng double precision,
  attivo integer NOT NULL DEFAULT 1,
  note text,
  creato_il timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS articoli (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codice text NOT NULL UNIQUE,
  codice_esterno text,
  descrizione text NOT NULL,
  descrizione_norm text NOT NULL,
  um text NOT NULL DEFAULT 'pz',
  categoria text,
  fornitore text,
  scorta_minima double precision,
  attivo integer NOT NULL DEFAULT 1,
  note text,
  creato_il timestamptz NOT NULL DEFAULT now(),
  UNIQUE (descrizione_norm, um)
);
CREATE INDEX IF NOT EXISTS idx_articoli_esterno ON articoli(codice_esterno);

CREATE TABLE IF NOT EXISTS mezzi (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codice text NOT NULL UNIQUE,
  tipo_mezzo text NOT NULL,
  marca text,
  modello text,
  targa text,
  matricola text,
  proprieta text NOT NULL DEFAULT 'proprio' CHECK (proprieta IN ('proprio','nolo')),
  ditta text,
  piva text,
  nolo_dal text,
  nolo_al text,
  stato text NOT NULL DEFAULT 'disponibile' CHECK (stato IN ('disponibile','in_uso','manutenzione','fermo','restituito')),
  ubicazione_id integer REFERENCES ubicazioni(id),
  assegnato_a text,
  attivo integer NOT NULL DEFAULT 1,
  note text,
  creato_il timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_mezzi_targa ON mezzi(targa);
CREATE INDEX IF NOT EXISTS idx_mezzi_matricola ON mezzi(matricola);

CREATE TABLE IF NOT EXISTS movimenti (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ts timestamptz NOT NULL DEFAULT now(),
  data text,
  tipo text NOT NULL CHECK (tipo IN ('carico','scarico','trasferimento','rettifica','inventario')),
  articolo_id integer NOT NULL REFERENCES articoli(id),
  quantita double precision NOT NULL,
  da_ubicazione_id integer REFERENCES ubicazioni(id),
  a_ubicazione_id integer REFERENCES ubicazioni(id),
  riferimento text,
  fornitore text,
  origine text NOT NULL DEFAULT 'manuale' CHECK (origine IN ('manuale','scansione','ddt')),
  chiave_import text,
  chiave_riga text UNIQUE,
  utente text,
  note text
);
CREATE INDEX IF NOT EXISTS idx_mov_articolo ON movimenti(articolo_id);
CREATE INDEX IF NOT EXISTS idx_mov_import ON movimenti(chiave_import);
CREATE INDEX IF NOT EXISTS idx_mov_ts ON movimenti(ts);

CREATE TABLE IF NOT EXISTS movimenti_mezzi (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ts timestamptz NOT NULL DEFAULT now(),
  mezzo_id integer NOT NULL REFERENCES mezzi(id),
  da_ubicazione_id integer REFERENCES ubicazioni(id),
  a_ubicazione_id integer REFERENCES ubicazioni(id),
  stato text,
  origine text NOT NULL DEFAULT 'manuale' CHECK (origine IN ('manuale','scansione','vfp')),
  utente text,
  note text
);
CREATE INDEX IF NOT EXISTS idx_movm_mezzo ON movimenti_mezzi(mezzo_id);

CREATE TABLE IF NOT EXISTS importazioni (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ts timestamptz NOT NULL DEFAULT now(),
  sorgente text NOT NULL CHECK (sorgente IN ('ddt','mezzi')),
  file text NOT NULL,
  chiave text,
  impronta text,
  righe integer NOT NULL DEFAULT 0,
  nuove integer NOT NULL DEFAULT 0,
  esito text NOT NULL DEFAULT 'ok',
  dettaglio text
);
CREATE INDEX IF NOT EXISTS idx_imp_chiave ON importazioni(sorgente, chiave);

-- Scadenze e manutenzioni dei mezzi (20/11/2026): data, ore motore o tutte e due; ricorrenti ogni N mesi / N ore
ALTER TABLE mezzi ADD COLUMN IF NOT EXISTS ore_motore double precision;
ALTER TABLE mezzi ADD COLUMN IF NOT EXISTS ore_aggiornate_il timestamptz;
CREATE TABLE IF NOT EXISTS scadenze_mezzi (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  mezzo_id integer NOT NULL REFERENCES mezzi(id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('revisione','tagliando','assicurazione','bollo','verifica','altro')),
  descrizione text,
  data_scadenza date,
  ore_scadenza double precision,
  ogni_mesi integer,
  ogni_ore double precision,
  fatta_il timestamptz,
  fatta_da text,
  nota_fatta text,
  creato_il timestamptz NOT NULL DEFAULT now(),
  creato_da text,
  CHECK (data_scadenza IS NOT NULL OR ore_scadenza IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_scadenze_mezzo ON scadenze_mezzi(mezzo_id) WHERE fatta_il IS NULL;

CREATE TABLE IF NOT EXISTS foto_mezzi (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  mezzo_id integer NOT NULL REFERENCES mezzi(id),
  dati bytea NOT NULL,
  miniatura bytea NOT NULL,
  tipo text NOT NULL DEFAULT 'image/jpeg',
  nome_originale text,
  larghezza integer,
  altezza integer,
  byte integer,
  principale integer NOT NULL DEFAULT 0,
  nota text,
  utente text,
  caricato_il timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_foto_mezzo ON foto_mezzi(mezzo_id);

-- Registro degli interventi sui mezzi (20/11/2026, come manutenzioni.py della suite): ogni lavoro fatto,
-- scritto a mano, caricato da Excel o nato da una scadenza segnata "fatta". chiave = impronta per non
-- registrare due volte lo stesso intervento (stesso Excel caricato di nuovo).
CREATE TABLE IF NOT EXISTS interventi_mezzi (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  mezzo_id integer NOT NULL REFERENCES mezzi(id) ON DELETE CASCADE,
  data date NOT NULL,
  tipo text NOT NULL CHECK (tipo IN ('ordinaria','straordinaria','revisione','verifica','gomme','altro')),
  descrizione text NOT NULL,
  ore double precision,
  km double precision,
  officina text,
  eseguita_da text,
  costo double precision,
  note text,
  scadenza_id integer REFERENCES scadenze_mezzi(id) ON DELETE SET NULL,
  origine text NOT NULL DEFAULT 'manuale' CHECK (origine IN ('manuale','excel','scadenza')),
  file_origine text,
  chiave text NOT NULL UNIQUE,
  utente text,
  creato_il timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_interventi_mezzo ON interventi_mezzi(mezzo_id, data DESC);

-- Documenti dei mezzi (20/11/2026): libretto, assicurazione, certificati, manuali, fatture... in PDF o in
-- foto, nel database come le foto (su Vercel non c'è un disco). Facoltativi: l'intervento a cui si
-- riferiscono e la data in cui il documento scade.
CREATE TABLE IF NOT EXISTS documenti_mezzi (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  mezzo_id integer NOT NULL REFERENCES mezzi(id) ON DELETE CASCADE,
  intervento_id integer REFERENCES interventi_mezzi(id) ON DELETE SET NULL,
  categoria text NOT NULL CHECK (categoria IN ('libretto','assicurazione','revisione','certificato','manuale','fattura','rapporto','altro')),
  titolo text NOT NULL,
  nome_file text NOT NULL,
  tipo_file text NOT NULL CHECK (tipo_file IN ('application/pdf','image/jpeg','image/png')),
  byte integer NOT NULL,
  dati bytea NOT NULL,
  scade_il date,
  utente text,
  caricato_il timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_documenti_mezzo ON documenti_mezzi(mezzo_id);

-- Chi è collegato adesso (battito della pagina ogni 30 s): nel database perché le istanze di Vercel
-- non condividono la memoria. Una riga per account, sovrascritta a ogni battito.
CREATE TABLE IF NOT EXISTS presenze (
  utente text PRIMARY KEY,
  nome text,
  admin boolean NOT NULL DEFAULT false,
  vista text,
  ip text,
  dal timestamptz NOT NULL DEFAULT now(),
  ultimo timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE VIEW giacenze AS
SELECT articolo_id, ubicazione_id, SUM(qta) AS quantita, MAX(ts) AS ultimo_movimento
FROM (
  SELECT articolo_id, a_ubicazione_id AS ubicazione_id, quantita AS qta, ts
    FROM movimenti WHERE a_ubicazione_id IS NOT NULL
  UNION ALL
  SELECT articolo_id, da_ubicazione_id AS ubicazione_id, -quantita AS qta, ts
    FROM movimenti WHERE da_ubicazione_id IS NOT NULL
) x
GROUP BY articolo_id, ubicazione_id;
`;

/** Dopo lo schema: il deposito che c'è sempre e il primo amministratore dalle variabili d'ambiente. */
export async function dopoSchema(db: Db): Promise<void> {
  await db.esegui(
    `INSERT INTO ubicazioni (codice, nome, tipo) VALUES ('UBI-00001', $1, 'deposito') ON CONFLICT DO NOTHING`,
    [UBICAZIONE_DEFAULT]
  );
  // le scadenze segnate "fatta" prima del registro degli interventi entrano nel registro (una volta sola)
  await db.esegui(
    `INSERT INTO interventi_mezzi (mezzo_id, data, tipo, descrizione, note, scadenza_id, origine, chiave, utente, creato_il)
     SELECT s.mezzo_id, (s.fatta_il AT TIME ZONE 'Europe/Rome')::date,
            CASE s.tipo WHEN 'tagliando' THEN 'ordinaria' WHEN 'revisione' THEN 'revisione' WHEN 'verifica' THEN 'verifica' ELSE 'altro' END,
            COALESCE(NULLIF(s.descrizione, ''), initcap(s.tipo)), s.nota_fatta, s.id, 'scadenza', 'scadenza-' || s.id, s.fatta_da, s.fatta_il
     FROM scadenze_mezzi s WHERE s.fatta_il IS NOT NULL
     ON CONFLICT (chiave) DO NOTHING`
  );
  await creaAdminDaAmbiente(db);
}
