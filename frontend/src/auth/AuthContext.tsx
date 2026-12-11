import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { ApiError, getEmployeeIdentity, type EmployeeIdentity } from '../services/api'
import { supabase } from './supabaseClient'

type AuthContextValue = {
  session: Session | null
  user: User | null
  employee: EmployeeIdentity | null
  employeeLoading: boolean
  loading: boolean
  isConfigured: boolean
  signIn: (email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)
const serverGatedAdmin = import.meta.env.VITE_SERVER_GATED_ADMIN === 'true'

async function syncPortalSession(accessToken: string) {
  if (!serverGatedAdmin) return
  const response = await fetch('/internal/session', {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
    credentials: 'same-origin',
  })
  if (response.status !== 204) throw new Error('No se pudo abrir la sesión del portal. Intenta de nuevo.')
}

async function clearPortalSession() {
  if (!serverGatedAdmin) return
  const response = await fetch('/internal/session', { method: 'DELETE', credentials: 'same-origin' })
  if (response.status !== 204) throw new Error('No se pudo cerrar la sesión del portal. Intenta de nuevo.')
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(Boolean(supabase))
  const [employeeState, setEmployeeState] = useState<{
    userId: string
    identity: EmployeeIdentity | null
    loading: boolean
  } | null>(null)
  const identityCache = useRef(new Map<string, EmployeeIdentity>())
  const [identityCacheState, setIdentityCacheState] = useState(
    () => new Map<string, EmployeeIdentity>(),
  )
  const identityRequests = useRef(new Map<string, Promise<EmployeeIdentity>>())

  const loadEmployeeIdentity = useCallback((userId: string, accessToken: string) => {
    const cachedIdentity = identityCache.current.get(userId)
    if (cachedIdentity) return Promise.resolve(cachedIdentity)

    const pendingRequest = identityRequests.current.get(userId)
    if (pendingRequest) return pendingRequest

    const request = getEmployeeIdentity(accessToken)
      .then((identity) => {
        identityCache.current.set(userId, identity)
        setIdentityCacheState(new Map(identityCache.current))
        return identity
      })
      .finally(() => {
        if (identityRequests.current.get(userId) === request) {
          identityRequests.current.delete(userId)
        }
      })
    identityRequests.current.set(userId, request)
    return request
  }, [])

  useEffect(() => {
    if (!supabase) return

    let active = true
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (active) {
        setSession(nextSession)
        setLoading(false)
        if (!nextSession) {
          identityCache.current.clear()
          setIdentityCacheState(new Map())
          identityRequests.current.clear()
        }
      }
    })

    void supabase.auth
      .getSession()
      .then(({ data: result }) => {
        if (active) {
          setSession(result.session)
          setLoading(false)
        }
      })
      .catch(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
      data.subscription.unsubscribe()
    }
  }, [])

  const userId = session?.user.id
  const accessToken = session?.access_token
  useEffect(() => {
    if (!accessToken) return
    void syncPortalSession(accessToken).catch(() => {
      // El servidor seguirá denegando /admin si el intercambio falla.
    })
  }, [accessToken])
  useEffect(() => {
    if (!userId || !accessToken || identityCacheState.has(userId)) return
    let active = true
    void loadEmployeeIdentity(userId, accessToken)
      .then((identity) => {
        if (active) setEmployeeState({ userId, identity, loading: false })
      })
      .catch(() => {
        if (active) setEmployeeState({ userId, identity: null, loading: false })
      })

    return () => {
      active = false
    }
  }, [userId, accessToken, identityCacheState, loadEmployeeIdentity])

  useEffect(()=>{
    if(!userId||!accessToken)return
    let active=true,pending=false
    const refresh=()=>{
      if(pending)return
      pending=true
      void getEmployeeIdentity(accessToken).then(identity=>{
        if(!active)return
        identityCache.current.set(userId,identity)
        setIdentityCacheState(new Map(identityCache.current))
        setEmployeeState({userId,identity,loading:false})
      }).catch(error=>{
        if(active&&error instanceof ApiError&&(error.status===401||error.status===403)){
          identityCache.current.delete(userId);setIdentityCacheState(new Map(identityCache.current));setEmployeeState({userId,identity:null,loading:false})
        }
      }).finally(()=>{pending=false})
    }
    window.addEventListener('focus',refresh)
    window.addEventListener('claros-permissions-refresh',refresh)
    return()=>{active=false;window.removeEventListener('focus',refresh);window.removeEventListener('claros-permissions-refresh',refresh)}
  },[userId,accessToken])

  const employee = session
    ? (identityCacheState.get(session.user.id) ??
      (employeeState?.userId === session.user.id ? employeeState.identity : null))
    : null
  const employeeLoading = Boolean(
    session &&
    !identityCacheState.has(session.user.id) &&
    (employeeState?.userId !== session.user.id || employeeState.loading),
  )

  async function signIn(email: string, password: string) {
    if (!supabase) {
      throw new Error('El inicio de sesión todavía no está configurado.')
    }

    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    })

    if (error) {
      throw new Error('No se pudo iniciar sesión. Verifica el correo y la contraseña.')
    }

    const accessToken = data.session?.access_token
    if (!accessToken) {
      await supabase.auth.signOut()
      throw new Error('No se pudo verificar la cuenta del empleado.')
    }

    try {
      const identity = await loadEmployeeIdentity(data.user.id, accessToken)
      if (identity.role !== 'ADMINISTRADOR' && identity.role !== 'RECEPCIONISTA') {
        throw new ApiError('Rol sin acceso al sistema.', 403)
      }
      await syncPortalSession(accessToken)
      setEmployeeState({ userId: data.user.id, identity, loading: false })
    } catch (cause) {
      await supabase.auth.signOut()
      if (cause instanceof ApiError && cause.status === 403) {
        throw new Error('El acceso está reservado para administración y recepción.')
      }
      throw cause instanceof Error
        ? cause
        : new Error('No se pudo verificar la cuenta del empleado.')
    }
  }

  async function signOut() {
    if (!supabase) return
    await clearPortalSession()
    const { error } = await supabase.auth.signOut()
    if (error) throw new Error('No se pudo cerrar la sesión. Intenta de nuevo.')
    identityCache.current.clear()
    setIdentityCacheState(new Map())
    identityRequests.current.clear()
    setSession(null)
  }

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        employee,
        employeeLoading,
        loading,
        isConfigured: Boolean(supabase),
        signIn,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth debe usarse dentro de AuthProvider.')
  return context
}
