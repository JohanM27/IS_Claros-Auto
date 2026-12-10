import { useEffect, useState } from 'react'
import { useAuth } from '../auth/AuthContext'
import { AdminNavigation } from '../components/AdminNavigation'
import { adminSettingsRequest } from '../services/api'

type Permission = { codigo: string; modulo: string; nombre: string; configurable: boolean }
type ReceptionProfile = {
  userId: string
  nombre: string
  email: string | null
  active: boolean
  heredaPredeterminados: boolean
  permisos: string[]
  revision: number
}
type PermissionProfiles = {
  catalogo: Permission[]
  defaultPermissions: string[]
  perfiles: ReceptionProfile[]
}

export function RolePermissionsPage() {
  const { session, employee, signOut } = useAuth()
  const token = session?.access_token
  const [data, setData] = useState<PermissionProfiles | null>(null)
  const [selectedId, setSelectedId] = useState('')
  const [permissions, setPermissions] = useState<string[]>([])
  const [search, setSearch] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [review, setReview] = useState(false)
  const [restoreDefaults, setRestoreDefaults] = useState(false)

  useEffect(() => {
    if (!token || employee?.role !== 'ADMINISTRADOR') return
    let active = true
    void adminSettingsRequest<PermissionProfiles>('/perfiles', token)
      .then((profiles) => {
        if (!active) return
        setData(profiles)
        setSelectedId(profiles.perfiles[0]?.userId ?? '')
        setPermissions(profiles.perfiles[0]?.permisos ?? [])
      })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : 'No se pudieron cargar los perfiles.')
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

  const selected = data?.perfiles.find((profile) => profile.userId === selectedId)
  const previous = selected?.permisos ?? []
  const added = permissions.filter((permission) => !previous.includes(permission))
  const removed = previous.filter((permission) => !permissions.includes(permission))
  const hasChanges = Boolean(
    selected &&
      (restoreDefaults
        ? !selected.heredaPredeterminados
        : added.length > 0 || removed.length > 0),
  )

  function selectProfile(userId: string) {
    const profile = data?.perfiles.find((candidate) => candidate.userId === userId)
    setSelectedId(userId)
    setPermissions(profile?.permisos ?? [])
    setRestoreDefaults(false)
    setReview(false)
    setError('')
    setMessage('')
  }

  async function save() {
    if (!token || !selected) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const path = `/perfiles/${selected.userId}/permisos`
      if (restoreDefaults) {
        await adminSettingsRequest(path + '/restaurar', token, 'POST', {
          revision: selected.revision,
          confirmar: true,
        })
      } else {
        await adminSettingsRequest(path, token, 'PUT', {
          permisos: permissions,
          revision: selected.revision,
          confirmar: true,
        })
      }
      const fresh = await adminSettingsRequest<PermissionProfiles>('/perfiles', token)
      const updated = fresh.perfiles.find((profile) => profile.userId === selected.userId)
      setData(fresh)
      setPermissions(updated?.permisos ?? [])
      setRestoreDefaults(false)
      setReview(false)
      setMessage(
        updated
          ? `Permisos actualizados para ${updated.nombre}.`
          : 'Permisos actualizados. El backend aplica los cambios en cada solicitud.',
      )
      window.dispatchEvent(new Event('claros-permissions-refresh'))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudieron guardar los permisos.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 p-6">
      <div className="mx-auto max-w-6xl">
        <AdminNavigation
          title="Permisos por perfil"
          employee={employee}
          onSignOut={() => void signOut()}
        />
        <p>
          Solo administración puede asignar o quitar permisos operativos de los perfiles de recepción.
          Los permisos sensibles y el acceso completo del administrador están protegidos.
        </p>
        {error && (
          <p role="alert" className="my-4 rounded border border-red-300 bg-red-50 p-4">
            {error}
          </p>
        )}
        {message && <p role="status" className="my-4">{message}</p>}
        {!data ? (
          <p role="status" className="my-5">Cargando perfiles…</p>
        ) : data.perfiles.length === 0 ? (
          <p className="my-5 rounded border bg-white p-5">No hay perfiles de recepción registrados.</p>
        ) : (
          <>
            <div className="my-5 flex flex-wrap items-end gap-4">
              <label className="grid gap-2 font-semibold">
                Perfil de recepción
                <select
                  className="min-h-11 min-w-80 rounded border border-slate-300 bg-white px-3"
                  value={selectedId}
                  onChange={(event) => selectProfile(event.target.value)}
                >
                  {data.perfiles.map((profile) => (
                    <option key={profile.userId} value={profile.userId}>
                      {profile.nombre} · {profile.email ?? 'Sin correo'} ·{' '}
                      {profile.active ? 'Activo' : 'Inactivo'}
                    </option>
                  ))}
                </select>
              </label>
              {selected && (
                <p className="text-sm text-slate-600">
                  {selected.heredaPredeterminados
                    ? 'Usa los permisos predeterminados de recepción.'
                    : 'Tiene una configuración individual.'}
                </p>
              )}
            </div>

            <div className="my-4 flex flex-wrap gap-3">
              <input
                aria-label="Buscar permisos"
                className="min-h-11 rounded border border-slate-300 px-3"
                placeholder="Buscar acción o módulo"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              <button
                type="button"
                className="min-h-11 rounded border border-slate-400 bg-white px-4"
                disabled={!selected || selected.heredaPredeterminados || busy}
                onClick={() => {
                  setPermissions(data.defaultPermissions)
                  setRestoreDefaults(true)
                  setReview(false)
                }}
              >
                Restaurar valores predeterminados
              </button>
            </div>

            <div className="overflow-x-auto rounded border bg-white">
              <table className="w-full min-w-[650px] text-left">
                <thead>
                  <tr>
                    {['Módulo', 'Acción', selected ? `Permiso de ${selected.nombre}` : 'Permiso'].map(
                      (label) => (
                        <th className="p-3" key={label}>
                          {label}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {data.catalogo
                    .filter((permission) =>
                      `${permission.modulo} ${permission.nombre} ${permission.codigo}`
                        .toLowerCase()
                        .includes(search.toLowerCase()),
                    )
                    .map((permission) => (
                      <tr key={permission.codigo} className="border-t">
                        <td className="p-3">{permission.modulo}</td>
                        <td>
                          {permission.nombre}
                          <small className="block text-slate-600">{permission.codigo}</small>
                        </td>
                        <td className="p-3">
                          {permission.configurable && selected ? (
                            <label className="inline-flex min-h-11 items-center gap-2">
                              <input
                                type="checkbox"
                                checked={permissions.includes(permission.codigo)}
                                aria-label={permission.codigo}
                                disabled={busy}
                                onChange={(event) => {
                                  setPermissions((current) =>
                                    event.target.checked
                                      ? [...current, permission.codigo]
                                      : current.filter((code) => code !== permission.codigo),
                                  )
                                  setRestoreDefaults(false)
                                  setReview(false)
                                }}
                              />
                              {permissions.includes(permission.codigo) ? 'Concedido' : 'Retirado'}
                            </label>
                          ) : (
                            <span>Protegido</span>
                          )}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>

            <button
              type="button"
              disabled={busy || !hasChanges}
              className="my-4 rounded bg-blue-700 px-5 py-3 font-bold text-white disabled:opacity-50"
              onClick={() => setReview(true)}
            >
              Revisar cambios
            </button>

            {review && selected && (
              <section className="rounded border border-amber-400 bg-amber-50 p-5">
                <h2 className="font-bold">Confirmar permisos de {selected.nombre}</h2>
                {selected.email && <p>Cuenta: {selected.email}</p>}
                {restoreDefaults ? (
                  <p>Se quitarán las excepciones individuales y se restaurarán los valores predeterminados.</p>
                ) : (
                  <>
                    <p>Permisos agregados: {added.join(', ') || 'Ninguno'}</p>
                    <p>Permisos retirados: {removed.join(', ') || 'Ninguno'}</p>
                  </>
                )}
                <p>
                  La cuenta aplicará los permisos actualizados en su siguiente solicitud al backend.
                </p>
                <button
                  type="button"
                  disabled={busy || !hasChanges}
                  className="mt-3 rounded border border-amber-700 px-4 py-3"
                  onClick={() => void save()}
                >
                  Confirmar cambios
                </button>
              </section>
            )}
          </>
        )}
      </div>
    </main>
  )
}
