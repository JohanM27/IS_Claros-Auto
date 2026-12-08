import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { AdminNavigation } from '../components/AdminNavigation'
import { PageMetadata } from '../components/PageMetadata'
import {
  getDemandForecastCategories,
  getDemandForecastHistory,
  getDemandForecastMetrics,
  getDemandForecastPredictions,
  getDemandForecastSummary,
  type DemandCategory,
  type DemandHistoryRow,
  type DemandModelMetric,
  type DemandPrediction,
  type DemandSummary,
} from '../services/api'

const number = new Intl.NumberFormat('es-HN', { maximumFractionDigits: 1 })
const monthLabel = (iso: string) =>
  new Intl.DateTimeFormat('es-HN', { month: 'short', year: '2-digit', timeZone: 'UTC' }).format(
    new Date(`${iso.slice(0, 10)}T12:00:00Z`),
  )

type ForecastData = {
  summary: DemandSummary
  history: DemandHistoryRow[]
  predictions: DemandPrediction[]
  categories: DemandCategory[]
  metrics: DemandModelMetric[]
}

export function filterDemandPredictions(
  rows: DemandPrediction[],
  product: string,
  category: string,
) {
  return rows.filter(
    (row) => (!product || row.sku === product) && (!category || row.categoria === category),
  )
}

function ChartPanel({
  title,
  description,
  children,
}: {
  title: string
  description: string
  children: ReactNode
}) {
  return (
    <section className="min-w-0 border border-slate-200 bg-white p-5" aria-label={title}>
      <div className="mb-5">
        <h2 className="text-lg font-bold text-slate-950">{title}</h2>
        <p className="mt-1 text-sm text-slate-600">{description}</p>
      </div>
      {children}
    </section>
  )
}

function MonthlyLineChart({
  rows,
  predictions,
}: {
  rows: DemandHistoryRow[]
  predictions?: DemandPrediction[]
}) {
  const actual = useMemo(() => {
    const byMonth = new Map<string, number>()
    rows.forEach((row) =>
      byMonth.set(row.mes, (byMonth.get(row.mes) ?? 0) + row.cantidad_consumida),
    )
    return [...byMonth.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([mes, value]) => ({ mes, value }))
  }, [rows])
  const estimate = predictions?.reduce((sum, row) => sum + row.demanda_estimada, 0) ?? null
  const labels = actual.map((point) => point.mes)
  if (predictions?.length) labels.push(predictions[0].mes_prediccion)
  const values = actual.map((point) => point.value)
  const max = Math.max(1, ...values, ...(estimate === null ? [] : [estimate]))
  const x = (index: number) => 26 + (index / Math.max(1, labels.length - 1)) * 680
  const y = (value: number) => 192 - (value / max) * 156
  const actualPoints = values.map((value, index) => `${x(index)},${y(value)}`).join(' ')
  const predictedPoints =
    estimate === null ? '' : `${actualPoints} ${x(labels.length - 1)},${y(estimate)}`

  return (
    <div className="overflow-x-auto">
      <svg
        viewBox="0 0 730 238"
        className="h-56 min-w-[38rem] w-full"
        role="img"
        aria-label={
          predictions?.length
            ? 'Consumo mensual histórico y demanda total estimada para el próximo mes'
            : 'Unidades consumidas por mes'
        }
      >
        {[0, 1, 2, 3].map((step) => {
          const gridY = 192 - step * 52
          return (
            <line
              key={step}
              x1="20"
              x2="710"
              y1={gridY}
              y2={gridY}
              stroke="#e5e7eb"
              strokeWidth="1"
            />
          )
        })}
        {actual.length > 1 && (
          <polyline
            points={actualPoints}
            fill="none"
            stroke="#26282b"
            strokeWidth="3"
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        )}
        {estimate !== null && (
          <polyline
            points={predictedPoints}
            fill="none"
            stroke="#d52b38"
            strokeWidth="3"
            strokeDasharray="7 6"
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        )}
        {actual.map((point, index) => (
          <circle key={point.mes} cx={x(index)} cy={y(point.value)} r="4" fill="#26282b" />
        ))}
        {estimate !== null && (
          <circle cx={x(labels.length - 1)} cy={y(estimate)} r="5" fill="#d52b38" />
        )}
        {[0, 3, 6, 9, labels.length - 1]
          .filter((index, position, all) => all.indexOf(index) === position && labels[index])
          .map((index) => (
            <text
              key={labels[index]}
              x={x(index)}
              y="218"
              textAnchor="middle"
              fontSize="11"
              fill="#575b61"
            >
              {monthLabel(labels[index])}
            </text>
          ))}
      </svg>
      <div
        className="mt-2 flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-700"
        aria-hidden="true"
      >
        <span className="inline-flex items-center gap-2">
          <i className="h-0.5 w-5 bg-slate-800" />
          Consumo observado
        </span>
        {estimate !== null && (
          <span className="inline-flex items-center gap-2">
            <i className="h-0.5 w-5 border-t-2 border-dashed border-red-700" />
            Estimación · {number.format(estimate)} unidades
          </span>
        )}
      </div>
    </div>
  )
}

function RankedBars({
  rows,
  labelKey,
  valueKey,
  label,
}: {
  rows: Array<Record<string, unknown>>
  labelKey: string
  valueKey: string
  label: string
}) {
  const maximum = Math.max(1, ...rows.map((row) => Number(row[valueKey] ?? 0)))
  if (!rows.length) return <p className="text-sm text-slate-600">No hay valores disponibles.</p>
  return (
    <ol className="space-y-4" aria-label={label}>
      {rows.map((row) => {
        const value = Number(row[valueKey] ?? 0)
        return (
          <li key={String(row[labelKey])}>
            <div className="mb-1 flex justify-between gap-4 text-sm">
              <span className="min-w-0 truncate font-medium text-slate-800">
                {String(row[labelKey])}
              </span>
              <strong className="shrink-0 tabular-nums">{number.format(value)}</strong>
            </div>
            <div
              className="h-2 bg-slate-100"
              role="meter"
              aria-label={`${String(row[labelKey])}: ${number.format(value)} ${label}`}
              aria-valuemin={0}
              aria-valuemax={maximum}
              aria-valuenow={value}
            >
              <div
                className="h-full bg-[#d52b38]"
                style={{ width: `${Math.max(value ? 2 : 0, (value / maximum) * 100)}%` }}
              />
            </div>
          </li>
        )
      })}
    </ol>
  )
}

function Stat({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="border-t-2 border-slate-800 bg-white px-4 py-4">
      <p className="text-sm font-medium text-slate-600">{label}</p>
      <p className="mt-2 text-2xl font-bold tracking-tight text-slate-950 tabular-nums">{value}</p>
      <p className="mt-1 text-xs text-slate-500">{detail}</p>
    </div>
  )
}

export function DemandForecastPage() {
  const { session, employee, employeeLoading, loading, signOut } = useAuth()
  const token = session?.access_token
  const [data, setData] = useState<ForecastData | null>(null)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [productFilter, setProductFilter] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')

  useEffect(() => {
    if (!token || employeeLoading || employee?.role !== 'ADMINISTRADOR') return
    let active = true
    void Promise.all([
      getDemandForecastSummary(token),
      getDemandForecastHistory(token),
      getDemandForecastPredictions(token),
      getDemandForecastCategories(token),
      getDemandForecastMetrics(token),
    ])
      .then(([summary, history, predictions, categories, metrics]) => {
        if (active) {
          setData({ summary, history, predictions, categories, metrics })
          setError('')
        }
      })
      .catch((cause: unknown) => {
        if (active)
          setError(
            cause instanceof Error
              ? cause.message
              : 'No se pudieron cargar los resultados locales.',
          )
      })
    return () => {
      active = false
    }
  }, [token, employee, employeeLoading, refresh])

  const filteredPredictions = useMemo(
    () => filterDemandPredictions(data?.predictions ?? [], productFilter, categoryFilter),
    [data?.predictions, productFilter, categoryFilter],
  )
  const products = data?.predictions ?? []
  const categories = [...new Set(products.map((item) => item.categoria))].sort()

  if (loading)
    return (
      <main role="status" className="p-10 text-center">
        Verificando sesión…
      </main>
    )
  if (!session)
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: { pathname: '/admin/inteligencia-inventario' } }}
      />
    )

  return (
    <main className="min-h-screen bg-slate-50 px-5 py-8 text-slate-950 sm:px-8">
      <PageMetadata
        title="Inteligencia de inventario"
        description="Módulo académico local de predicción de demanda por repuesto."
        indexable={false}
      />
      <div className="mx-auto max-w-7xl">
        <AdminNavigation
          title="Inteligencia de inventario"
          employee={employee}
          onSignOut={() => void signOut()}
        />
        {employeeLoading ? (
          <p role="status">Verificando permisos…</p>
        ) : employee?.role !== 'ADMINISTRADOR' ? (
          <p role="alert" className="border border-red-300 bg-red-50 p-4 text-red-900">
            Este módulo experimental está disponible únicamente para administración.
          </p>
        ) : (
          <>
            <header className="mb-7 flex flex-wrap items-end justify-between gap-4 border-b border-slate-300 pb-5">
              <div>
                <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
                  Demanda de repuestos
                </h1>
                <p className="mt-2 max-w-2xl text-slate-600">
                  Lectura mensual del consumo y estimación por SKU a partir del archivo académico.
                </p>
              </div>
              <button
                type="button"
                className="button border border-slate-300 bg-white text-slate-900 hover:bg-slate-100"
                onClick={() => setRefresh((value) => value + 1)}
              >
                Actualizar resultados
              </button>
            </header>

            <p
              role="note"
              className="mb-7 border border-amber-300 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-950"
            >
              Módulo experimental de Ciencia de Datos II. Los resultados se basan en datos simulados
              y no representan el inventario ni la demanda real de Claros Auto.
            </p>

            {error && (
              <div role="alert" className="mb-6 border border-red-300 bg-red-50 p-4 text-red-900">
                <p className="font-semibold">No se pudieron cargar los resultados</p>
                <p className="mt-1 text-sm">{error}</p>
              </div>
            )}
            {!data && !error && (
              <p role="status" className="mb-6 border border-slate-200 bg-white p-4">
                Cargando resultados locales…
              </p>
            )}

            {data && (
              <>
                <section
                  aria-label="Indicadores de demanda"
                  className="mb-8 grid gap-3 sm:grid-cols-2 xl:grid-cols-5"
                >
                  <Stat
                    label="Unidades consumidas"
                    value={number.format(data.summary.unidadesHistoricas)}
                    detail="En el historial analizado"
                  />
                  <Stat
                    label={`Demanda estimada · ${monthLabel(data.summary.mesPrediccion)}`}
                    value={number.format(data.summary.demandaProximoMes)}
                    detail="Suma de las estimaciones por SKU"
                  />
                  <Stat
                    label="Productos analizados"
                    value={number.format(data.summary.productosAnalizados)}
                    detail="Identificados por SKU"
                  />
                  <Stat
                    label="Mayor demanda estimada"
                    value={number.format(data.summary.productoMayorDemanda.demandaEstimada)}
                    detail={`${data.summary.productoMayorDemanda.sku} · ${data.summary.productoMayorDemanda.producto}`}
                  />
                  <Stat
                    label="Modelo elegido"
                    value={data.summary.modeloSeleccionado}
                    detail="Criterio principal: menor MAE"
                  />
                </section>

                <section
                  aria-label="Gráficas de demanda"
                  className="mb-8 grid gap-4 xl:grid-cols-2"
                >
                  <ChartPanel
                    title="Consumo mensual"
                    description="Unidades observadas, sumadas para todos los productos."
                  >
                    <MonthlyLineChart rows={data.history} />
                  </ChartPanel>
                  <ChartPanel
                    title="Historial y siguiente periodo"
                    description="La línea roja marca la suma proyectada del mes siguiente."
                  >
                    <MonthlyLineChart rows={data.history} predictions={data.predictions} />
                  </ChartPanel>
                  <ChartPanel
                    title="Demanda estimada por producto"
                    description="Unidades proyectadas por SKU para el próximo mes."
                  >
                    <RankedBars
                      rows={[...data.predictions].sort(
                        (a, b) => b.demanda_estimada - a.demanda_estimada,
                      )}
                      labelKey="producto"
                      valueKey="demanda_estimada"
                      label="unidades estimadas"
                    />
                  </ChartPanel>
                  <ChartPanel
                    title="Demanda estimada por categoría"
                    description="Suma de las proyecciones de los SKU de cada categoría."
                  >
                    <RankedBars
                      rows={data.categories}
                      labelKey="categoria"
                      valueKey="demanda_estimada"
                      label="unidades estimadas"
                    />
                  </ChartPanel>
                </section>

                <section
                  className="mb-8 border border-slate-200 bg-white p-5"
                  aria-labelledby="model-metrics-heading"
                >
                  <div className="mb-4">
                    <h2 id="model-metrics-heading" className="text-lg font-bold">
                      Comparación de modelos
                    </h2>
                    <p className="mt-1 text-sm text-slate-600">
                      Validación cronológica de un paso y ventanas expansivas; menor MAE obtiene
                      prioridad.
                    </p>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[42rem] border-collapse text-left text-sm">
                      <thead className="bg-slate-100 text-xs uppercase tracking-wide text-slate-600">
                        <tr>
                          <th scope="col" className="p-3">
                            Modelo
                          </th>
                          <th scope="col" className="p-3">
                            MAE ↓
                          </th>
                          <th scope="col" className="p-3">
                            RMSE
                          </th>
                          <th scope="col" className="p-3">
                            MAPE
                          </th>
                          <th scope="col" className="p-3">
                            Casos MAPE excluidos
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {data.metrics.map((metric) => (
                          <tr
                            key={metric.modelo}
                            className={
                              metric.modelo === data.summary.modeloSeleccionado
                                ? 'bg-red-50/60'
                                : ''
                            }
                          >
                            <th scope="row" className="p-3 font-semibold">
                              {metric.modelo}
                              {metric.modelo === data.summary.modeloSeleccionado && (
                                <span className="ml-2 text-xs font-medium text-red-800">
                                  Seleccionado
                                </span>
                              )}
                            </th>
                            <td className="p-3 tabular-nums">{number.format(metric.mae)}</td>
                            <td className="p-3 tabular-nums">{number.format(metric.rmse)}</td>
                            <td className="p-3 tabular-nums">
                              {metric.mape_porcentaje === null
                                ? '—'
                                : `${number.format(metric.mape_porcentaje)}%`}
                            </td>
                            <td className="p-3 tabular-nums">
                              {number.format(metric.casos_mape_excluidos)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>

                <section
                  className="border border-slate-200 bg-white"
                  aria-labelledby="predictions-heading"
                >
                  <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 p-5">
                    <div>
                      <h2 id="predictions-heading" className="text-lg font-bold">
                        Predicciones por repuesto
                      </h2>
                      <p className="mt-1 text-sm text-slate-600">
                        {filteredPredictions.length} de {products.length} productos
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-3">
                      <label className="grid gap-1 text-sm font-medium text-slate-700">
                        Producto
                        <select
                          value={productFilter}
                          onChange={(event) => setProductFilter(event.target.value)}
                          className="min-h-10 min-w-48 rounded border border-slate-300 bg-white px-3"
                        >
                          <option value="">Todos los productos</option>
                          {products.map((row) => (
                            <option key={row.sku} value={row.sku}>
                              {row.sku} · {row.producto}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="grid gap-1 text-sm font-medium text-slate-700">
                        Categoría
                        <select
                          value={categoryFilter}
                          onChange={(event) => setCategoryFilter(event.target.value)}
                          className="min-h-10 min-w-40 rounded border border-slate-300 bg-white px-3"
                        >
                          <option value="">Todas las categorías</option>
                          {categories.map((category) => (
                            <option key={category}>{category}</option>
                          ))}
                        </select>
                      </label>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table
                      aria-label="Predicciones estimadas por producto"
                      className="w-full min-w-[58rem] border-collapse text-left text-sm"
                    >
                      <thead className="bg-slate-100 text-xs uppercase tracking-wide text-slate-600">
                        <tr>
                          <th scope="col" className="p-3">
                            SKU / producto
                          </th>
                          <th scope="col" className="p-3">
                            Categoría
                          </th>
                          <th scope="col" className="p-3">
                            Último mes
                          </th>
                          <th scope="col" className="p-3">
                            Consumo
                          </th>
                          <th scope="col" className="p-3">
                            Demanda estimada
                          </th>
                          <th scope="col" className="p-3">
                            Variación
                          </th>
                          <th scope="col" className="p-3">
                            Modelo
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {filteredPredictions.map((row) => (
                          <tr key={row.sku}>
                            <th scope="row" className="p-3">
                              <span className="block font-semibold">{row.producto}</span>
                              <span className="mt-0.5 block text-xs font-normal text-slate-500">
                                {row.sku}
                              </span>
                            </th>
                            <td className="p-3">{row.categoria}</td>
                            <td className="p-3">{monthLabel(row.ultimo_mes)}</td>
                            <td className="p-3 tabular-nums">
                              {number.format(row.consumo_ultimo_mes)}
                            </td>
                            <td className="p-3 font-semibold tabular-nums">
                              {number.format(row.demanda_estimada)}
                            </td>
                            <td className="p-3 tabular-nums">
                              {row.variacion_porcentual === null
                                ? 'No calculable'
                                : `${row.variacion_porcentual > 0 ? '+' : ''}${number.format(row.variacion_porcentual)}%`}
                            </td>
                            <td className="p-3">{row.modelo}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {filteredPredictions.length === 0 && (
                      <p className="p-8 text-center text-slate-600">
                        No hay productos con estos filtros.
                      </p>
                    )}
                  </div>
                </section>
                <p className="mt-4 text-sm leading-6 text-slate-600">
                  Estas estimaciones no generan órdenes de compra ni modifican existencias. El
                  dataset no contiene inventario actual ni tiempos de reposición.
                </p>
              </>
            )}
          </>
        )}
      </div>
    </main>
  )
}
