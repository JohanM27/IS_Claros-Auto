import { useEffect, useState } from 'react'
import { useAuth } from '../auth/AuthContext'
import { AdminNavigation } from '../components/AdminNavigation'
import { adminSettingsRequest } from '../services/api'
type Matrix = {
  catalogo: { codigo: string; modulo: string; nombre: string; configurable: boolean }[]
  configuracion: { revocados: string[]; revision: number; fechaActualizacion: string } | null
  usuariosAfectados: number
}
export function RolePermissionsPage() {
  const { session, employee, signOut } = useAuth(),
    token = session?.access_token
  const [matrix, setMatrix] = useState<Matrix | null>(null),
    [revoked, setRevoked] = useState<string[]>([]),
    [search, setSearch] = useState(''),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false),
    [review, setReview] = useState(false)
  useEffect(() => {
    if (!token || employee?.role !== 'ADMINISTRADOR') return
    let active = true
    void adminSettingsRequest<Matrix>('/permisos', token)
      .then((x) => {
        if (active) {
          setMatrix(x)
          setRevoked(x.configuracion?.revocados ?? [])
        }
      })
      .catch((e) => {
        if (active) setError(e.message)
      })
    return () => {
      active = false
    }
  }, [token, employee?.role])
  if (employee?.role !== 'ADMINISTRADOR')
    return (
      <main role="alert" className="p-8">
        Acceso denegado.
      </main>
    )
  const previous = matrix?.configuracion?.revocados ?? [],
    removed = revoked.filter((x) => !previous.includes(x)),
    added = previous.filter((x) => !revoked.includes(x))
  async function save() {
    if (!token || !matrix) return
    setBusy(true)
    try {
      await adminSettingsRequest('/roles/RECEPCIONISTA/permisos', token, 'PUT', {
        revocados: revoked,
        revision: matrix.configuracion?.revision ?? 0,
        confirmar: true,
      })
      const fresh = await adminSettingsRequest<Matrix>('/permisos', token)
      setMatrix(fresh)
      setRevoked(fresh.configuracion?.revocados ?? [])
      setReview(false)
      setMessage('Permisos guardados. El backend aplica los cambios en cada solicitud.')
      window.dispatchEvent(new Event('claros-permissions-refresh'))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="min-h-screen bg-slate-50 p-6">
      <div className="mx-auto max-w-6xl">
        <AdminNavigation
          title="Roles y permisos"
          employee={employee}
          onSignOut={() => void signOut()}
        />
        <p>
          Solo se pueden revocar o restaurar permisos operativos de recepción. Los permisos
          sensibles y esenciales de administración están protegidos.
        </p>
        {error && (
          <p role="alert" className="my-4 rounded border border-red-300 bg-red-50 p-4">
            {error}
          </p>
        )}
        {message && <p role="status">{message}</p>}
        {!matrix ? (
          <p>Cargando matriz…</p>
        ) : (
          <>
            <div className="my-4 flex flex-wrap gap-3">
              <input
                aria-label="Buscar permisos"
                className="rounded border p-3"
                placeholder="Nombre o módulo"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <button
                className="rounded border p-3"
                onClick={() => {
                  setRevoked([])
                  setReview(true)
                }}
              >
                Restaurar operativos predeterminados
              </button>
            </div>
            <div className="overflow-x-auto rounded border bg-white">
              <table className="w-full min-w-[650px] text-left">
                <thead>
                  <tr>
                    {['Módulo', 'Acción', 'Administrador', 'Recepcionista'].map((label) => (
                      <th className="p-3" key={label}>
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {matrix.catalogo
                    .filter((x) =>
                      (x.modulo + ' ' + x.nombre + ' ' + x.codigo)
                        .toLowerCase()
                        .includes(search.toLowerCase()),
                    )
                    .map((p) => (
                      <tr key={p.codigo} className="border-t">
                        <td className="p-3">{p.modulo}</td>
                        <td>
                          {p.nombre}
                          <small className="block text-slate-600">{p.codigo}</small>
                        </td>
                        <td>Concedido · Protegido</td>
                        <td>
                          {p.configurable ? (
                            <label>
                              <input
                                type="checkbox"
                                checked={!revoked.includes(p.codigo)}
                                aria-label={p.codigo}
                                onChange={(e) => {
                                  setRevoked((xs) =>
                                    e.target.checked
                                      ? xs.filter((x) => x !== p.codigo)
                                      : [...xs, p.codigo],
                                  )
                                  setReview(false)
                                }}
                              />{' '}
                              {!revoked.includes(p.codigo) ? 'Concedido' : 'Denegado'}
                            </label>
                          ) : (
                            <span>Denegado · Protegido</span>
                          )}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            <button
              disabled={busy || (!added.length && !removed.length)}
              className="my-4 rounded bg-blue-700 px-5 py-3 font-bold text-white disabled:opacity-50"
              onClick={() => setReview(true)}
            >
              Revisar cambios
            </button>
            {review && (
              <section className="rounded border border-amber-400 bg-amber-50 p-5" role="alert">
                <h2 className="font-bold">Confirmación de cambios para Recepcionista</h2>
                <p>Usuarios activos afectados: {matrix.usuariosAfectados}</p>
                <p>Permisos agregados: {added.join(', ') || 'Ninguno'}</p>
                <p>Permisos eliminados: {removed.join(', ') || 'Ninguno'}</p>
                <p>
                  Las sesiones actuales perderán acceso a las operaciones revocadas en su siguiente
                  solicitud.
                </p>
                <button
                  disabled={busy}
                  className="mt-3 rounded border border-amber-700 px-4 py-3"
                  onClick={() => void save()}
                >
                  Confirmo modificar estos permisos
                </button>
              </section>
            )}
          </>
        )}
      </div>
    </main>
  )
}
