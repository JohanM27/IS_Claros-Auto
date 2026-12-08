import { useCallback, useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { usePermissions } from '../auth/PermissionGuard'
import { AdminNavigation } from '../components/AdminNavigation'
import { CashDailyActions } from '../components/CashDailyActions'
import { PageMetadata } from '../components/PageMetadata'
import { getCashSessions, getCashStatus, type CashSession, type CashStatus } from '../services/api'

const money = (value: string | null | undefined) =>
  value == null
    ? '—'
    : new Intl.NumberFormat('es-HN', { style: 'currency', currency: 'HNL' }).format(Number(value))
const datetime = (value: string) =>
  new Intl.DateTimeFormat('es-HN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'America/Tegucigalpa',
  }).format(new Date(value))

export function CashDeskPage() {
  const { session, employee, employeeLoading, loading, signOut } = useAuth()
  const { can } = usePermissions()
  const token = session?.access_token
  const allowed = employee?.role === 'ADMINISTRADOR' || employee?.role === 'RECEPCIONISTA'
  const [status, setStatus] = useState<CashStatus | null>(null)
  const [sessions, setSessions] = useState<CashSession[] | null>(null)
  const [error, setError] = useState('')
  const [historyError, setHistoryError] = useState('')
  const [refresh, setRefresh] = useState(0)

  const refreshStatus = useCallback(async () => {
    if (!token || !allowed) return
    const current = await getCashStatus(token)
    setStatus(current)
    setError('')
    try {
      const history = await getCashSessions(token)
      setSessions(history.data)
      setHistoryError('')
    } catch {
      setHistoryError(
        'No se pudo actualizar el historial. El estado de la caja sí está actualizado.',
      )
    }
  }, [allowed, token])

  useEffect(() => {
    if (!token || !allowed) return
    let active = true
    void getCashStatus(token)
      .then((current) => {
        if (active) {
          setStatus(current)
          setError('')
        }
      })
      .catch((cause: unknown) => {
        if (active)
          setError(cause instanceof Error ? cause.message : 'No se pudo consultar la caja.')
      })
    void getCashSessions(token)
      .then((history) => {
        if (active) {
          setSessions(history.data)
          setHistoryError('')
        }
      })
      .catch(() => {
        if (active) setHistoryError('No se pudo cargar el historial.')
      })
    return () => {
      active = false
    }
  }, [allowed, token, refresh])
  useEffect(() => {
    const update = () => setRefresh((value) => value + 1)
    window.addEventListener('focus', update)
    return () => window.removeEventListener('focus', update)
  }, [])

  if (loading || employeeLoading)
    return (
      <main role="status" className="p-10">
        Verificando acceso…
      </main>
    )
  if (!session)
    return <Navigate to="/login" replace state={{ from: { pathname: '/admin/caja' } }} />
  if (!allowed)
    return (
      <main role="alert" className="p-10">
        Esta cuenta no tiene permiso para consultar caja.
      </main>
    )
  const current = status?.sesionActiva ?? null
  const values = current
    ? [
        ['Con cuánto abriste', current.fondoInicial],
        ['Cobros en efectivo', current.ingresos],
        ['Salidas de efectivo', current.egresos],
        ['Debería haber', current.saldoEsperado],
      ]
    : []

  return (
    <main className="min-h-screen bg-slate-50 px-5 py-8 text-slate-950 sm:px-8">
      <PageMetadata
        title="Caja"
        description="Apertura, cobros y cierre de efectivo del taller."
        indexable={false}
      />
      <div className="mx-auto max-w-6xl">
        <AdminNavigation title="Caja" employee={employee} onSignOut={() => void signOut()} />
        <section className="cash-daily-panel" aria-label="Caja del día">
          <header className="cash-daily-heading">
            <div>
              <h2>
                {!status || error
                  ? 'Estado de la caja'
                  : current
                    ? 'Tu caja está abierta'
                    : 'Caja cerrada'}
              </h2>
              {current && (
                <p>
                  Abriste el {datetime(current.fechaApertura)} ·{' '}
                  {current.usuarioApertura.displayName ?? 'Personal del taller'}
                </p>
              )}
            </div>
            {status && !error && (
              <span className={current ? 'cash-state cash-state--open' : 'cash-state'}>
                {current ? 'ABIERTA' : 'CERRADA'}
              </span>
            )}
          </header>
          {error && (
            <div className="cash-action-error" role="alert">
              <p>{error}</p>
              <button type="button" onClick={() => setRefresh((value) => value + 1)}>
                Actualizar estado
              </button>
            </div>
          )}
          {!status && !error && <p role="status">Consultando la caja…</p>}
          {current && !error && (
            <>
              <dl className="cash-balances">
                {values.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{money(value)}</dd>
                  </div>
                ))}
              </dl>
              <p className="cash-currency-note">
                Este saldo es solo efectivo. Los pagos con tarjeta y transferencia se consultan en
                el historial de cobros.
              </p>
            </>
          )}
          {status && !error && token && (
            <CashDailyActions
              token={token}
              activeSession={current}
              administrator={employee?.role === 'ADMINISTRADOR'}
              onChanged={refreshStatus}
            />
          )}
        </section>
        <div className="cash-secondary-links" aria-label="Consultas adicionales de caja">
          {can('cuentas.ver') && (
            <Link to="/admin/caja/cuentas-por-cobrar">Cuentas pendientes</Link>
          )}
          {can('caja.ver') && <Link to="/admin/caja/historial">Ver historial</Link>}
        </div>
        <section className="cash-recent-sessions" aria-labelledby="recent-cash-title">
          <h2 id="recent-cash-title">Últimas aperturas y cierres</h2>
          {historyError ? (
            <p role="status">{historyError}</p>
          ) : sessions === null ? (
            <p role="status">Cargando historial…</p>
          ) : sessions.length === 0 ? (
            <p>Todavía no hay aperturas registradas.</p>
          ) : (
            <ul>
              {sessions.slice(0, 3).map((item) => (
                <li key={item.id}>
                  <div>
                    <strong>{datetime(item.fechaApertura)}</strong>
                    <p>{item.usuarioApertura.displayName ?? 'Personal del taller'}</p>
                  </div>
                  <p>
                    Abriste con <strong>{money(item.fondoInicial)}</strong>
                  </p>
                  <p>
                    {item.estado === 'CERRADA' ? (
                      <>
                        Cerraste con <strong>{money(item.efectivoContadoCierre)}</strong>
                        <span className="block text-xs">
                          Diferencia: {money(item.diferenciaCierre)}
                        </span>
                      </>
                    ) : (
                      'Sigue abierta'
                    )}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  )
}
