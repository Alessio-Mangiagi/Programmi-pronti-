/** Aiuti dei test: app con database in memoria, accesso come amministratore o come utente. */
import request from 'supertest';
import { creaApp } from '../server/app';
import { db } from '../server/db/index';

export const ADMIN = { username: 'a.mangiagi', password: 'Password-Admin-1' };

export async function app() {
  await db();
  return creaApp();
}

/** Un "browser" con i suoi cookie, già entrato come amministratore. */
export async function comeAdmin(a: Awaited<ReturnType<typeof app>>) {
  const agente = request.agent(a);
  const r = await agente.post('/auth/login').send(ADMIN);
  if (r.status !== 200) throw new Error(`login admin: ${r.status} ${JSON.stringify(r.body)}`);
  return agente;
}

/** Crea una commessa e un account utente abilitato; ritorna il suo "browser" già entrato e con la password scelta. */
export async function comeUtente(a: Awaited<ReturnType<typeof app>>, admin: ReturnType<typeof request.agent>, username: string, commesse: string[]) {
  for (const c of commesse) await admin.post('/admin/api/commesse').send({ codice: c, nome: `Commessa ${c}` });
  const cr = await admin.post('/admin/api/users').send({ username, nome: username, commesse });
  if (cr.status !== 201) throw new Error(`creazione utente: ${cr.status} ${JSON.stringify(cr.body)}`);
  const agente = request.agent(a);
  const l = await agente.post('/auth/login').send({ username, password: cr.body.password });
  if (l.status !== 200) throw new Error(`login utente: ${l.status}`);
  const nuova = `Cantiere-Nuovo-${username.length}-2026`;
  const cp = await agente.post('/auth/change-password').send({ currentPassword: cr.body.password, newPassword: nuova });
  if (cp.status !== 200) throw new Error(`cambio password: ${cp.status} ${JSON.stringify(cp.body)}`);
  return { agente, password: nuova, id: cr.body.user.id as string };
}
