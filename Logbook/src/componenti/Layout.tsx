// "><(((º> sabusabu <º)))><"
/**
 * Struttura di tutte le pagine dopo il login, nello stile Cosedil: menu laterale blu
 * #0c4577 con il logo della Suite Cosedil e icone lineari, intestazione bianca con utente,
 * cambio password ed esci, contenuto su fondo #f9f9fb.
 *
 * Il menu dipende dal ruolo: l'admin (HR) vede tutte le voci, il dipendente solo
 * Dashboard, Calendario, i propri progetti e le proprie assenze. Sotto i 768px il menu si apre col pulsante
 * a tre righe.
 *
 * Da 768px il menu resta fermo mentre la pagina scorre (sticky, alto quanto la finestra:
 * richiesta del 24/11/2026 "la barra di sinistra deve rimanere ferma e con tutte le scelte
 * ben visibili"); su uno schermo basso scorrono solo le voci del menu, mai fuori vista.
 *
 * Il contenuto (<main>) usa tutta la larghezza disponibile, anche sugli schermi ultra
 * wide: le pagine dispongono i blocchi in flexbox con a capo automatico (src/index.css,
 * "Layout adattabile"). Fino al 23/11 era fermo a 1400px al centro.
 *
 * 11/12/2026 (proposte di interfaccia, miglioria 10): sotto i 768px c'è una barra fissa in basso
 * con le voci più usate a portata di pollice (BarraInBasso) e "Menu" che apre il menu completo.
 * Il contenuto ha un margine in fondo per non finirci sotto; la barra rispetta la zona del gesto
 * dell'iPhone (safe-area).
 *
 * 11/12/2026 (miglioria 13): nell'intestazione il pulsante "Cerca" della ricerca veloce
 * (componenti/RicercaVeloce.tsx, anche con Ctrl+K), che cerca fra le stesse voci del menu.
 *
 * 12/12/2026: nell'intestazione il pulsante «Stampa» (componenti/StampaSchermata.tsx) stampa la schermata aperta, in
 * ogni pagina; sul foglio compare in cima la riga con pagina, data, ora e chi ha stampato (RigaStampa).
 */
import { conPercorso } from '../percorso';
import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { formattaData, oggiIso } from '../../comune/date';
import { useAuth } from '../auth';
import { BloccoErrori } from './BloccoErrori';
import { CambiaPassword } from './CambiaPassword';
import { RicercaVeloce } from './RicercaVeloce';
import { PulsanteStampa, RigaStampa } from './StampaSchermata';
import { Notifiche } from './Segnalazioni';
import { Icona, type NomeIcona } from './icone';

type VoceMenu = { a: string; etichetta: string; icona: NomeIcona; soloAdmin?: boolean; soloCaposquadra?: boolean; etichettaDipendente?: string };

const MENU: VoceMenu[] = [
  { a: '/', etichetta: 'Dashboard', icona: 'dashboard' },
  { a: '/calendario', etichetta: 'Calendario', icona: 'calendario' },
  // 11/12/2026: griglia dipendenti × giorni del mese con ore, assenze e giorni vuoti (pagine/Presenze.tsx).
  { a: '/presenze', etichetta: 'Presenze', icona: 'presenze', soloAdmin: true },
  { a: '/dipendenti', etichetta: 'Dipendenti', icona: 'dipendenti', soloAdmin: true },
  // Dal Giorno 17 il dipendente vede "I miei progetti" per caricare la documentazione di avanzamento.
  { a: '/progetti', etichetta: 'Progetti', icona: 'progetti', etichettaDipendente: 'I miei progetti' },
  // Giorno 43: solo per chi HR ha nominato caposquadra di un progetto attivo.
  { a: '/squadra', etichetta: 'La mia squadra', icona: 'dipendenti', soloCaposquadra: true },
  { a: '/assenze', etichetta: 'Assenze', icona: 'assenze', etichettaDipendente: 'Le mie assenze' },
  // Giorno 45: spese anticipate dai dipendenti, con lo scontrino.
  { a: '/note-spese', etichetta: 'Note spese', icona: 'scontrino', etichettaDipendente: 'Le mie note spese' },
  // 03/12/2026: riepiloghi personalizzabili (schermo, stampa, Excel da modificare e ricaricare).
  { a: '/riepiloghi', etichetta: 'Riepiloghi', icona: 'riepiloghi', soloAdmin: true },
  { a: '/importa', etichetta: 'Importa', icona: 'importa', soloAdmin: true },
  { a: '/esporta', etichetta: 'Esporta', icona: 'esporta', soloAdmin: true },
  // Dal 24/11/2026: collegamento a SkyTower e altre impostazioni, solo amministratori.
  { a: '/impostazioni', etichetta: 'Impostazioni', icona: 'impostazioni', soloAdmin: true },
  // Giorno 34 (25/11/2026): chi ha fatto cosa e quando, solo amministratori.
  { a: '/registro', etichetta: 'Registro attività', icona: 'registro', soloAdmin: true },
  // 10/12/2026: guida passo passo per gli amministratori (pagine/GuidaAmministratori.tsx), solo amministratori.
  { a: '/guida-amministratori', etichetta: 'Guida amministratori', icona: 'guida', soloAdmin: true },
  // 04/12/2026: problemi comuni e messaggi d'errore spiegati, per tutti.
  { a: '/aiuto', etichetta: 'Aiuto', icona: 'aiuto' },
];

/**
 * Voci della barra in basso del telefono (miglioria 10): quattro voci per ruolo, più "Menu".
 * HR: Dashboard, Calendario, Dipendenti, Assenze. Dipendente: Dashboard, Calendario, Assenze e
 * Note spese; il caposquadra ha "Squadra" al posto delle note spese, che usa meno spesso.
 */
function vociBarra(admin: boolean, caposquadra: boolean): { a: string; etichetta: string; icona: NomeIcona }[] {
  if (admin) {
    return [
      { a: '/', etichetta: 'Home', icona: 'dashboard' },
      { a: '/calendario', etichetta: 'Calendario', icona: 'calendario' },
      { a: '/dipendenti', etichetta: 'Dipendenti', icona: 'dipendenti' },
      { a: '/assenze', etichetta: 'Assenze', icona: 'assenze' },
    ];
  }
  return [
    { a: '/', etichetta: 'Home', icona: 'dashboard' },
    { a: '/calendario', etichetta: 'Calendario', icona: 'calendario' },
    { a: '/assenze', etichetta: 'Assenze', icona: 'assenze' },
    caposquadra ? { a: '/squadra', etichetta: 'Squadra', icona: 'dipendenti' } : { a: '/note-spese', etichetta: 'Note spese', icona: 'scontrino' },
  ];
}

/**
 * Barra fissa in basso, solo sotto i 768px: un tocco per le pagine di tutti i giorni. z-[15]: sopra il contenuto, sotto il velo (z-20) e il menu aperto (z-30).
 * `no-print`: stampando dal telefono la barra fissa finirebbe in fondo a ogni foglio (la stampa nasconde solo il menu laterale e l'intestazione).
 */
function BarraInBasso({ admin, caposquadra, onMenu }: { admin: boolean; caposquadra: boolean; onMenu: () => void }) {
  const classe = (attiva: boolean) =>
    `flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 py-1.5 font-ui text-[0.68rem] font-semibold transition-colors ${attiva ? 'text-marchio' : 'text-gray-500'}`;
  return (
    <nav aria-label="Barra rapida" className="no-print fixed inset-x-0 bottom-0 z-[15] flex border-t border-bordo bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
      {vociBarra(admin, caposquadra).map((v) => (
        <NavLink key={v.a} to={v.a} end={v.a === '/'} className={({ isActive }) => classe(isActive)}>
          {({ isActive }) => (
            <>
              <span className={`rounded-full px-3 py-0.5 ${isActive ? 'bg-ghiaccio' : ''}`}>
                <Icona nome={v.icona} dimensione={20} />
              </span>
              <span className="truncate">{v.etichetta}</span>
            </>
          )}
        </NavLink>
      ))}
      <button type="button" onClick={onMenu} className={classe(false)} aria-label="Apri il menu completo">
        <span className="px-3 py-0.5">
          <Icona nome="menu" dimensione={20} />
        </span>
        Menu
      </button>
    </nav>
  );
}

export function Layout() {
  const { utente, admin, logout, oggi, orologioDiverso } = useAuth();
  const [menuAperto, setMenuAperto] = useState(false);
  const [cambioPassword, setCambioPassword] = useState(false);
  const posizione = useLocation();
  const voci = MENU.filter((v) => (admin || !v.soloAdmin) && (!v.soloCaposquadra || utente?.caposquadra === true));

  return (
    <div className="flex min-h-[100dvh]">
      {/* Menu laterale */}
      <aside
        className={`fixed inset-y-0 left-0 z-30 flex w-60 transform flex-col bg-marchio text-white transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] md:sticky md:top-0 md:h-[100dvh] md:shrink-0 md:self-start md:translate-x-0 ${
          menuAperto ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center gap-3 border-b border-white/15 px-4 py-4">
          <img src={conPercorso('/logo-cosedil-chiaro.png')} alt="" className="h-10 w-10 rounded-lg" />
          <div className="leading-tight">
            <div className="font-display text-xl font-medium tracking-wide">Copilota</div>
            <div className="font-ui text-[0.68rem] font-semibold uppercase tracking-[0.08em] text-white/65">Ore e presenze</div>
          </div>
        </div>
        <nav className="min-h-0 flex-1 overflow-y-auto py-3" aria-label="Menu principale">
          {voci.map((v) => (
            <NavLink
              key={v.a}
              to={v.a}
              end={v.a === '/'}
              onClick={() => setMenuAperto(false)}
              className={({ isActive }) =>
                `mx-2 mb-0.5 flex items-center gap-3 rounded border-l-[3px] px-3 py-2 font-display text-[0.92rem] transition-colors duration-300 ${
                  isActive ? 'border-marchio-verde bg-white/12 text-white' : 'border-transparent text-white/80 hover:bg-white/6 hover:text-white'
                }`
              }
            >
              <Icona nome={v.icona} dimensione={18} />
              {!admin && v.etichettaDipendente ? v.etichettaDipendente : v.etichetta}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-white/15 px-4 py-3 font-ui text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-white/55">
          {admin ? 'Amministrazione / HR' : 'Area dipendente'}
          <div className="mt-0.5 font-sans text-[0.7rem] normal-case tracking-normal text-white/45">Suite Cosedil</div>
        </div>
      </aside>
      {menuAperto && <div className="fixed inset-0 z-20 bg-[#212326]/40 md:hidden" onClick={() => setMenuAperto(false)} />}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Intestazione */}
        <header className="sticky top-0 z-10 flex h-14 items-center justify-between gap-2 border-b border-bordo bg-white/95 px-3 backdrop-blur sm:px-4 md:px-6">
          <button type="button" className="flex items-center gap-2 rounded p-1.5 text-marchio hover:bg-ghiaccio md:hidden" onClick={() => setMenuAperto(true)} aria-label="Apri menu">
            <Icona nome="menu" dimensione={22} />
            {/* Sul telefono il menu laterale è chiuso: il nome del programma resta visibile qui. */}
            <span className="font-display text-base font-medium">Copilota</span>
          </button>
          <div className="ml-auto flex min-w-0 items-center gap-2 text-sm sm:gap-4">
            <span className="hidden rounded-full bg-ghiaccio px-2.5 py-0.5 font-ui text-[0.7rem] font-semibold uppercase tracking-[0.06em] text-marchio sm:inline">
              {admin ? 'HR' : 'Dipendente'}
            </span>
            {/* Giorno 20: segnalazioni dei dipendenti (solo HR, finestra anche all'accesso). */}
            {/* 11/12/2026: ricerca veloce fra le voci del menu, i dipendenti (HR) e i progetti. */}
            <RicercaVeloce admin={admin} pagine={voci.map((v) => ({ a: v.a, icona: v.icona, etichetta: !admin && v.etichettaDipendente ? v.etichettaDipendente : v.etichetta }))} />
            {/* 12/12/2026: stampa della schermata aperta, in ogni pagina. */}
            <PulsanteStampa />
            <Notifiche />
            <span className="truncate font-display font-medium text-testo-forte">{utente?.nomeVisualizzato}</span>
            <button type="button" className="inline-flex shrink-0 items-center gap-1.5 rounded p-1.5 text-marchio transition-colors hover:text-marchio-hover" onClick={() => setCambioPassword(true)} aria-label="Cambia password">
              <Icona nome="chiave" dimensione={16} />
              <span className="hidden sm:inline">Cambia password</span>
            </button>
            <button type="button" className="inline-flex shrink-0 items-center gap-1.5 rounded border border-gray-300 px-2.5 py-1 text-gray-600 transition-colors hover:border-marchio hover:text-marchio" onClick={logout}>
              <Icona nome="esci" dimensione={16} />
              Esci
            </button>
          </div>
        </header>
        {/* Giorno 19: Copilota usa la data del server; se il PC ne ha un'altra lo si dice. */}
        {orologioDiverso && (
          <div role="alert" className="border-b border-[#e9c46a] bg-[#fdf1d6] px-3 py-2 text-sm text-[#6b4a00] sm:px-4 md:px-6">
            La data di questo computer ({formattaData(oggiIso())}) è diversa da quella di Copilota ({formattaData(oggi)}). Copilota usa la sua:
            «oggi» è il {formattaData(oggi)}. Controllate data e ora del PC.
          </div>
        )}
        {/* pb-24 sotto i 768px: spazio per la barra in basso (BarraInBasso), che altrimenti coprirebbe la fine della pagina. */}
        <main className="w-full min-w-0 flex-1 px-3 pt-4 pb-24 sm:px-4 md:px-6 md:py-6 xl:px-8 4xl:px-12">
          <RigaStampa utente={utente?.nomeVisualizzato} />
          <BloccoErrori chiave={posizione.pathname}>
            <Outlet />
          </BloccoErrori>
        </main>
      </div>
      <BarraInBasso admin={admin} caposquadra={utente?.caposquadra === true} onMenu={() => setMenuAperto(true)} />
      <CambiaPassword aperta={cambioPassword} onChiudi={() => setCambioPassword(false)} />
    </div>
  );
}
