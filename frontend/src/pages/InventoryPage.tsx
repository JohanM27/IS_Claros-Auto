import { useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { AdminNavigation } from '../components/AdminNavigation'
import { PageMetadata } from '../components/PageMetadata'
import {
  getAdminInventorySummary,
  getInventoryAlerts,
  type AdminInventorySummary,
  type InventoryPart,
} from '../services/api'
import { InventoryAvailabilityBadge } from '../components/InventoryAvailabilityBadge'

const inventorySections = [
  {
    title: 'Repuestos',
    description: 'Catálogo, SKU y disponibilidad.',
    to: '/admin/inventario/repuestos',
  },
  {
    title: 'Categorías',
    description: 'Organización de repuestos.',
    to: '/admin/inventario/categorias',
  },
  {
    title: 'Movimientos',
    description: 'Entradas, salidas e historial de existencias.',
    to: '/admin/inventario/movimientos',
  },
]

function formatInventoryValue(value: string) {
  return new Intl.NumberFormat('es-HN', {
    style: 'currency',
    currency: 'HNL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value))
}

export function InventoryPage() {
  const { session, employee, employeeLoading, loading, signOut } = useAuth()
  const accessToken = session?.access_token
  const [summaryLookup, setSummaryLookup] = useState<{
    accessToken: string
    summary: AdminInventorySummary | null
    alerts: InventoryPart[]
    error: string
  } | null>(null)
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    const refreshOnFocus = () => setRefresh((value) => value + 1)
    window.addEventListener('focus', refreshOnFocus)
    return () => window.removeEventListener('focus', refreshOnFocus)
  }, [])

  useEffect(() => {
    if (!accessToken || employeeLoading || !employee) return
    if (employee.role !== 'ADMINISTRADOR' && employee.role !== 'RECEPCIONISTA') return
    let active = true
    void Promise.all([getAdminInventorySummary(accessToken), getInventoryAlerts(accessToken)])
      .then(([summary, alerts]) => {
        if (active) setSummaryLookup({ accessToken, summary, alerts, error: '' })
      })
      .catch((cause: unknown) => {
        if (active)
          setSummaryLookup({
            accessToken,
            summary: null,
            alerts: [],
            error: cause instanceof Error ? cause.message : 'No se pudo cargar el inventario.',
          })
      })

    return () => {
      active = false
    }
  }, [accessToken, employee, employeeLoading, refresh])

  const currentSummary = summaryLookup?.accessToken === accessToken ? summaryLookup : null
  const summary = currentSummary?.summary ?? null
  const summaryLoading = Boolean(accessToken && employee && !employeeLoading && !currentSummary)

  if (loading) return <main className="p-10 text-center">Verificando sesión…</main>
  if (!session)
    return <Navigate to="/login" replace state={{ from: { pathname: '/admin/inventario' } }} />

  return (
    <main className="min-h-screen bg-slate-50 px-5 py-10 text-slate-950 sm:px-8">
      <PageMetadata
        title="Inventario"
        description="Panel privado del inventario de Claros Auto."
        indexable={false}
      />
      <div className="mx-auto max-w-6xl">
        <AdminNavigation title="Inventario" employee={employee} onSignOut={() => void signOut()} />
        {employeeLoading ? (
          <p role="status">Verificando permisos…</p>
        ) : !employee || employee.role === 'MECANICO' ? (
          <p role="alert" className="rounded-md border border-red-300 bg-red-50 p-4 text-red-900">
            Esta cuenta no tiene un rol autorizado para consultar el inventario.
          </p>
        ) : (
          <>
            <p className="mb-6 text-lg text-slate-600">
              Consulta y control de repuestos, categorías y movimientos del taller.
            </p>
            {currentSummary?.error && (
              <p
                role="alert"
                className="mb-5 rounded-md border border-red-300 bg-red-50 p-4 text-red-900"
              >
                {currentSummary.error}
              </p>
            )}
            <section aria-labelledby="inventory-indicators" className="mb-8">
              <h2 id="inventory-indicators" className="mb-4 text-xl font-bold">
                Indicadores
              </h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  { label: 'Total de repuestos', value: summary?.totalRepuestos },
                  { label: 'Productos activos', value: summary?.productosActivos },
                  { label: 'Productos inactivos', value: summary?.productosInactivos },
                  { label: 'Productos disponibles', value: summary?.productosDisponibles },
                  { label: 'Productos con stock bajo', value: summary?.productosStockBajo },
                  { label: 'Productos agotados', value: summary?.productosAgotados },
                  ...(employee.role === 'ADMINISTRADOR'
                    ? [
                        {
                          label: 'Valor estimado a costo de compra',
                          value: summary?.valorEstimadoCompra ?? summary?.valorInventario,
                        },
                        {
                          label: 'Valor potencial a precio de venta',
                          value: summary?.valorPotencialVenta,
                        },
                        {
                          label: 'Diferencia bruta potencial',
                          value: summary?.diferenciaBrutaPotencial,
                        },
                        {
                          label: 'Productos con costos desconocidos',
                          value: summary?.costosDesconocidos,
                        },
                      ]
                    : []),
                ].map(({ label, value }) => (
                  <article
                    key={label}
                    className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
                  >
                    <h3 className="font-semibold">{label}</h3>
                    <p className="mt-2 text-sm text-slate-500">
                      {summaryLoading
                        ? 'Cargando…'
                        : currentSummary?.error
                          ? 'No disponible'
                          : value === undefined
                            ? '—'
                            : label.includes('Valor') || label.includes('Diferencia')
                              ? formatInventoryValue(String(value))
                              : value}
                    </p>
                  </article>
                ))}
              </div>
            </section>
            {employee.role === 'ADMINISTRADOR' && (
              <p className="-mt-6 mb-8 text-sm text-slate-600">
                Valores estimados en HNL con precios actuales; no representan ganancias realizadas
                ni una valoración contable.
              </p>
            )}
            <section
              aria-labelledby="inventory-distribution"
              className="mb-8 grid gap-6 lg:grid-cols-2"
            >
              <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <h2 id="inventory-distribution" className="mb-4 text-xl font-bold">
                  Disponibilidad
                </h2>
                {summaryLoading ? (
                  <p role="status">Cargando…</p>
                ) : (
                  <div className="space-y-3">
                    {[
                      ['Disponible', summary?.productosDisponibles ?? 0, 'bg-green-600'],
                      ['Stock bajo', summary?.productosStockBajo ?? 0, 'bg-amber-500'],
                      ['Agotado', summary?.productosAgotados ?? 0, 'bg-red-600'],
                      ['Inactivo', summary?.productosInactivos ?? 0, 'bg-slate-500'],
                    ].map(([label, count, color]) => {
                      const value = Number(count)
                      const total = summary?.totalRepuestos ?? 0
                      return (
                        <div key={String(label)}>
                          <div className="mb-1 flex justify-between text-sm">
                            <span>{label}</span>
                            <strong>{value}</strong>
                          </div>
                          <div className="h-2 rounded bg-slate-100">
                            <div
                              className={`h-2 rounded ${color}`}
                              style={{
                                width: `${total ? Math.max((value / total) * 100, value ? 2 : 0) : 0}%`,
                              }}
                            />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </article>
              <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <h2 className="mb-4 text-xl font-bold">Productos por categoría</h2>
                {!summary?.distribucionCategorias?.length ? (
                  <p className="text-slate-600">No hay categorías registradas.</p>
                ) : (
                  <ul className="space-y-2">
                    {summary.distribucionCategorias.map((item) => {
                      const maximum = Math.max(
                        ...summary.distribucionCategorias.map((entry) => entry.productos),
                        1,
                      )
                      return (
                        <li key={item.categoriaId} className="border-b py-2">
                          <div className="mb-1 flex justify-between gap-3">
                            <span>{item.categoria}</span>
                            <strong>{item.productos}</strong>
                          </div>
                          <div className="h-2 rounded bg-slate-100" aria-hidden="true">
                            <div
                              className="h-2 rounded bg-blue-600"
                              style={{
                                width: `${Math.max((item.productos / maximum) * 100, item.productos ? 2 : 0)}%`,
                              }}
                            />
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </article>
            </section>
            <section
              aria-labelledby="inventory-alerts"
              className="mb-8 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 id="inventory-alerts" className="text-xl font-bold">
                    Alertas de inventario
                  </h2>
                  <p className="text-sm text-slate-600">
                    Agotados primero; la cantidad sugerida solo indica lo mínimo para superar el
                    umbral.
                  </p>
                </div>
                <Link
                  to="/admin/inventario/repuestos?disponibilidad=STOCK_BAJO"
                  className="font-semibold text-blue-700 underline"
                >
                  Ver repuestos con stock bajo
                </Link>
              </div>
              {summaryLoading ? (
                <p role="status">Cargando alertas…</p>
              ) : summaryLookup?.error ? (
                <p className="text-slate-600">No se pudieron cargar las alertas.</p>
              ) : !summaryLookup?.alerts.length ? (
                <p className="text-slate-600">No hay alertas pendientes.</p>
              ) : (
                <ul className="divide-y">
                  {summaryLookup.alerts.map((item) => (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3"
                    >
                      <div>
                        <Link
                          to={`/admin/inventario/repuestos?repuestoId=${encodeURIComponent(item.id)}`}
                          className="font-semibold text-blue-700 underline"
                        >
                          {item.nombre}
                        </Link>
                        <p className="text-sm text-slate-600">
                          {item.sku} · {item.categoria.nombre} · Stock {item.stockActual} / mínimo{' '}
                          {item.stockMinimo} {item.unidadMedida}
                        </p>
                        <p className="text-xs text-slate-500">
                          Para superar el mínimo: {item.cantidadParaSuperarMinimo}{' '}
                          {item.unidadMedida}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <InventoryAvailabilityBadge status={item.estadoDisponibilidad} />
                        {employee.role === 'ADMINISTRADOR' && (
                          <Link
                            to="/admin/inventario/movimientos?accion=entrada"
                            className="text-sm font-semibold text-blue-700 underline"
                          >
                            Registrar entrada
                          </Link>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section aria-labelledby="inventory-sections">
              <h2 id="inventory-sections" className="mb-4 text-xl font-bold">
                Secciones del inventario
              </h2>
              <div className="grid gap-4 sm:grid-cols-2">
                {inventorySections.map(({ title, description, to }) => (
                  <article
                    key={title}
                    className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
                  >
                    <h3 className="text-lg font-bold">{title}</h3>
                    <p className="mt-1 text-slate-600">{description}</p>
                    <p className="mt-4 text-sm font-semibold text-slate-500">
                      {to ? (
                        <Link className="text-blue-700 underline" to={to}>
                          {title === 'Repuestos'
                            ? 'Administrar repuestos'
                            : title === 'Categorías'
                              ? 'Administrar categorías'
                              : 'Ver movimientos'}
                        </Link>
                      ) : (
                        'Disponible en un siguiente avance'
                      )}
                    </p>
                  </article>
                ))}
              </div>
            </section>
          </>
        )}
      </div>
    </main>
  )
}
