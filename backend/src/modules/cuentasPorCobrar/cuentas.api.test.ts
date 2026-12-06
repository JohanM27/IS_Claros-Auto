import express from 'express'
import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { crearRutasCuentasPorCobrar } from './cuentas.routes.js'

function makeApp(role: 'ADMINISTRADOR' | 'RECEPCIONISTA' | 'MECANICO') {
  const app = express()
  const authenticate: express.RequestHandler = (_request, _response, next) => {
    Object.assign(_request, { employeeIdentity: { userId: '11111111-1111-4111-8111-111111111111', role } })
    next()
  }
  app.use(express.json())
  app.use('/api/cuentas-por-cobrar', crearRutasCuentasPorCobrar(authenticate))
  return app
}

describe('permisos de cuentas por cobrar', () => {
  it('bloquea al mecánico en la consulta de alertas', async () => {
    const response = await request(makeApp('MECANICO')).get('/api/cuentas-por-cobrar/alertas')
    expect(response.status).toBe(403)
  })

  it('no expone el resumen financiero global a recepción', async () => {
    const response = await request(makeApp('RECEPCIONISTA')).get('/api/cuentas-por-cobrar/resumen')
    expect(response.status).toBe(403)
  })

  it('reserva la autorización y modificación de crédito a administración', async () => {
    const app = makeApp('RECEPCIONISTA')
    const body = { fechaVencimiento: '2026-12-20', motivo: 'Solicita ampliación de plazo' }
    const authorize = await request(app).post('/api/cuentas-por-cobrar/ventas/11111111-1111-4111-8111-111111111111/autorizar-credito').send(body)
    const update = await request(app).patch('/api/cuentas-por-cobrar/ventas/11111111-1111-4111-8111-111111111111/vencimiento').send(body)
    expect(authorize.status).toBe(403)
    expect(update.status).toBe(403)
  })
})
