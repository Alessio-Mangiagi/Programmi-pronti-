import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import App from './js/app';
import { ErrorBoundary } from './js/components/ErrorBoundary';
import { Login } from './js/components/Login';
import './css/app.css';

// "><(((º> sabusabu <º)))><"
// Versione cloud: un solo login per DDT e Magazzino, con gli account che crea l'amministratore. Chi entra
// con una password data dall'amministratore (mustChange) ne sceglie una sua prima di lavorare.
type User = { username: string; commessaId: string; displayName: string; isAdmin?: boolean; mustChange?: boolean; conPortale?: boolean };

const font = "'Open Sans','Segoe UI',system-ui,sans-serif";

function Root() {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);
  // commessa della sessione non utilizzabile (nessuna scelta, o non più abilitata): la parte DDT non si
  // monta finché non è scelta, così nessuna richiesta dei dati parte per fallire con un 403
  const [daScegliere, setDaScegliere] = useState(false);

  const statoCommessa = async () => {
    const stato = await fetch('/guscio/stato', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    setDaScegliere(!!stato && stato.utilizzabile === false);
  };

  useEffect(() => {
    (async () => {
      const r = await fetch('/auth/me', { credentials: 'include' }).catch(() => null);
      if (r && r.ok) {
        const u = (await r.json()) as User;
        if (!u.mustChange) await statoCommessa();
        setUser(u);
      }
    })().finally(() => setChecking(false));
  }, []);

  const handleLogout = async () => {
    await fetch('/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
    setUser(null);
    window.location.href = '/';
  };

  const entrato = async (u: User) => {
    // arrivati dal link di un'email (es. /?dopo=/admin%23richieste): dopo il login si torna lì. Solo
    // pagine del pannello admin, così il parametro non può mandare su un altro sito.
    const dopo = new URLSearchParams(window.location.search).get('dopo') || '';
    if (!u.mustChange && /^\/admin(#[a-z]+)?$/.test(dopo)) {
      window.location.replace(dopo);
      return;
    }
    if (!u.mustChange) await statoCommessa();
    setUser(u);
    (window as unknown as { GuscioDdt?: { ricarica: () => void } }).GuscioDdt?.ricarica();
  };

  if (checking) return null;
  if (!user) return <Login onSuccess={entrato} />;
  if (user.mustChange) return <PrimaPassword user={user} onFatto={() => entrato({ ...user, mustChange: false })} onEsci={handleLogout} />;
  if (daScegliere) return <SceltaCommessa />;
  return <App user={user} onLogout={handleLogout} />;
}

/** Primo accesso con la password data dall'amministratore: se ne sceglie una propria. */
function PrimaPassword({ user, onFatto, onEsci }: { user: User; onFatto: () => void; onEsci: () => void }) {
  const [attuale, setAttuale] = useState('');
  const [nuova, setNuova] = useState('');
  const [conferma, setConferma] = useState('');
  const [errore, setErrore] = useState('');
  const [invio, setInvio] = useState(false);
  const campo: React.CSSProperties = { width: '100%', padding: '10px 12px', borderRadius: 4, border: '1px solid #d2d2d2', fontSize: 14, marginBottom: 14, boxSizing: 'border-box' };
  const etichetta: React.CSSProperties = { fontFamily: "'Inter','Segoe UI',sans-serif", fontSize: 13, fontWeight: 600, color: '#434549', display: 'block', marginBottom: 6 };
  const salva = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrore('');
    if (nuova !== conferma) return setErrore('Le due password nuove non coincidono');
    setInvio(true);
    try {
      const r = await fetch('/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ currentPassword: attuale, newPassword: nuova }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return setErrore(d.error || 'Cambio password non riuscito');
      onFatto();
    } finally {
      setInvio(false);
    }
  };
  return (
    <div style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f9f9fb', fontFamily: font, padding: 16 }}>
      <form onSubmit={salva} style={{ background: '#fff', borderRadius: 8, padding: 32, width: 380, boxShadow: '0 8px 24px rgba(12,69,119,0.10)', border: '1px solid #e5e7eb', borderTop: '3px solid #0c4577' }}>
        <h1 style={{ fontFamily: "'Ubuntu','Segoe UI',sans-serif", fontWeight: 400, fontSize: 22, margin: '0 0 6px', color: '#212326' }}>Scegli la tua password</h1>
        <p style={{ fontSize: 13, color: '#434549', margin: '0 0 20px', lineHeight: 1.6 }}>
          Ciao {user.displayName}: la password che ti ha dato l'amministratore vale solo per entrare la prima volta. Scegline una tua (almeno 10 caratteri, non solo cifre).
        </p>
        <label style={etichetta}>Password ricevuta</label>
        <input type="password" value={attuale} onChange={(e) => setAttuale(e.target.value)} required autoFocus style={campo} autoComplete="current-password" />
        <label style={etichetta}>Nuova password</label>
        <input type="password" value={nuova} onChange={(e) => setNuova(e.target.value)} required minLength={10} style={campo} autoComplete="new-password" />
        <label style={etichetta}>Ripeti la nuova password</label>
        <input type="password" value={conferma} onChange={(e) => setConferma(e.target.value)} required minLength={10} style={campo} autoComplete="new-password" />
        {errore && <div style={{ fontSize: 13, color: '#c0392b', marginBottom: 14 }}>{errore}</div>}
        <button type="submit" disabled={invio} style={{ width: '100%', padding: '12px 0', borderRadius: 4, border: 'none', background: '#0c4577', color: '#fff', fontSize: 13, fontFamily: "'Ubuntu','Segoe UI',sans-serif", textTransform: 'uppercase', letterSpacing: '0.05em', cursor: 'pointer', opacity: invio ? 0.6 : 1 }}>
          {invio ? 'Salvataggio…' : 'Salva e continua'}
        </button>
        <button type="button" onClick={onEsci} style={{ width: '100%', marginTop: 10, padding: '8px 0', border: 'none', background: 'none', color: '#0c4577', cursor: 'pointer', fontSize: 13 }}>
          Esci
        </button>
      </form>
    </div>
  );
}

/**
 * Sotto la finestra "In che commessa lavori?" (la apre da sola la barra comune, guscio/barra.js) quando la
 * sessione non ha ancora una commessa utilizzabile: dopo la scelta la barra ricarica la pagina.
 */
function SceltaCommessa() {
  const apri = () => (window as unknown as { GuscioDdt?: { apriScelta: (o: boolean) => void } }).GuscioDdt?.apriScelta(true);
  return (
    <div style={{ maxWidth: 560, margin: '96px auto', padding: 16, fontFamily: font, color: '#434549', lineHeight: 1.6 }}>
      <h1 style={{ fontFamily: "'Ubuntu','Segoe UI',sans-serif", fontWeight: 400, fontSize: 22, color: '#212326' }}>Scegli la commessa per iniziare</h1>
      <p>
        Il Lettore DDT lavora sempre in una commessa: sceglila dalla finestra o con <b>Cambia commessa</b> in alto. Se non ne hai nessuna
        abilitata, chiedila all'amministratore; il <a href="/magazzino/">Magazzino</a> lo puoi usare lo stesso.
      </p>
      <button type="button" onClick={apri} style={{ padding: '10px 18px', borderRadius: 4, border: 'none', background: '#0c4577', color: '#fff', cursor: 'pointer' }}>
        Scegli la commessa
      </button>
    </div>
  );
}

const root = ReactDOM.createRoot(document.getElementById('root')!);
root.render(
  <ErrorBoundary>
    <Root />
  </ErrorBoundary>
);
