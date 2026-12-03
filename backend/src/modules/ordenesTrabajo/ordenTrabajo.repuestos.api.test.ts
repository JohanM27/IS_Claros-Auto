import request from 'supertest'
import { describe, expect, it, vi } from 'vitest'
import { createApp } from '../../app.js'

const orderId = '5a0ac46b-a8ea-4f19-9cf3-1596c3a202de'
const partId = '6b1bd57c-b9fb-4b2a-8df4-2607d4b313ef'
const key = '7c2ce68d-c0fc-40b5-89b2-fb8a849d7bcb'

function makeApp(role: 'ADMINISTRADOR' | 'RECEPCIONISTA' | 'MECANICO' | null) {
  const list = vi.fn(async (_id: string, includeCosts?: boolean) => ({
    repuestos: [],
    totalRepuestos: '0.00',
    totalManoObra: '0.00',
    totalGeneral: '0.00',
    moneda: 'HNL' as const,
    ...(includeCosts ? { adminCanReadCosts: true } : {}),
  }))
  const add = vi.fn(async (_id, _user, values) => ({
    repuesto: { id: partId, ...values, costoUnitarioReferencia: '100.00' },
    duplicate: false,
  }))
  const app = createApp({
    authenticateEmployee: (req, _res, next) => {
      if (role) req.employeeIdentity = { userId: orderId, role, email: null, displayName: null }
      next()
    },
    repuestosOrdenTrabajo: { list, add },
  })
  return { app, list, add }
}

describe('API de repuestos en órdenes de trabajo', () => {
  it('requiere sesión, bloquea mecánicos y permite solo los roles administrativos', async () => {
    const unauthenticated = makeApp(null)
    const mechanic = makeApp('MECANICO')
    const receptionist = makeApp('RECEPCIONISTA')
    expect(
      (await request(unauthenticated.app).get(`/api/admin/ordenes/${orderId}/repuestos`)).status,
    ).toBe(401)
    expect(
      (await request(mechanic.app).get(`/api/admin/ordenes/${orderId}/repuestos`)).status,
    ).toBe(403)
    expect(
      (await request(receptionist.app).get(`/api/admin/ordenes/${orderId}/repuestos`)).status,
    ).toBe(200)
    expect(receptionist.list).toHaveBeenCalledWith(orderId, false)
  })

  it('registra con el usuario de sesión, rechaza precios enviados por cliente y oculta costos a recepción', async () => {
    const receptionist = makeApp('RECEPCIONISTA')
    const response = await request(receptionist.app)
      .post(`/api/admin/ordenes/${orderId}/repuestos`)
      .send({
        repuestoId: partId,
        cantidad: '2',
        observaciones: null,
        idempotencyKey: key,
        precioUnitario: '0.01',
        usuarioId: 'otro-usuario',
        subtotal: '0.02',
      })
    expect(response.status).toBe(400)
    const accepted = await request(receptionist.app)
      .post(`/api/admin/ordenes/${orderId}/repuestos`)
      .send({
        repuestoId: partId,
        cantidad: '2',
        observaciones: null,
        idempotencyKey: key,
      })
    expect(accepted.status).toBe(201)
    expect(receptionist.add).toHaveBeenCalledWith(
      orderId,
      orderId,
      expect.objectContaining({ repuestoId: partId }),
    )
    expect(accepted.body.data.repuesto).not.toHaveProperty('costoUnitarioReferencia')
  })
})
