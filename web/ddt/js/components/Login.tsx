import React, { useState } from 'react';

interface LoginProps {
  onSuccess: (user: { username: string; commessaId: string; displayName: string }) => void;
}

/**
 * Login degli account del Lettore DDT. Dal 09/11/2026 ("DDT e Magazzino" con un solo login) si vede
 * SOLO senza il portale (gate SSO spento: sviluppo, prove, installazione fuori dalla suite): chi entra
 * dal portale ha la sessione aperta da ingressoDalPortale o, senza account utilizzabile, SenzaAccount.
 */
// Stili condivisi da accesso e richiesta di account
const pagina: React.CSSProperties = {
  minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center',
  background: '#f9f9fb', fontFamily: "'Open Sans','Segoe UI',system-ui,sans-serif", padding: '24px 16px', boxSizing: 'border-box',
};
const scheda: React.CSSProperties = {
  background: '#fff', borderRadius: 8, padding: 36, width: 360, maxWidth: '100%', boxSizing: 'border-box',
  boxShadow: '0 8px 24px rgba(12,69,119,0.10)', border: '1px solid #e5e7eb', borderTop: '3px solid #0c4577',
};
const etichetta: React.CSSProperties = {
  fontFamily: "'Inter','Segoe UI',sans-serif", fontSize: 13, fontWeight: 600, color: '#434549', display: 'block', marginBottom: 6,
};
const campo: React.CSSProperties = {
  width: '100%', padding: '10px 12px', borderRadius: 4, border: '1px solid #d2d2d2', fontSize: 14, marginBottom: 16, outline: 'none', boxSizing: 'border-box',
};
const linkTesto: React.CSSProperties = {
  background: 'none', border: 'none', padding: 0, color: '#0c4577', fontSize: 13, textDecoration: 'underline', cursor: 'pointer', fontFamily: 'inherit',
};

export const Login = ({ onSuccess }: LoginProps) => {
  const [modo, setModo] = useState<'accedi' | 'account' | 'password'>('accedi');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      // "><(((º> sabusabu <º)))><"
      const res = await fetch('/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Errore di accesso');
        return;
      }
      onSuccess(data);
    } catch {
      setError('Errore di connessione al server');
    } finally {
      setLoading(false);
    }
  };

  if (modo !== 'accedi') return <Richiesta tipo={modo} onIndietro={() => setModo('accedi')} />;

  // Login centrato (deroga esplicita del design system Cosedil per pagine login/errore)
  return (
    <div style={{
      minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: '#f9f9fb', fontFamily: "'Open Sans','Segoe UI',system-ui,sans-serif",
    }}>
      <form
        onSubmit={handleSubmit}
        style={{
          background: '#fff', borderRadius: 8, padding: 36, width: 360,
          boxShadow: '0 8px 24px rgba(12,69,119,0.10)', border: '1px solid #e5e7eb',
          borderTop: '3px solid #0c4577',
        }}
      >
        <div style={{
          fontFamily: "'Inter','Segoe UI',sans-serif", fontSize: 12, fontWeight: 600,
          textTransform: 'uppercase', letterSpacing: '0.08em', color: '#0c4577', marginBottom: 6,
        }}>
          Cosedil S.p.A.
        </div>
        <h1 style={{
          fontFamily: "'Ubuntu','Segoe UI',sans-serif", fontWeight: 400, fontSize: 26,
          margin: '0 0 4px', color: '#212326', letterSpacing: '-0.01em',
        }}>
          Accedi
        </h1>
        <p style={{ fontSize: 13, color: '#434549', margin: '0 0 24px', lineHeight: 1.6 }}>
          Inserisci nome utente e password.
        </p>

        <label style={{
          fontFamily: "'Inter','Segoe UI',sans-serif", fontSize: 13, fontWeight: 600,
          color: '#434549', display: 'block', marginBottom: 6,
        }}>
          Username
        </label>
        <input
          type="text"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoFocus
          required
          style={{
            width: '100%', padding: '10px 12px', borderRadius: 4, border: '1px solid #d2d2d2',
            fontSize: 14, marginBottom: 16, outline: 'none', boxSizing: 'border-box',
          }}
        />

        <label style={{
          fontFamily: "'Inter','Segoe UI',sans-serif", fontSize: 13, fontWeight: 600,
          color: '#434549', display: 'block', marginBottom: 6,
        }}>
          Password
        </label>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          style={{
            width: '100%', padding: '10px 12px', borderRadius: 4, border: '1px solid #d2d2d2',
            fontSize: 14, marginBottom: 16, outline: 'none', boxSizing: 'border-box',
          }}
        />

        {error && (
          <div style={{ fontSize: 13, color: '#c0392b', marginBottom: 16 }}>{error}</div>
        )}

        <button
          type="submit"
          disabled={loading}
          style={{
            width: '100%', padding: '12px 0', borderRadius: 4, border: 'none',
            background: '#0c4577', color: '#fff', fontSize: 13, fontWeight: 500,
            fontFamily: "'Ubuntu','Segoe UI',sans-serif", textTransform: 'uppercase',
            letterSpacing: '0.05em', transition: 'all 0.3s cubic-bezier(0.16,1,0.3,1)',
            cursor: loading ? 'default' : 'pointer', opacity: loading ? 0.6 : 1,
          }}
        >
          {loading ? 'Accesso…' : 'Accedi'}
        </button>

        <p style={{ fontSize: 13, color: '#434549', margin: '18px 0 0', textAlign: 'center', lineHeight: 1.9 }}>
          <button type="button" style={linkTesto} onClick={() => setModo('password')}>Password dimenticata?</button>
          <br />
          Non hai un account?{' '}
          <button type="button" style={linkTesto} onClick={() => setModo('account')}>Richiedilo</button>
        </p>

        <p style={{
          fontSize: 11, color: '#8a8d92', margin: '14px 0 0', textAlign: 'center',
          fontStyle: 'italic',
        }}>
          Costruiamo il tuo domani
        </p>
      </form>
    </div>
  );
};

/**
 * Richieste all'amministratore (16/11/2026), che riceve un'email e approva o rifiuta:
 *  - account: chi non ha un account lo chiede; le commesse le assegna l'amministratore (l'elenco non si
 *    mostra a chi non ha ancora un account);
 *  - password: chi l'ha dimenticata ne sceglie una nuova; fino all'approvazione vale la vecchia.
 * La password scelta qui vale dal momento dell'approvazione.
 */
const TESTI = {
  account: {
    titolo: 'Richiedi un account',
    intro: 'La richiesta arriva all’amministratore. Quando la approva entri con il nome utente e la password che scegli qui.',
    url: '/auth/richiesta',
    password: 'Password',
    nota: 'Per cosa ti serve',
    esempio: 'Es. capocantiere ad Augusta, commessa 208-148',
  },
  password: {
    titolo: 'Password dimenticata',
    intro: 'Scegli una nuova password: la richiesta arriva all’amministratore, che verifica che sia davvero tu. Quando la approva entri con la nuova; fino ad allora vale quella vecchia.',
    url: '/auth/password-dimenticata',
    password: 'Nuova password',
    nota: 'Messaggio per l’amministratore',
    esempio: 'Es. sono in cantiere, chiamami al 333…',
  },
} as const;

const Richiesta = ({ tipo, onIndietro }: { tipo: 'account' | 'password'; onIndietro: () => void }) => {
  const t = TESTI[tipo];
  const [dati, setDati] = useState({ nome: '', email: '', username: '', password: '', conferma: '', nota: '', sito: '' });
  const [errore, setErrore] = useState('');
  const [fatto, setFatto] = useState('');
  const [invio, setInvio] = useState(false);
  const cambia = (k: keyof typeof dati) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDati({ ...dati, [k]: e.target.value });

  const invia = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrore('');
    if (dati.password !== dati.conferma) return setErrore('Le due password non coincidono');
    setInvio(true);
    try {
      const { conferma: _conferma, ...corpo } = dati;
      const r = await fetch(t.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(corpo),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return setErrore(d.error || 'Richiesta non inviata');
      setFatto(d.messaggio || 'Richiesta inviata');
    } catch {
      setErrore('Errore di connessione al server');
    } finally {
      setInvio(false);
    }
  };

  // per il nuovo account il nome si sceglie; per la password dimenticata è quello che si ha già
  const campoUtente = (primo: boolean) => (
    <>
      <label style={etichetta} htmlFor="r-username">{primo ? 'Il tuo nome utente' : 'Nome utente'}</label>
      <input id="r-username" style={{ ...campo, marginBottom: primo ? 16 : 4 }} value={dati.username} onChange={cambia('username')} required maxLength={64}
        pattern="[A-Za-z0-9][A-Za-z0-9._@\-]{2,63}" placeholder="nome.cognome" autoComplete="username" autoFocus={primo} />
      {!primo && <div style={{ fontSize: 12, color: '#6b6f75', marginBottom: 16 }}>Lettere, numeri e . _ @ - (es. mario.rossi)</div>}
    </>
  );

  if (fatto) {
    return (
      <div style={pagina}>
        <div style={scheda} role="status">
          <h1 style={{ fontFamily: "'Ubuntu','Segoe UI',sans-serif", fontWeight: 400, fontSize: 24, margin: '0 0 10px', color: '#212326' }}>Richiesta inviata</h1>
          <p style={{ fontSize: 14, color: '#434549', lineHeight: 1.6, margin: '0 0 20px' }}>{fatto}</p>
          <button type="button" style={linkTesto} onClick={onIndietro}>Torna all’accesso</button>
        </div>
      </div>
    );
  }

  return (
    <div style={pagina}>
      <form onSubmit={invia} style={scheda}>
        <div style={{ fontFamily: "'Inter','Segoe UI',sans-serif", fontSize: 12, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#0c4577', marginBottom: 6 }}>
          Cosedil S.p.A.
        </div>
        <h1 style={{ fontFamily: "'Ubuntu','Segoe UI',sans-serif", fontWeight: 400, fontSize: 26, margin: '0 0 4px', color: '#212326', letterSpacing: '-0.01em' }}>
          {t.titolo}
        </h1>
        <p style={{ fontSize: 13, color: '#434549', margin: '0 0 22px', lineHeight: 1.6 }}>
          {t.intro}
        </p>

        {tipo === 'password' && campoUtente(true)}

        <label style={etichetta} htmlFor="r-nome">Nome e cognome</label>
        <input id="r-nome" style={campo} value={dati.nome} onChange={cambia('nome')} required minLength={3} maxLength={80} autoComplete="name" autoFocus={tipo === 'account'} />

        <label style={etichetta} htmlFor="r-email">Email{tipo === 'password' && <span style={{ fontWeight: 400, color: '#6b6f75' }}> (quella che usi con l’azienda)</span>}</label>
        <input id="r-email" style={campo} type="email" value={dati.email} onChange={cambia('email')} required maxLength={200} autoComplete="email" />

        {tipo === 'account' && campoUtente(false)}

        <label style={etichetta} htmlFor="r-password">{t.password}</label>
        <input id="r-password" style={{ ...campo, marginBottom: 4 }} type="password" value={dati.password} onChange={cambia('password')} required minLength={10} maxLength={200} autoComplete="new-password" />
        <div style={{ fontSize: 12, color: '#6b6f75', marginBottom: 16 }}>Almeno 10 caratteri, non solo cifre, senza il nome utente</div>

        <label style={etichetta} htmlFor="r-conferma">Ripeti la password</label>
        <input id="r-conferma" style={campo} type="password" value={dati.conferma} onChange={cambia('conferma')} required minLength={10} maxLength={200} autoComplete="new-password" />

        <label style={etichetta} htmlFor="r-nota">{t.nota} <span style={{ fontWeight: 400, color: '#6b6f75' }}>(facoltativo)</span></label>
        <textarea id="r-nota" style={{ ...campo, minHeight: 70, resize: 'vertical', fontFamily: 'inherit' }} value={dati.nota} onChange={cambia('nota')} maxLength={500}
          placeholder={t.esempio} />

        {/* campo trappola contro i programmi automatici: nascosto alle persone e ai lettori di schermo */}
        <div aria-hidden="true" style={{ position: 'absolute', left: '-10000px', width: 1, height: 1, overflow: 'hidden' }}>
          <label htmlFor="r-sito">Sito web</label>
          <input id="r-sito" tabIndex={-1} autoComplete="off" value={dati.sito} onChange={cambia('sito')} />
        </div>

        {errore && <div role="alert" style={{ fontSize: 13, color: '#c0392b', marginBottom: 16 }}>{errore}</div>}

        <button type="submit" disabled={invio} style={{
          width: '100%', padding: '12px 0', borderRadius: 4, border: 'none', background: '#0c4577', color: '#fff', fontSize: 13, fontWeight: 500,
          fontFamily: "'Ubuntu','Segoe UI',sans-serif", textTransform: 'uppercase', letterSpacing: '0.05em', cursor: invio ? 'default' : 'pointer', opacity: invio ? 0.6 : 1,
        }}>
          {invio ? 'Invio…' : 'Invia la richiesta'}
        </button>

        <p style={{ fontSize: 13, color: '#434549', margin: '18px 0 0', textAlign: 'center' }}>
          {tipo === 'password' ? 'Ti è tornata in mente?' : 'Hai già un account?'} <button type="button" style={linkTesto} onClick={onIndietro}>Accedi</button>
        </p>
      </form>
    </div>
  );
};

/**
 * Entrato dal portale ma senza una sessione del Lettore DDT utilizzabile: niente secondo login (un solo
 * accesso per "DDT e Magazzino", 09/11/2026), solo il perché e la strada per il Magazzino, che resta
 * usabile (al Magazzino entra chiunque sia abilitato a DDT o Magazzino nel portale).
 */
export const SenzaAccount = ({ motivo }: { motivo: 'disattivato' | 'non-creato' }) => (
  <div style={{
    minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center',
    background: '#f9f9fb', fontFamily: "'Open Sans','Segoe UI',system-ui,sans-serif", padding: 16,
  }}>
    <div role="alert" style={{
      background: '#fff', borderRadius: 8, padding: 32, maxWidth: 440,
      boxShadow: '0 8px 24px rgba(12,69,119,0.10)', border: '1px solid #e5e7eb', borderTop: '3px solid #0c4577',
    }}>
      <h1 style={{ fontFamily: "'Ubuntu','Segoe UI',sans-serif", fontWeight: 400, fontSize: 22, margin: '0 0 10px', color: '#212326' }}>
        {motivo === 'disattivato' ? 'Lettore DDT non disponibile' : 'Accesso al Lettore DDT non pronto'}
      </h1>
      <p style={{ fontSize: 14, color: '#434549', lineHeight: 1.6, margin: '0 0 18px' }}>
        {motivo === 'disattivato'
          ? 'Il tuo account del Lettore DDT è disattivato: chiedi a un amministratore di riattivarlo.'
          : 'Non è stato possibile preparare il tuo accesso al Lettore DDT. Riprova fra poco; se si ripete, avvisa un amministratore.'}
        {' '}Il magazzino lo puoi usare lo stesso.
      </p>
      <a href="/magazzino/" style={{
        display: 'inline-block', padding: '10px 18px', borderRadius: 4, background: '#0c4577', color: '#fff',
        fontSize: 13, textDecoration: 'none', fontFamily: "'Ubuntu','Segoe UI',sans-serif", textTransform: 'uppercase',
        letterSpacing: '0.05em',
      }}>Vai al Magazzino</a>
    </div>
  </div>
);
