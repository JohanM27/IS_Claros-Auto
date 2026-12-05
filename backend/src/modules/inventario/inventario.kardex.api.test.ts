import request from 'supertest'
import { describe, expect, it, vi } from 'vitest'
import { createApp } from '../../app.js'

const partId = 'a4f76ce5-b2ee-4d3e-b8b1-d85768831e6d'
const userId = '5a0ac46b-a8ea-4f19-9cf3-1596c3a202de'
const movement = {
  id: '0022f9f4-fc36-4aa8-bab7-d22c4b85e1fc',
  fechaCreacion: '2026-12-01T10:00:00.000Z',
  tipoMovimiento: 'ENTRADA',
  motivo: 'COMPRA',
  cantidad: '4.000',
  stockAnterior: '2.000',
  stockPosterior: '6.000',
  costoUnitario: '125.00',
  costoTotal: '500.00',
  costoEstimado: false,
  referencia: 'Compra proveedor',
  observaciones: null,
  usuario: { userId, displayName: 'Johan' },
  repuesto: { sku: 'REP-00001', nombre: 'Filtro', unidadMedida: 'UNIDAD' },
  movimientoOrigen: null,
  repuestoOrden: null,
}
const kardex = {
  producto: {
    id: partId,
    sku: 'REP-00001',
    nombre: 'Filtro',
    categoria: { id: '73d1c6fd-4f57-46bb-a807-eac572482125', nombre: 'Filtros' },
    marca: null,
    numeroParte: null,
    unidadMedida: 'UNIDAD',
    stockActual: '6.000',
    stockMinimo: '1.000',
    activo: true,
  },
  resumen: {
    saldoInicial: '2.000',
    entradas: '4.000',
    salidas: '0.000',
    saldoFinal: '6.000',
    stockActual: '6.000',
    cantidadMovimientos: 1,
    ultimaEntrada: movement.fechaCreacion,
    ultimaSalida: null,
    historialVerificable: true,
    sinMovimientosEnPeriodo: false,
    stockUltimoMovimiento: '6.000',
  },
  movimientos: [movement],
  paginacion: { page: 1, pageSize: 25, total: 1, totalPages: 1 },
}

function makeApp(role: 'ADMINISTRADOR' | 'RECEPCIONISTA' | 'MECANICO' | null) {
  const checkIntegrity = vi.fn(async () => ({
    producto: { id: partId, sku: 'REP-00001', nombre: 'Filtro', stockActual: '6.000', unidadMedida: 'UNIDAD' },
    estado: 'SIN_INCONSISTENCIAS' as const,
    totalMovimientos: 1,
    verificacionCompleta: true,
    issues: [],
  }))
  const app = createApp({
    authenticateEmployee: (req, _res, next) => {
      if (role) req.employeeIdentity = { userId, email: 'admin@claros-auto.test', displayName: 'Johan', role }
      next()
    },
    inventario: {
      getPart: vi.fn(async () => kardex.producto),
      getKardex: vi.fn(async () => kardex),
      getMovement: vi.fn(async () => movement),
      listMovements: vi.fn(async () => ({
        data: [movement],
        pagination: { page: 1, pageSize: 10, total: 1, totalPages: 1 },
      })),
      checkIntegrity,
      exportMovements: vi.fn(async () => ({ data: [movement], total: 1, excedido: false })),
      searchKardexParts: vi.fn(async () => [kardex.producto]),
    },
  })
  return { app, checkIntegrity }
}

describe('API del Kardex y trazabilidad', () => {
  it('permite consultar el Kardex a recepción sin revelar costos históricos', async () => {
    const { app } = makeApp('RECEPCIONISTA')
    const response = await request(app).get(`/api/admin/inventario/kardex/${partId}`)
    expect(response.status).toBe(200)
    expect(response.body.data.movimientos[0].costoUnitario).toBeUndefined()
    expect(response.body.data.movimientos[0].costoTotal).toBeUndefined()
    expect(response.body.data.resumen.stockActual).toBe('6.000')
  })

  it('incluye costos y exporta un XLSX real únicamente para administración', async () => {
    const admin = makeApp('ADMINISTRADOR')
    const detail = await request(admin.app).get(`/api/admin/inventario/kardex/${partId}`)
    const file = await request(admin.app).get('/api/admin/inventario/movimientos/exportar')
    expect(detail.body.data.movimientos[0].costoTotal).toBe('500.00')
    expect(file.status).toBe(200)
    expect(file.headers['content-type']).toContain('spreadsheetml.sheet')
    expect(file.headers['content-disposition']).toContain('attachment; filename=')
    const receptionist = makeApp('RECEPCIONISTA')
    expect((await request(receptionist.app).get('/api/admin/inventario/movimientos/exportar')).status).toBe(403)
  })

  it('reserva la verificación de integridad para administración', async () => {
    const receptionist = makeApp('RECEPCIONISTA')
    expect((await request(receptionist.app).get(`/api/admin/inventario/integridad/${partId}`)).status).toBe(403)
    const admin = makeApp('ADMINISTRADOR')
    const response = await request(admin.app).get(`/api/admin/inventario/integridad/${partId}`)
    expect(response.status).toBe(200)
    expect(response.body.data.estado).toBe('SIN_INCONSISTENCIAS')
    expect(admin.checkIntegrity).toHaveBeenCalledWith(partId)
  })

  it('permite filtrar historial desde recepción y evita devolver costos restringidos', async () => {
    const { app } = makeApp('RECEPCIONISTA')
    const response = await request(app).get('/api/admin/inventario/movimientos?fechaDesde=2026-12-01&pageSize=25')
    expect(response.status).toBe(200)
    expect(response.body.data[0].costoUnitario).toBeUndefined()
    expect(response.body.pagination.pageSize).toBe(10)
  })
})
