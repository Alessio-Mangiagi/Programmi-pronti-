// "><(((º> sabusabu <º)))><"
import { NavLink, Outlet, useLocation, useParams } from 'react-router-dom'
import { isManager, useAuth } from '../auth/useAuth'
import { useProject } from '../hooks/useProject'
import CommessaBar from '../commesse/CommessaBar'
import ChangePassword from './ChangePassword'
import ContactAdmin from './ContactAdmin'
import Icon from './Icon'
import { compileUrl } from '../routes'
import BrandMark from './BrandMark'
import Campanella from './Campanella'

const ROLE_LABEL: Record<string, string> = { admin: 'Amministratore', manager: 'Ufficio', field: 'Cantiere' }

export default function Layout() {
  const { user, logout } = useAuth()
  const { projectId } = useParams()
  const location = useLocation()
  const mine = new URLSearchParams(location.search).get('mine') === '1'
  const compiling = location.pathname === '/compila' || location.pathname.endsWith('/moduli/compila')
  const project = useProject(projectId)

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <BrandMark />
          <span>
            InCampo
            <span className="brand-sub">Cosedil S.p.A.</span>
          </span>
          {/* notifiche in-app (voce 33): sempre visibile, anche con la colonna diventata barra sul telefono */}
          <Campanella />
        </div>
        <nav className="nav">
          <NavLink to="/projects" end>
            Progetti
          </NavLink>
          <NavLink to={projectId ? compileUrl(projectId) : '/compila'} className={() => `nav-new${compiling ? ' active' : ''}`}>
            <Icon name="plus" /> Compila modulo
          </NavLink>
          {isManager(user) && <NavLink to="/templates">Moduli</NavLink>}
          {isManager(user) && <NavLink to="/inviti">Inviti</NavLink>}
          {user?.role === 'admin' && (
            <>
              <div className="nav-section">Amministrazione</div>
              <NavLink to="/admin/users">Utenti</NavLink>
              <NavLink to="/admin/segnalazioni">Segnalazioni</NavLink>
              <NavLink to="/admin/audit">Registro operazioni</NavLink>
              <NavLink to="/admin/parametri">Parametri commessa</NavLink>
              <NavLink to="/admin/etichette">Etichette invito</NavLink>
            </>
          )}
          {projectId && (
            <>
              <div className="nav-section" title={project?.name}>
                {project?.name ?? 'Progetto'}
              </div>
              <NavLink to={`/projects/${projectId}/dashboard`}>Dashboard</NavLink>
              <NavLink to={`/projects/${projectId}/plans`}>Planimetrie</NavLink>
              <NavLink to={`/projects/${projectId}/wbs`}>WBS</NavLink>
              <NavLink to={`/projects/${projectId}/moduli`} className={({ isActive }) => (isActive && !compiling ? 'active' : '')}>
                Moduli compilati
              </NavLink>
              {isManager(user) && <NavLink to={`/projects/${projectId}/pcq`}>PCQ</NavLink>}
              <NavLink to={`/projects/${projectId}/tasks`} end className={({ isActive }) => (isActive && !mine ? 'active' : '')}>
                Task
              </NavLink>
              <NavLink to={`/projects/${projectId}/tasks?mine=1`} className={({ isActive }) => (isActive && mine ? 'active' : '')}>
                I miei task
              </NavLink>
              {/* chi fa parte del cantiere; admin e ufficio iscrivono qui gli utenti già registrati */}
              <NavLink to={`/projects/${projectId}/persone`}>Persone</NavLink>
            </>
          )}
        </nav>
        <div className="sidebar-footer">
          <div>{user?.name}</div>
          <div className="muted small">{ROLE_LABEL[user?.role ?? ''] ?? user?.role}</div>
          {user?.role !== 'admin' && <ContactAdmin projectId={projectId} projectName={project?.name} />}
          <ChangePassword />
          <button className="btn" onClick={logout}>
            Esci
          </button>
        </div>
      </aside>
      <div className="main">
        <CommessaBar />
        <Outlet />
      </div>
    </div>
  )
}
