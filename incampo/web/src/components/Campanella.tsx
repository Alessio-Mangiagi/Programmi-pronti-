// "><(((º> sabusabu <º)))><"
// Campanella delle notifiche in alto nella colonna di sinistra (voce 33, scelte dell'utente del 30/11/2026:
// 1a 2a 3a 4a). Il numero sono le notifiche non lette; il pannello mostra le ultime, un clic apre il task, il pin
// o il modulo (stesso link dell'email) e la segna letta. In fondo «Segna tutte come lette» e «Preferenze email»:
// ognuno sceglie se le email arrivano una alla volta, in un riepilogo al giorno (alle 7, dal lunedì al venerdì:
// il default) o per niente. Solo sul sito: l'app del telefono ha già le notifiche push.
// Il pannello va in un portal con posizione fissa: la colonna di sinistra scorre (overflow) e lo taglierebbe.
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { api, errorMessage } from '../api/client'
import type { components } from '../api/schema'
import { useAuth } from '../auth/useAuth'
import Icon from './Icon'
import Modal from './Modal'
import { useToast } from './useToast'

type Inbox = components['schemas']['InboxOut']
type Item = components['schemas']['InboxItemOut']
type EmailMode = 'subito' | 'riepilogo' | 'niente'

// ogni minuto, e subito quando si torna sulla scheda del browser
const OGNI_MS = 60_000

/** Date del server: UTC senza fuso (come negli altri elenchi del sito). «adesso», «12 min fa», «3 ore fa», poi la data. */
function quando(iso: string, ora = Date.now()): string {
  const t = new Date(iso.endsWith('Z') ? iso : iso + 'Z').getTime()
  const min = Math.floor((ora - t) / 60_000)
  if (min < 1) return 'adesso'
  if (min < 60) return `${min} min fa`
  const h = Math.floor(min / 60)
  if (h < 24) return `${h} ${h === 1 ? 'ora' : 'ore'} fa`
  return new Date(t).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })
}

export default function Campanella() {
  const navigate = useNavigate()
  const toast = useToast()
  const [inbox, setInbox] = useState<Inbox>({ unread: 0, items: [] })
  const [aperta, setAperta] = useState(false)
  const [preferenze, setPreferenze] = useState(false)
  const [pos, setPos] = useState({ top: 0, left: 0 })
  const bottone = useRef<HTMLButtonElement>(null)
  const pannello = useRef<HTMLDivElement>(null)

  const carica = useCallback(async () => {
    const { data } = await api.GET('/auth/me/inbox', { params: { query: { limit: 30 } } })
    if (data) setInbox(data)
  }, [])

  // prima lettura subito, poi ogni minuto e al ritorno sulla scheda; lo stato si aggiorna solo a risposta arrivata
  useEffect(() => {
    let vivo = true
    api.GET('/auth/me/inbox', { params: { query: { limit: 30 } } }).then(({ data }) => {
      if (vivo && data) setInbox(data)
    })
    const timer = window.setInterval(carica, OGNI_MS)
    const visibile = () => document.visibilityState === 'visible' && carica()
    document.addEventListener('visibilitychange', visibile)
    return () => {
      vivo = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', visibile)
    }
  }, [carica])

  // pannello aperto: Esc e clic fuori lo chiudono
  useEffect(() => {
    if (!aperta) return
    const fuori = (e: MouseEvent) => {
      const t = e.target as Node
      if (!pannello.current?.contains(t) && !bottone.current?.contains(t)) setAperta(false)
    }
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAperta(false)
        bottone.current?.focus()
      }
    }
    document.addEventListener('mousedown', fuori)
    window.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', fuori)
      window.removeEventListener('keydown', esc)
    }
  }, [aperta])

  function apriChiudi() {
    if (!aperta && bottone.current) {
      // sotto la campanella, dentro lo schermo anche sul telefono (pannello largo al massimo 360px)
      const r = bottone.current.getBoundingClientRect()
      const larghezza = Math.min(360, window.innerWidth - 16)
      setPos({ top: r.bottom + 6, left: Math.max(8, Math.min(r.left, window.innerWidth - larghezza - 8)) })
      carica()
    }
    setAperta(!aperta)
  }

  async function apri(item: Item) {
    setAperta(false)
    if (!item.read_at) {
      await api.POST('/auth/me/inbox/{notification_id}/read', { params: { path: { notification_id: item.id } } })
      carica()
    }
    navigate(item.path)
  }

  async function tutteLette() {
    const { error } = await api.POST('/auth/me/inbox/read-all')
    if (error) return toast.error(errorMessage(error))
    carica()
  }

  const n = inbox.unread
  return (
    <>
      <button
        ref={bottone}
        type="button"
        className={`campanella${n ? ' campanella-nuove' : ''}`}
        onClick={apriChiudi}
        aria-expanded={aperta}
        aria-haspopup="dialog"
        aria-label={n ? `Notifiche: ${n} da leggere` : 'Notifiche'}
        title="Notifiche"
      >
        <Icon name="bell" />
        {n > 0 && <span className="campanella-numero" aria-hidden="true">{n > 99 ? '99+' : n}</span>}
      </button>
      {aperta &&
        createPortal(
          <div ref={pannello} className="campanella-pannello card" role="dialog" aria-label="Notifiche"
               style={{ top: pos.top, left: pos.left }}>
            <div className="campanella-testa">
              <strong>Notifiche</strong>
              {n > 0 && <span className="muted small">{n} da leggere</span>}
            </div>
            {inbox.items.length === 0 ? (
              <p className="muted small campanella-vuota">
                Nessuna notifica. Arrivano qui i task assegnati a te, i task che hai creato quando vengono risolti e,
                per l'ufficio, le non conformità dei moduli.
              </p>
            ) : (
              <ul className="campanella-lista">
                {inbox.items.map((it) => (
                  <li key={it.id}>
                    <button type="button" className={`campanella-voce${it.read_at ? '' : ' da-leggere'}`} onClick={() => apri(it)}>
                      <span className="campanella-titolo">{it.title}</span>
                      <span className="muted small">{quando(it.created_at)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="campanella-piede">
              <button type="button" className="btn" onClick={tutteLette} disabled={n === 0}>
                <Icon name="check" /> Segna tutte come lette
              </button>
              <button type="button" className="btn" onClick={() => { setAperta(false); setPreferenze(true) }}>
                Preferenze email
              </button>
            </div>
          </div>,
          document.body,
        )}
      {/* portal come ChangePassword: dentro la colonna la modale erediterebbe i colori chiari */}
      {preferenze &&
        createPortal(
          <Modal title="Preferenze email" onClose={() => setPreferenze(false)} width={520}>
            <PreferenzeEmail onDone={() => setPreferenze(false)} />
          </Modal>,
          document.body,
        )}
    </>
  )
}

const SCELTE: { mode: EmailMode; titolo: string; testo: string }[] = [
  { mode: 'riepilogo', titolo: 'Un riepilogo al giorno',
    testo: "Alle 7, dal lunedì al venerdì, solo se c'è qualcosa: le notifiche non lette, i tuoi task aperti e quelli scaduti." },
  { mode: 'subito', titolo: 'Una email per ogni notifica', testo: 'Appena succede, come la campanella.' },
  { mode: 'niente', titolo: 'Nessuna email', testo: 'Restano la campanella e, se lo usi, il telefono.' },
]

function PreferenzeEmail({ onDone }: { onDone: () => void }) {
  const { user, updateUser } = useAuth()
  const toast = useToast()
  const [mode, setMode] = useState<EmailMode>((user?.email_mode as EmailMode | undefined) ?? 'riepilogo')
  const [push, setPush] = useState(user?.notify_push ?? true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function salva(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    const { data, error: err } = await api.PATCH('/auth/me/preferences', { body: { email_mode: mode, notify_push: push } })
    setBusy(false)
    if (err || !data) return setError(errorMessage(err))
    updateUser(data)
    toast.success('Preferenze salvate')
    onDone()
  }

  return (
    <form onSubmit={salva}>
      <p className="muted small">
        Le notifiche arrivano sempre nella campanella. Qui scegli se e come riceverle anche via email
        {user?.email ? <> (a <strong>{user.email}</strong>)</> : null}.
      </p>
      <fieldset className="scelte-email">
        <legend className="sr-only">Email delle notifiche</legend>
        {SCELTE.map((s) => (
          <label key={s.mode} className={`scelta-email${mode === s.mode ? ' scelta' : ''}`}>
            <input type="radio" name="email_mode" value={s.mode} checked={mode === s.mode} onChange={() => setMode(s.mode)} />
            <span>
              <strong>{s.titolo}</strong>
              <span className="muted small">{s.testo}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <label className="scelta-push">
        <input type="checkbox" checked={push} onChange={(e) => setPush(e.target.checked)} />
        Notifiche sul telefono (app InCampo)
      </label>
      {error && <p className="error">{error}</p>}
      <div className="row form-actions">
        <button type="button" className="btn" onClick={onDone}>Annulla</button>
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Salvo…' : 'Salva'}</button>
      </div>
    </form>
  )
}
