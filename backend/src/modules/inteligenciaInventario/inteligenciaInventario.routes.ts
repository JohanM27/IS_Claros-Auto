import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { Router, type RequestHandler } from 'express'
import { requireRoles } from '../auth/auth.middleware.js'
import { HttpError } from '../../utils/httpError.js'

export type DemandDashboard = {
  summary: Record<string, unknown>
  history: Array<Record<string, unknown>>
  predictions: Array<Record<string, unknown>>
  categories: Array<Record<string, unknown>>
  metrics: Array<Record<string, unknown>>
  evaluation: Array<Record<string, unknown>>
  validation: Record<string, unknown>
}

type RouterDependencies = {
  enabled?: () => boolean
  loadResults?: () => Promise<DemandDashboard>
}

const resultPath = () =>
  process.env.DATA_SCIENCE_RESULTS_DIR
    ? resolve(process.env.DATA_SCIENCE_RESULTS_DIR, 'dashboard.json')
    : resolve(import.meta.dirname, '../../../../data-science/results/dashboard.json')

async function loadLocalResults(): Promise<DemandDashboard> {
  try {
    return JSON.parse(await readFile(resultPath(), 'utf8')) as DemandDashboard
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      throw new HttpError(
        503,
        'DATA_SCIENCE_RESULTS_UNAVAILABLE',
        'Ejecuta el modelo local para generar los resultados experimentales.',
      )
    }
    if (error instanceof SyntaxError) {
      throw new HttpError(
        503,
        'DATA_SCIENCE_RESULTS_INVALID',
        'El archivo de resultados no es válido.',
      )
    }
    throw error
  }
}

function experimentalAccessEnabled() {
  return (
    process.env.NODE_ENV !== 'production' &&
    process.env.DATA_SCIENCE_EXPERIMENTAL_ENABLED === 'true'
  )
}

export function createDemandForecastRouter(
  authenticate: RequestHandler,
  dependencies: RouterDependencies = {},
) {
  const router = Router()
  const enabled = dependencies.enabled ?? experimentalAccessEnabled
  const loadResults = dependencies.loadResults ?? loadLocalResults

  router.use(authenticate, requireRoles('ADMINISTRADOR'))
  router.use((_request, response, next) => {
    if (!enabled()) {
      response
        .status(404)
        .json({ error: { code: 'NOT_FOUND', message: 'No se encontró el recurso solicitado.' } })
      return
    }
    response.set('Cache-Control', 'no-store')
    next()
  })

  const serve =
    (select: (dashboard: DemandDashboard) => unknown): RequestHandler =>
    async (_request, response, next) => {
      try {
        const dashboard = await loadResults()
        response.json({ data: select(dashboard) })
      } catch (error) {
        next(error)
      }
    }

  router.get(
    '/',
    serve((dashboard) => dashboard.summary),
  )
  router.get(
    '/historial',
    serve((dashboard) => dashboard.history),
  )
  router.get(
    '/predicciones',
    serve((dashboard) => dashboard.predictions),
  )
  router.get(
    '/categorias',
    serve((dashboard) => dashboard.categories),
  )
  router.get(
    '/metricas',
    serve((dashboard) => dashboard.metrics),
  )
  router.get(
    '/evaluacion',
    serve((dashboard) => dashboard.evaluation),
  )
  router.get(
    '/modelo',
    serve((dashboard) => ({ modeloSeleccionado: dashboard.summary.modeloSeleccionado })),
  )
  return router
}
