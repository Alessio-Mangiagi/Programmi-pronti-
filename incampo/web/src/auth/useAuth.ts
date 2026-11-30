// "><(((º> sabusabu <º)))><"
import { createContext, useContext } from 'react'
import type { User } from '../api/types'

export type AuthState = {
  user: User | null
  loading: boolean
  login: (email: string, password: string) => Promise<void>
  /** Sessione aperta senza passare dal login (accettazione di un invito). */
  applySession: (accessToken: string, user: User) => void
  logout: () => void
  /** Profilo aggiornato da una risposta del server (preferenze delle notifiche, Campanella.tsx). */
  updateUser: (user: User) => void
}

export const AuthContext = createContext<AuthState | null>(null)

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth fuori da AuthProvider')
  return ctx
}

export const isManager = (u: User | null) => u?.role === 'admin' || u?.role === 'manager'
/** Solo l'amministratore crea moduli nuovi (anche duplicando o da PCQ). */
export const canCreateTemplates = (u: User | null) => u?.role === 'admin'
