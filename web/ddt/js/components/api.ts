// api.ts — fetch verso il server della pagina DDT e tipo delle notifiche in pagina.

/** fetch con credenziali e messaggio d'errore leggibile. */
export const api = async (url: string, init?: RequestInit) => {
  const res = await fetch(url, { credentials: 'include', ...init });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Errore ${res.status}`);
  return body;
};

/** Notifica in pagina (messaggio e tipo: ok, errore...). */
export type Notify = (msg: string, type?: string) => void;
