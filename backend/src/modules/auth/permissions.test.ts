import express from 'express'
import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { createAuthenticateEmployee } from './auth.middleware.js'
import { effectivePermissions, requiredPermissions } from './permissions.catalog.js'
import { errorHandler } from '../../middleware/errorHandler.js'
import { permisosRouter } from './permissions.routes.js'
const userId = 'fa862d22-78a8-4d12-8409-a96434910cbd'
describe('permisos efectivos', () => {
  it('protege información sensible y mantiene operaciones predeterminadas', () => {
    const permissions = effectivePermissions('RECEPCIONISTA')
    for (const code of [
      'inventario.ver_costos',
      'reportes.ver_margenes',
      'inventario.ajustar',
      'usuarios.ver',
      'permisos.editar',
      'configuracion.editar',
      'credito.autorizar',
      'caja.autorizar_diferencia',
    ])
      expect(permissions).not.toContain(code)
    for (const code of [
      'citas.ver',
      'ventas.crear',
      'pagos.registrar',
      'caja.abrir',
      'ordenes.repuestos',
    ])
      expect(permissions).toContain(code)
    expect(effectivePermissions('MECANICO')).toEqual([])
    expect(effectivePermissions('ADMINISTRADOR', ['usuarios.ver'])).toContain('usuarios.ver')
  })
  it.each([
    ['PATCH', '/api/admin/inventario/repuestos/id', 'inventario.editar'],
    ['POST', '/api/admin/inventario/movimientos/entrada', 'inventario.ajustar'],
    ['GET', '/api/admin/inventario/kardex/id/exportar', 'inventario.exportar'],
    ['GET', '/api/caja/sesiones/id/comprobante/pdf', 'caja.ver'],
    ['POST', '/api/caja/cierre', 'caja.cerrar'],
    ['POST', '/api/ventas/ordenes/id/confirmar', 'ventas.confirmar'],
    ['POST', '/api/ventas/id/pagos', 'pagos.registrar'],
    ['PATCH', '/api/configuracion/citas/id/reprogramar', 'citas.editar'],
    ['GET', '/api/reportes/caja/responsables', 'reportes.ver_financieros'],
    ['GET', '/api/ADMIN/INVENTARIO/REPUESTOS/?page=1', 'inventario.ver'],
    ['GET', '/api/recurso-nuevo', 'permisos.editar'],
  ])('mapea %s %s al permiso %s', (method, path, code) =>
    expect(requiredPermissions(method, path)).toContain(code),
  )
  it('revoca con el mismo token y no confía en un rol enviado por cliente', async () => {
    let revoked: string[] = []
    const auth = createAuthenticateEmployee({
      verifyAccessToken: async () => ({ id: userId, email: 'recepcion@example.test' }),
      findProfile: async () => ({
        role: 'RECEPCIONISTA',
        displayName: 'Recepción',
        active: true,
        permissions: effectivePermissions('RECEPCIONISTA', revoked),
      }),
    })
    const app = express()
    app.use(express.json())
    app.use(auth)
    app.post('/api/ventas/directas', (_req, res) => res.json({ ok: true }))
    app.use(errorHandler)
    expect(
      (await request(app).post('/api/ventas/directas').set('Authorization', 'Bearer same-token'))
        .status,
    ).toBe(200)
    revoked = ['ventas.crear']
    expect(
      (
        await request(app)
          .post('/api/ventas/directas')
          .set('Authorization', 'Bearer same-token')
          .send({ role: 'ADMINISTRADOR', permissions: ['ventas.crear'] })
      ).status,
    ).toBe(403)
  })
  it('rechaza modificar el rol protegido y conceder permisos sensibles o desconocidos', async () => {
    const auth = createAuthenticateEmployee({
      verifyAccessToken: async () => ({ id: userId, email: 'admin@example.test' }),
      findProfile: async () => ({ role: 'ADMINISTRADOR', displayName: 'Admin', active: true }),
    })
    const app = express()
    app.use(express.json())
    app.use('/api', permisosRouter(auth))
    app.use(errorHandler)
    expect(
      (
        await request(app)
          .put('/api/roles/ADMINISTRADOR/permisos')
          .set('Authorization', 'Bearer token')
          .send({ revocados: [], revision: 0, confirmar: true })
      ).status,
    ).toBe(403)
    expect(
      (
        await request(app)
          .put('/api/roles/RECEPCIONISTA/permisos')
          .set('Authorization', 'Bearer token')
          .send({ revocados: ['inventario.ver_costos'], revision: 0, confirmar: true })
      ).status,
    ).toBe(400)
    expect(
      (
        await request(app)
          .put('/api/roles/RECEPCIONISTA/permisos')
          .set('Authorization', 'Bearer token')
          .send({ revocados: ['inexistente'], revision: 0, confirmar: true })
      ).status,
    ).toBe(400)
  })
})
