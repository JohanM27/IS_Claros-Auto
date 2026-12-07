import request from 'supertest'
import { describe, expect, it, vi } from 'vitest'
import { createApp } from '../../app.js'
import { createAuthenticateEmployee } from '../auth/auth.middleware.js'

const userId = 'a1c2c356-8d86-4dad-a9b1-31a0b6834c12'
const state = { caja: { id: 'cashbox', codigo: 'CAJA-PRINCIPAL', nombre: 'Caja principal', activa: true }, estado: 'CERRADA', sesionActiva: null }

function makeApp(role: 'ADMINISTRADOR' | 'RECEPCIONISTA' | 'MECANICO') {
  const sessions = vi.fn().mockResolvedValue({ data: [], pagination: { page: 1, pageSize: 25, total: 0, totalPages: 1 } })
  const opening = vi.fn().mockResolvedValue({ duplicate: false, sesion: { numeroSesion: 'CAJ-000001' } })
  const expense = vi.fn().mockResolvedValue({ duplicate: false, movimiento: { monto: '12.00', tipoMovimiento: 'EGRESO' } })
  const count = vi.fn().mockResolvedValue({ duplicate: false, arqueo: { resultado: 'CUADRADO' } })
  const close = vi.fn().mockResolvedValue({ duplicate: false, cierre: { numeroSesion: 'CAJ-000001', estado: 'CERRADA' } })
  const preview = vi.fn().mockResolvedValue({ sesionCajaId: 'a1c2c356-8d86-4dad-a9b1-31a0b6834c12', saldoEsperado: '10.00', versionMovimientos: 'a'.repeat(64) })
  const counts = vi.fn().mockResolvedValue({ data: [], pagination: { page: 1, pageSize: 25, total: 0, totalPages: 1 } })
  const movements = vi.fn().mockResolvedValue({ data: [], pagination: { page: 1, pageSize: 25, total: 0, totalPages: 1 } })
  const differences = vi.fn().mockResolvedValue({ data: [], pagination: { page: 1, pageSize: 25, total: 0, totalPages: 1 }, truncado: false })
  const integrity = vi.fn().mockResolvedValue({ fechaInicioControlEfectivo: '2026-12-14T00:00:00.000Z', limiteSesionesRevisadas: 0, inconsistencias: [] })
  const denominations = vi.fn().mockReturnValue([{ tipo: 'BILLETE', denominacion: '1.00', etiqueta: 'L 1' }])
  const app = createApp({
    authenticateEmployee: createAuthenticateEmployee({
      verifyAccessToken: vi.fn().mockResolvedValue({ id: userId, email: 'cash@example.test' }),
      findProfile: vi.fn().mockResolvedValue({ role, displayName: 'Empleado de prueba' }),
    }),
    caja: {
      consultarEstadoCaja: vi.fn().mockResolvedValue(state),
      consultarResumenCaja: vi.fn().mockResolvedValue({ ...state, resumen: null }),
      consultarSesionActiva: vi.fn().mockResolvedValue(null),
      listarSesionesCaja: sessions,
      consultarSesionCaja: vi.fn().mockResolvedValue(null),
      abrirSesionCaja: opening,
      listarDenominaciones: denominations,
      registrarEgresoCaja: expense,
      registrarArqueoCaja: count,
      consultarPreviaArqueo: preview,
      listarArqueosCaja: counts,
      listarMovimientosCaja: movements,
      listarDiferenciasCaja: differences,
      consultarIntegridadCaja: integrity,
      consultarArqueoCaja: vi.fn().mockResolvedValue(null),
      listarArqueosSesion: vi.fn().mockResolvedValue([]),
      cerrarSesionCaja: close,
      consultarCierreSesion: vi.fn().mockResolvedValue({
        id: userId, numeroSesion: 'CAJ-000001', estado: 'CERRADA',
        usuarioApertura: { userId, displayName: 'Empleado prueba' }, usuarioCierre: { userId, displayName: 'Empleado prueba' },
        usuarioAutorizacionCierre: null, fechaApertura: '2026-12-06T10:00:00.000Z', fechaCierre: '2026-12-06T11:00:00.000Z',
        fondoInicial: '10.00', ingresos: '0.00', egresos: '0.00', saldoEsperado: '10.00', efectivoContado: '10.00', diferencia: '0.00', observaciones: null, conteo: [],
      }),
    },
  })
  return { app, sessions, opening, denominations, expense, count, preview, counts, movements, differences, integrity, close }
}

describe('API inicial de caja', () => {
  it('permite a administración y recepción consultar estado y sesiones', async () => {
    const receptionist = makeApp('RECEPCIONISTA')
    const response = await request(receptionist.app).get('/api/caja/estado').set('Authorization', 'Bearer token')
    expect(response.status).toBe(200)
    expect(response.body.data).toEqual(state)
    const history = await request(receptionist.app).get('/api/caja/sesiones?page=1&pageSize=25').set('Authorization', 'Bearer token')
    expect(history.status).toBe(200)
    expect(receptionist.sessions).toHaveBeenCalledWith(expect.objectContaining({ userId, role: 'RECEPCIONISTA' }), 1, 25, expect.objectContaining({ orden: 'reciente' }))

    const administrator = makeApp('ADMINISTRADOR')
    const summary = await request(administrator.app).get('/api/caja/resumen').set('Authorization', 'Bearer token')
    expect(summary.status).toBe(200)
    expect(summary.body.data.caja.codigo).toBe('CAJA-PRINCIPAL')
  })

  it('rechaza mecánicos, solicitudes anónimas y paginación inválida', async () => {
    const mechanic = makeApp('MECANICO')
    const denied = await request(mechanic.app).get('/api/caja').set('Authorization', 'Bearer token')
    expect(denied.status).toBe(403)

    const receptionist = makeApp('RECEPCIONISTA')
    const anonymous = await request(receptionist.app).get('/api/caja')
    expect(anonymous.status).toBe(401)
    const invalid = await request(receptionist.app).get('/api/caja/sesiones?page=0').set('Authorization', 'Bearer token')
    expect(invalid.status).toBe(400)
  })

  it('protege la apertura, devuelve denominaciones oficiales y usa la identidad autenticada', async () => {
    const receptionist = makeApp('RECEPCIONISTA')
    const list = await request(receptionist.app).get('/api/caja/denominaciones').set('Authorization', 'Bearer token')
    expect(list.status).toBe(200)
    expect(receptionist.denominations).toHaveBeenCalledOnce()

    const opened = await request(receptionist.app).post('/api/caja/apertura').set('Authorization', 'Bearer token').send({ modo: 'DIRECTO', fondoInicial: '0.00', claveIdempotencia: 'e12ac9fd-cf7d-4a46-950f-77f340520cef' })
    expect(opened.status).toBe(201)
    expect(receptionist.opening).toHaveBeenCalledWith(expect.objectContaining({ userId, role: 'RECEPCIONISTA' }), expect.objectContaining({ modo: 'DIRECTO', fondoInicial: '0.00' }))

    const mechanic = makeApp('MECANICO')
    const denied = await request(mechanic.app).post('/api/caja/apertura').set('Authorization', 'Bearer token').send({ modo: 'DIRECTO', fondoInicial: '10.00', claveIdempotencia: 'e12ac9fd-cf7d-4a46-950f-77f340520cef' })
    expect(denied.status).toBe(403)
  })

  it('rechaza solicitudes de apertura incompletas antes de llegar al servicio', async () => {
    const receptionist = makeApp('RECEPCIONISTA')
    const invalid = await request(receptionist.app).post('/api/caja/apertura').set('Authorization', 'Bearer token').send({ modo: 'DIRECTO', fondoInicial: '-1', claveIdempotencia: 'e12ac9fd-cf7d-4a46-950f-77f340520cef' })
    expect(invalid.status).toBe(400)
    expect(receptionist.opening).not.toHaveBeenCalled()
  })

  it('reserva los egresos a administración y valida el importe y motivo', async () => {
    const administrator = makeApp('ADMINISTRADOR')
    const response = await request(administrator.app).post('/api/caja/egresos').set('Authorization', 'Bearer token').send({ claveIdempotencia: 'e12ac9fd-cf7d-4a46-950f-77f340520cef', concepto: 'RETIRO_EFECTIVO', monto: '12.00', motivo: 'Retiro de prueba' })
    expect(response.status).toBe(201)
    expect(administrator.expense).toHaveBeenCalledWith(expect.objectContaining({ userId, role: 'ADMINISTRADOR' }), expect.objectContaining({ concepto: 'RETIRO_EFECTIVO', monto: '12.00' }))

    const receptionist = makeApp('RECEPCIONISTA')
    const denied = await request(receptionist.app).post('/api/caja/egresos').set('Authorization', 'Bearer token').send({ claveIdempotencia: 'e12ac9fd-cf7d-4a46-950f-77f340520cef', concepto: 'RETIRO_EFECTIVO', monto: '12.00', motivo: 'Retiro de prueba' })
    expect(denied.status).toBe(403)
    const invalid = await request(administrator.app).post('/api/caja/egresos').set('Authorization', 'Bearer token').send({ claveIdempotencia: 'e12ac9fd-cf7d-4a46-950f-77f340520cef', concepto: 'RETIRO_EFECTIVO', monto: '0', motivo: 'No' })
    expect(invalid.status).toBe(400)
  })

  it('permite realizar y consultar arqueos solo desde sesiones autorizadas', async () => {
    const receptionist = makeApp('RECEPCIONISTA')
    const preview = await request(receptionist.app).get('/api/caja/arqueos/previa').query({ sesionCajaId: userId }).set('Authorization', 'Bearer token')
    expect(preview.status).toBe(200)
    expect(receptionist.preview).toHaveBeenCalledWith(userId, expect.objectContaining({ userId, role: 'RECEPCIONISTA' }))
    const submitted = await request(receptionist.app).post('/api/caja/arqueos').set('Authorization', 'Bearer token').send({ modo: 'DIRECTO', sesionCajaId: userId, efectivoContado: '10.00', versionMovimientos: 'a'.repeat(64), claveIdempotencia: 'e12ac9fd-cf7d-4a46-950f-77f340520cef' })
    expect(submitted.status).toBe(201)
    const history = await request(receptionist.app).get('/api/caja/arqueos').set('Authorization', 'Bearer token')
    expect(history.status).toBe(200)

    const mechanic = makeApp('MECANICO')
    const denied = await request(mechanic.app).get('/api/caja/arqueos').set('Authorization', 'Bearer token')
    expect(denied.status).toBe(403)
  })

  it('protege el cierre y expone el comprobante solo a roles autorizados', async () => {
    const receptionist = makeApp('RECEPCIONISTA')
    const body = { modo: 'DIRECTO', sesionCajaId: userId, claveIdempotencia: 'e12ac9fd-cf7d-4a46-950f-77f340520cef', versionMovimientos: 'a'.repeat(64), efectivoContado: '10.00', confirmarDiferencia: false }
    const response = await request(receptionist.app).post('/api/caja/cierre').set('Authorization', 'Bearer token').send(body)
    expect(response.status).toBe(201)
    expect(receptionist.close).toHaveBeenCalledWith(expect.objectContaining({ role: 'RECEPCIONISTA' }), expect.objectContaining({ modo: 'DIRECTO', confirmarDiferencia: false }))
    const receipt = await request(receptionist.app).get(`/api/caja/sesiones/${userId}/comprobante`).set('Authorization', 'Bearer token')
    expect(receipt.status).toBe(200)
    const pdf = await request(receptionist.app).get(`/api/caja/sesiones/${userId}/comprobante/pdf?formato=80mm`).set('Authorization', 'Bearer token')
    expect(pdf.status).toBe(200)
    expect(pdf.headers['content-type']).toContain('application/pdf')
    expect(pdf.body.subarray(0, 8).toString()).toContain('%PDF-1.4')
    const mechanic = makeApp('MECANICO')
    const denied = await request(mechanic.app).post('/api/caja/cierre').set('Authorization', 'Bearer token').send(body)
    expect(denied.status).toBe(403)
    const invalid = await request(receptionist.app).post('/api/caja/cierre').set('Authorization', 'Bearer token').send({ ...body, versionMovimientos: 'old' })
    expect(invalid.status).toBe(400)
  })

  it('aplica filtros, orden y paginación a los historiales de caja', async () => {
    const administrator = makeApp('ADMINISTRADOR')
    const date = '2026-12-05T00:00:00.000Z'
    const movement = await request(administrator.app).get('/api/caja/movimientos?page=2&pageSize=50&desde=2026-12-01T00%3A00%3A00.000Z&hasta=2026-12-05T23%3A59%3A59.000Z&tipoMovimiento=EGRESO&concepto=RETIRO_EFECTIVO&orden=antiguo').set('Authorization', 'Bearer token')
    expect(movement.status).toBe(200)
    expect(administrator.movements).toHaveBeenCalledWith(expect.objectContaining({ role: 'ADMINISTRADOR' }), 2, 50, expect.objectContaining({ desde: new Date('2026-12-01T00:00:00.000Z'), tipoMovimiento: 'EGRESO', concepto: 'RETIRO_EFECTIVO', orden: 'antiguo' }))
    const invalidRange = await request(administrator.app).get('/api/caja/sesiones').query({ desde: '2026-12-06T00:00:00.000Z', hasta: date }).set('Authorization', 'Bearer token')
    expect(invalidRange.status).toBe(400)
    expect(administrator.sessions).not.toHaveBeenCalled()
    const receptionist = makeApp('RECEPCIONISTA')
    const list = await request(receptionist.app).get('/api/caja/diferencias?pageSize=10&resultado=FALTANTE').set('Authorization', 'Bearer token')
    expect(list.status).toBe(200)
    expect(receptionist.differences).toHaveBeenCalledWith(expect.objectContaining({ role: 'RECEPCIONISTA' }), 1, 10, expect.objectContaining({ resultado: 'FALTANTE' }))
  })

  it('reserva la auditoría de integridad y las exportaciones financieras a administración', async () => {
    const administrator = makeApp('ADMINISTRADOR')
    const integrity = await request(administrator.app).get('/api/caja/integridad').set('Authorization', 'Bearer token')
    expect(integrity.status).toBe(200)
    expect(administrator.integrity).toHaveBeenCalledWith(expect.objectContaining({ role: 'ADMINISTRADOR' }))
    const xlsx = await request(administrator.app).get('/api/caja/exportar?tipo=sesiones&formato=xlsx').set('Authorization', 'Bearer token').buffer(true).parse((response, callback) => {
      const chunks: Buffer[] = []
      response.on('data', (chunk: Buffer) => chunks.push(chunk))
      response.on('end', () => callback(null, Buffer.concat(chunks)))
    })
    expect(xlsx.status).toBe(200)
    expect(xlsx.headers['content-type']).toContain('spreadsheetml')
    expect(xlsx.body.subarray(0, 2).toString()).toBe('PK')
    const pdf = await request(administrator.app).get('/api/caja/exportar?tipo=sesiones&formato=pdf').set('Authorization', 'Bearer token').buffer(true).parse((response, callback) => {
      const chunks: Buffer[] = []
      response.on('data', (chunk: Buffer) => chunks.push(chunk))
      response.on('end', () => callback(null, Buffer.concat(chunks)))
    })
    expect(pdf.status).toBe(200)
    expect(pdf.headers['content-type']).toContain('application/pdf')
    expect(pdf.body.subarray(0, 8).toString()).toContain('%PDF-1.4')
    const receptionist = makeApp('RECEPCIONISTA')
    const denied = await request(receptionist.app).get('/api/caja/integridad').set('Authorization', 'Bearer token')
    expect(denied.status).toBe(403)
    const deniedExport = await request(receptionist.app).get('/api/caja/exportar?tipo=sesiones&formato=pdf').set('Authorization', 'Bearer token')
    expect(deniedExport.status).toBe(403)
    const mechanic = makeApp('MECANICO')
    expect((await request(mechanic.app).get('/api/caja/movimientos').set('Authorization', 'Bearer token')).status).toBe(403)
  })

  it('valida el período de reportes y protege el análisis por responsables', async () => {
    const administrator = makeApp('ADMINISTRADOR')
    const invalid = await request(administrator.app).get('/api/reportes/caja/resumen?desde=2026-12-08&hasta=2026-12-02').set('Authorization', 'Bearer token')
    expect(invalid.status).toBe(400)

    const receptionist = makeApp('RECEPCIONISTA')
    const denied = await request(receptionist.app).get('/api/reportes/caja/responsables?desde=2026-12-02&hasta=2026-12-08').set('Authorization', 'Bearer token')
    expect(denied.status).toBe(403)

    const mechanic = makeApp('MECANICO')
    const deniedSummary = await request(mechanic.app).get('/api/reportes/caja/resumen?desde=2026-12-02&hasta=2026-12-08').set('Authorization', 'Bearer token')
    expect(deniedSummary.status).toBe(403)
  })

})
