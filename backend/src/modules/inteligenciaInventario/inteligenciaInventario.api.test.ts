import express from 'express'
import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { errorHandler } from '../../middleware/errorHandler.js'
import type { EmployeeIdentity } from '../auth/auth.types.js'
import {
  createDemandForecastRouter,
  type DemandDashboard,
} from './inteligenciaInventario.routes.js'

const dashboard: DemandDashboard = {
  summary: { unidadesHistoricas: 4951, modeloSeleccionado: 'Ingenuo' },
  history: [{ sku: 'REP-001', cantidad_consumida: 10 }],
  predictions: [{ sku: 'REP-001', demanda_estimada: 12 }],
  categories: [{ categoria: 'Filtros', demanda_estimada: 12 }],
  metrics: [{ modelo: 'Ingenuo', mae: 2 }],
  evaluation: [{ mes_evaluado: '2026-10-01', real: 10, prediccion: 8 }],
  validation: { rows: 1980 },
}

function makeApp(role: EmployeeIdentity['role'] | null, enabled = true, results = dashboard) {
  const app = express()
  app.use((request, _response, next) => {
    if (role) request.employeeIdentity = { userId: 'user-id', email: null, role, displayName: null }
    next()
  })
  app.use(
    '/api/admin/inteligencia-inventario',
    createDemandForecastRouter((_req, _res, next) => next(), {
      enabled: () => enabled,
      loadResults: async () => results,
    }),
  )
  app.use(errorHandler)
  return app
}

describe('experimental inventory intelligence API', () => {
  it('requires an authenticated employee', async () => {
    const response = await request(makeApp(null)).get('/api/admin/inteligencia-inventario')
    expect(response.status).toBe(401)
  })

  it('requires an administrator role', async () => {
    const response = await request(makeApp('RECEPCIONISTA')).get(
      '/api/admin/inteligencia-inventario',
    )
    expect(response.status).toBe(403)
  })

  it('hides the experimental endpoints when disabled', async () => {
    const response = await request(makeApp('ADMINISTRADOR', false)).get(
      '/api/admin/inteligencia-inventario',
    )
    expect(response.status).toBe(404)
  })

  it.each([
    ['/', dashboard.summary],
    ['/historial', dashboard.history],
    ['/predicciones', dashboard.predictions],
    ['/categorias', dashboard.categories],
    ['/metricas', dashboard.metrics],
    ['/evaluacion', dashboard.evaluation],
    ['/modelo', { modeloSeleccionado: 'Ingenuo' }],
  ])('serves local %s results without database access', async (path, data) => {
    const response = await request(makeApp('ADMINISTRADOR')).get(
      `/api/admin/inteligencia-inventario${path}`,
    )
    expect(response.status).toBe(200)
    expect(response.body.data).toEqual(data)
    expect(response.headers['cache-control']).toBe('no-store')
  })

  it('returns a clear error when local results have not been generated', async () => {
    const app = express()
    app.use((request, _response, next) => {
      request.employeeIdentity = {
        userId: 'user-id',
        email: null,
        role: 'ADMINISTRADOR',
        displayName: null,
      }
      next()
    })
    app.use(
      '/api/admin/inteligencia-inventario',
      createDemandForecastRouter((_req, _res, next) => next(), {
        enabled: () => true,
        loadResults: async () => {
          throw new Error('local file unavailable')
        },
      }),
    )
    app.use(errorHandler)
    const response = await request(app).get('/api/admin/inteligencia-inventario')
    expect(response.status).toBe(500)
    expect(response.body.error.message).toBe('Ocurrió un error interno.')
  })
})
