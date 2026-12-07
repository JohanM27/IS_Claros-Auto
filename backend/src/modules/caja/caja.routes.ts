import { Router, type RequestHandler } from 'express'
import { z } from 'zod'
import { requireRoles } from '../auth/auth.middleware.js'
import type { EmployeeIdentity } from '../auth/auth.types.js'
import { HttpError } from '../../utils/httpError.js'
import { cajaRepository } from './caja.repository.js'
import { abrirCajaSchema, cerrarCajaSchema, registrarArqueoCajaSchema, registrarEgresoCajaSchema } from './caja.validation.js'
import { createTablePdf, createXlsx } from './caja.export.js'

type CajaService = Partial<typeof cajaRepository>

const pageSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().refine((value) => [10, 25, 50, 100].includes(value)).default(25),
})

const historyQuerySchema = pageSchema.extend({
  desde: z.iso.datetime({ offset: true }).optional(), hasta: z.iso.datetime({ offset: true }).optional(),
  numeroSesion: z.string().trim().max(20).optional(), usuarioId: z.uuid().optional(), estado: z.enum(['ABIERTA', 'CERRADA']).optional(),
  tipoMovimiento: z.enum(['INGRESO', 'EGRESO']).optional(),
  concepto: z.enum(['COBRO_VENTA', 'COBRO_ABONO', 'RETIRO_EFECTIVO', 'DEPOSITO_BANCARIO', 'EGRESO_OPERATIVO']).optional(),
  ventaId: z.uuid().optional(), operacionCobroId: z.uuid().optional(), referencia: z.string().trim().max(150).optional(),
  resultado: z.enum(['FALTANTE', 'SOBRANTE']).optional(), orden: z.enum(['reciente', 'antiguo']).default('reciente'),
}).strict().refine((query) => !query.desde || !query.hasta || new Date(query.desde) <= new Date(query.hasta), { message: 'El inicio no puede ser posterior al fin.' })

function historyFilters(query: z.infer<typeof historyQuerySchema>) {
  return {
    ...(query.desde ? { desde: new Date(query.desde) } : {}), ...(query.hasta ? { hasta: new Date(query.hasta) } : {}),
    numeroSesion: query.numeroSesion, usuarioId: query.usuarioId, estado: query.estado, tipoMovimiento: query.tipoMovimiento,
    concepto: query.concepto, ventaId: query.ventaId, operacionCobroId: query.operacionCobroId,
    referencia: query.referencia, resultado: query.resultado, orden: query.orden,
  }
}

function escapePdfText(value: string) {
  return Array.from(value.normalize('NFC')).map((character) => {
    const code = character.codePointAt(0) ?? 32
    if (character === '\\' || character === '(' || character === ')') return `\\${character}`
    if (code >= 32 && code <= 126) return character
    if (code <= 255) return `\\${code.toString(8).padStart(3, '0')}`
    return '?'
  }).join('')
}

function createClosurePdf(close: Awaited<ReturnType<typeof cajaRepository.consultarCierreSesion>> & {}, format: 'carta' | '80mm') {
  const thermal = format === '80mm'
  const width = thermal ? 227 : 612
  const left = thermal ? 18 : 48
  const fontSize = thermal ? 9 : 11
  const lineStep = thermal ? 14 : 19
  const maxChars = thermal ? 34 : 82
  const localTime = (value: string | null) => value ? new Intl.DateTimeFormat('es-HN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Tegucigalpa' }).format(new Date(value)) : 'No disponible'
  const lines = [
    'CLAROS AUTO', 'COMPROBANTE INTERNO DE CIERRE', '',
    `Sesion: ${close.numeroSesion}`, `Estado: ${close.estado}`,
    `Responsable: ${close.usuarioApertura.displayName ?? close.usuarioApertura.userId}`,
    `Apertura: ${localTime(close.fechaApertura)}`, `Cierre: ${localTime(close.fechaCierre)}`,
    `Cerro: ${close.usuarioCierre?.displayName ?? 'No disponible'}`,
    ...(close.usuarioAutorizacionCierre ? [`Autorizo diferencia: ${close.usuarioAutorizacionCierre.displayName ?? close.usuarioAutorizacionCierre.userId}`] : []),
    '', `Fondo inicial: HNL ${close.fondoInicial}`, `Ingresos: HNL ${close.ingresos}`,
    `Egresos: HNL ${close.egresos}`, `Saldo esperado: HNL ${close.saldoEsperado}`,
    `Efectivo contado: HNL ${close.efectivoContado}`, `Diferencia: HNL ${close.diferencia}`,
    ...(close.observaciones ? ['', `Observaciones: ${close.observaciones}`] : []),
    ...(close.conteo.length ? ['', 'Detalle de conteo:', ...close.conteo.map((item) => `${item.denominacion} x ${item.cantidad} = HNL ${item.subtotal}`)] : []),
    '', 'Documento interno. No es factura fiscal.', 'Generado al solicitar la impresion.',
  ].flatMap((line) => line.length <= maxChars ? [line] : line.match(new RegExp(`.{1,${maxChars}}`, 'g')) ?? [''])
  const height = thermal ? Math.max(420, 70 + lines.length * lineStep) : 792
  const pageLines = thermal ? [lines] : Array.from({ length: Math.ceil(lines.length / 38) }, (_, index) => lines.slice(index * 38, (index + 1) * 38))
  const fontObject = 3 + pageLines.length * 2
  const kids = pageLines.map((_, index) => `${3 + index * 2} 0 R`).join(' ')
  const objects = [Buffer.from('<< /Type /Catalog /Pages 2 0 R >>', 'ascii'), Buffer.from(`<< /Type /Pages /Kids [${kids}] /Count ${pageLines.length} >>`, 'ascii')]
  pageLines.forEach((page, index) => {
    const pageObject = 3 + index * 2
    const streamObject = pageObject + 1
    const commands = page.map((line, lineIndex) => `BT /F1 ${fontSize} Tf ${left} ${height - 35 - lineIndex * lineStep} Td (${escapePdfText(line)}) Tj ET`).join('\n')
    const stream = Buffer.from(commands, 'latin1')
    objects.push(Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 ${fontObject} 0 R >> >> /Contents ${streamObject} 0 R >>`, 'ascii'))
    objects.push(Buffer.concat([Buffer.from(`<< /Length ${stream.length} >>\nstream\n`, 'ascii'), stream, Buffer.from('\nendstream', 'ascii')]))
  })
  objects.push(Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', 'ascii'))
  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'latin1')]
  const offsets = [0]
  let cursor = chunks[0]!.length
  objects.forEach((object, index) => {
    offsets.push(cursor)
    const chunk = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`, 'ascii'), object, Buffer.from('\nendobj\n', 'ascii')])
    chunks.push(chunk); cursor += chunk.length
  })
  const xrefOffset = cursor
  const xref = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`, ...offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`)].join('')
  chunks.push(Buffer.from(`${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`, 'ascii'))
  return Buffer.concat(chunks)
}

export function crearRutasCaja(authenticate: RequestHandler, dependencies: CajaService = {}) {
  const router = Router()
  const authorize = [authenticate, requireRoles('ADMINISTRADOR', 'RECEPCIONISTA')]
  const state = dependencies.consultarEstadoCaja ?? cajaRepository.consultarEstadoCaja
  const summary = dependencies.consultarResumenCaja ?? cajaRepository.consultarResumenCaja
  const active = dependencies.consultarSesionActiva ?? cajaRepository.consultarSesionActiva
  const sessions = dependencies.listarSesionesCaja ?? cajaRepository.listarSesionesCaja
  const getSession = dependencies.consultarSesionCaja ?? cajaRepository.consultarSesionCaja
  const openSession = dependencies.abrirSesionCaja ?? cajaRepository.abrirSesionCaja
  const denominations = dependencies.listarDenominaciones ?? cajaRepository.listarDenominaciones
  const registerExpense = dependencies.registrarEgresoCaja ?? cajaRepository.registrarEgresoCaja
  const previewCount = dependencies.consultarPreviaArqueo ?? cajaRepository.consultarPreviaArqueo
  const registerCount = dependencies.registrarArqueoCaja ?? cajaRepository.registrarArqueoCaja
  const listCounts = dependencies.listarArqueosCaja ?? cajaRepository.listarArqueosCaja
  const getCount = dependencies.consultarArqueoCaja ?? cajaRepository.consultarArqueoCaja
  const listSessionCounts = dependencies.listarArqueosSesion ?? cajaRepository.listarArqueosSesion
  const closeSession = dependencies.cerrarSesionCaja ?? cajaRepository.cerrarSesionCaja
  const getClose = dependencies.consultarCierreSesion ?? cajaRepository.consultarCierreSesion
  const movements = dependencies.listarMovimientosCaja ?? cajaRepository.listarMovimientosCaja
  const differences = dependencies.listarDiferenciasCaja ?? cajaRepository.listarDiferenciasCaja
  const integrity = dependencies.consultarIntegridadCaja ?? cajaRepository.consultarIntegridadCaja

  router.get('/exportar', authenticate, requireRoles('ADMINISTRADOR'), async (request, response, next) => {
    try {
      const parsed = historyQuerySchema.extend({ tipo: z.enum(['sesiones', 'movimientos', 'arqueos', 'diferencias']), formato: z.enum(['xlsx', 'pdf']) }).safeParse(request.query)
      if (!parsed.success) throw new HttpError(400, 'VALIDATION_ERROR', 'Los parámetros de exportación no son válidos.')
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const pageSize = 100
      const first = parsed.data.tipo === 'sesiones' ? await sessions(employee, 1, pageSize, historyFilters(parsed.data))
        : parsed.data.tipo === 'movimientos' ? await movements(employee, 1, pageSize, historyFilters(parsed.data))
          : parsed.data.tipo === 'arqueos' ? await listCounts(employee, 1, pageSize, historyFilters(parsed.data))
            : await differences(employee, 1, pageSize, historyFilters(parsed.data))
      const dataset = [...first.data]
      const pageCount = Math.min(first.pagination.totalPages, Math.ceil(5000 / pageSize))
      for (let page = 2; page <= pageCount; page += 1) {
        const next = parsed.data.tipo === 'sesiones' ? await sessions(employee, page, pageSize, historyFilters(parsed.data))
          : parsed.data.tipo === 'movimientos' ? await movements(employee, page, pageSize, historyFilters(parsed.data))
            : parsed.data.tipo === 'arqueos' ? await listCounts(employee, page, pageSize, historyFilters(parsed.data))
              : await differences(employee, page, pageSize, historyFilters(parsed.data))
        dataset.push(...next.data)
      }
      const columns: Record<typeof parsed.data.tipo, { headers: string[]; row: (item: Record<string, unknown>) => unknown[] }> = {
        sesiones: { headers: ['Sesión', 'Estado', 'Apertura', 'Cierre', 'Abrió', 'Cerró', 'Fondo inicial', 'Ingresos', 'Egresos', 'Saldo esperado', 'Contado', 'Diferencia'], row: (item) => [item.numeroSesion, item.estado, item.fechaApertura, item.fechaCierre, (item.usuarioApertura as { displayName?: string | null })?.displayName, (item.usuarioCierre as { displayName?: string | null } | null)?.displayName, item.fondoInicial, item.ingresos, item.egresos, item.saldoEsperado, item.efectivoContadoCierre, item.diferenciaCierre] },
        movimientos: { headers: ['Fecha', 'Sesión', 'Tipo', 'Concepto', 'Importe', 'Venta', 'Cobro', 'Usuario', 'Referencia', 'Observaciones'], row: (item) => [item.fechaRegistro, (item.sesion as { numeroSesion?: string })?.numeroSesion, item.tipoMovimiento, item.concepto, item.monto, (item.venta as { numeroVenta?: string } | null)?.numeroVenta, (item.operacionCobro as { numeroCobro?: string } | null)?.numeroCobro, (item.usuarioRegistro as { displayName?: string | null })?.displayName, item.referencia, item.observaciones] },
        arqueos: { headers: ['Arqueo', 'Fecha', 'Sesión', 'Responsable', 'Esperado', 'Contado', 'Diferencia', 'Resultado', 'Observaciones'], row: (item) => [item.numeroArqueo, item.fechaRegistro, (item.sesion as { numeroSesion?: string })?.numeroSesion, (item.usuarioRegistro as { displayName?: string | null })?.displayName, item.saldoEsperado, item.efectivoContado, item.diferencia, item.resultado, item.observaciones] },
        diferencias: { headers: ['Tipo', 'Fecha', 'Sesión', 'Responsable', 'Esperado', 'Contado', 'Diferencia', 'Resultado', 'Autorizó', 'Observaciones'], row: (item) => [item.tipo, item.fecha, item.sesion, item.responsable, item.saldoEsperado, item.efectivoContado, item.diferencia, item.resultado, item.autorizadoPor, item.observaciones] },
      }
      const selected = columns[parsed.data.tipo]
      const generatedAt = new Date().toISOString()
      const truncated = first.pagination.total > 5000 || ('truncado' in first && Boolean(first.truncado))
      const headers = ['Fecha de generación', generatedAt, 'Usuario responsable', employee.displayName ?? employee.email, 'Filtros', JSON.stringify({ ...historyFilters(parsed.data), tipo: parsed.data.tipo }), 'Registros exportados', String(dataset.length), 'Límite alcanzado', String(truncated)]
      const rows = dataset.map((item) => selected.row(item as Record<string, unknown>))
      if (parsed.data.formato === 'xlsx') {
        const buffer = createXlsx(`Caja ${parsed.data.tipo}`, selected.headers, [[headers.join(' · ')], ...rows])
        response.set({ 'Cache-Control': 'no-store', 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="caja-${parsed.data.tipo}.xlsx"` }).send(buffer)
      } else {
        const lines = [`Generado: ${generatedAt}`, `Responsable: ${employee.displayName ?? employee.email}`, `Filtros: ${JSON.stringify(historyFilters(parsed.data))}`, `Registros: ${dataset.length}${truncated ? ' (límite de exportación alcanzado)' : ''}`, selected.headers.join(' | '), ...rows.map((row) => row.map((cell) => cell == null ? '—' : String(cell)).join(' | ')), 'Documento interno. No es un estado financiero certificado.']
        response.set({ 'Cache-Control': 'no-store', 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="caja-${parsed.data.tipo}.pdf"` }).send(createTablePdf(`Historial de caja: ${parsed.data.tipo}`, lines))
      }
    } catch (error) { next(error) }
  })

  router.get('/cierre/resumen', ...authorize, async (request, response, next) => {
    try {
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const activeSession = await active()
      if (!activeSession || (employee.role !== 'ADMINISTRADOR' && activeSession.usuarioApertura.userId !== employee.userId))
        throw new HttpError(404, 'CASH_SESSION_NOT_FOUND', 'No hay una sesión abierta autorizada para cerrar.')
      response.set('Cache-Control', 'no-store').json({ data: await previewCount(activeSession.id, employee) })
    } catch (error) { next(error) }
  })

  router.post('/cierre', ...authorize, async (request, response, next) => {
    try {
      const parsed = cerrarCajaSchema.safeParse(request.body)
      if (!parsed.success) throw new HttpError(400, 'VALIDATION_ERROR', 'Los datos del cierre no son válidos.', { fieldErrors: parsed.error.flatten().fieldErrors })
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const result = await closeSession(employee, parsed.data)
      response.set('Cache-Control', 'no-store').status(result.duplicate ? 200 : 201).json({ data: result.cierre, duplicate: result.duplicate })
    } catch (error) { next(error) }
  })

  router.get('/sesiones/:id/comprobante', ...authorize, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.id)
      if (!id.success) throw new HttpError(400, 'VALIDATION_ERROR', 'El identificador de sesión no es válido.')
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const close = await getClose(id.data, employee)
      if (!close) throw new HttpError(404, 'CASH_CLOSE_NOT_FOUND', 'No se encontró el comprobante de cierre.')
      response.set('Cache-Control', 'no-store').json({ data: close })
    } catch (error) { next(error) }
  })

  router.get('/sesiones/:id/comprobante/pdf', ...authorize, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.id)
      if (!id.success) throw new HttpError(400, 'VALIDATION_ERROR', 'El identificador de sesión no es válido.')
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const close = await getClose(id.data, employee)
      if (!close) throw new HttpError(404, 'CASH_CLOSE_NOT_FOUND', 'No se encontró el comprobante de cierre.')
      const format = z.enum(['carta', '80mm']).default('carta').safeParse(request.query.formato)
      if (!format.success) throw new HttpError(400, 'VALIDATION_ERROR', 'El formato debe ser carta o 80mm.')
      response.set({ 'Cache-Control': 'no-store', 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="cierre-${close.numeroSesion}-${format.data}.pdf"` }).send(createClosurePdf(close, format.data))
    } catch (error) { next(error) }
  })

  router.get('/denominaciones', ...authorize, (_request, response) => {
    response.set('Cache-Control', 'no-store').json({ data: denominations() })
  })

  router.post('/apertura', ...authorize, async (request, response, next) => {
    try {
      const parsed = abrirCajaSchema.safeParse(request.body)
      if (!parsed.success) throw new HttpError(400, 'VALIDATION_ERROR', 'Los datos de apertura no son válidos.', { fieldErrors: parsed.error.flatten().fieldErrors })
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const result = await openSession(employee, parsed.data)
      response.set('Cache-Control', 'no-store').status(result.duplicate ? 200 : 201).json({ data: result.sesion, duplicate: result.duplicate })
    } catch (error) { next(error) }
  })

  router.post('/egresos', authenticate, requireRoles('ADMINISTRADOR'), async (request, response, next) => {
    try {
      const parsed = registrarEgresoCajaSchema.safeParse(request.body)
      if (!parsed.success) throw new HttpError(400, 'VALIDATION_ERROR', 'Los datos del egreso no son válidos.', { fieldErrors: parsed.error.flatten().fieldErrors })
      const employee = request.employeeIdentity as EmployeeIdentity | undefined
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const result = await registerExpense(employee, parsed.data)
      response.set('Cache-Control', 'no-store').status(result.duplicate ? 200 : 201).json({ data: result.movimiento, duplicate: result.duplicate })
    } catch (error) { next(error) }
  })

  router.get('/arqueos/previa', ...authorize, async (request, response, next) => {
    try {
      const parsed = z.object({ sesionCajaId: z.uuid() }).strict().safeParse(request.query)
      if (!parsed.success) throw new HttpError(400, 'VALIDATION_ERROR', 'Indica una sesión de caja válida.')
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      response.set('Cache-Control', 'no-store').json({ data: await previewCount(parsed.data.sesionCajaId, employee) })
    } catch (error) { next(error) }
  })

  router.post('/arqueos', ...authorize, async (request, response, next) => {
    try {
      const parsed = registrarArqueoCajaSchema.safeParse(request.body)
      if (!parsed.success) throw new HttpError(400, 'VALIDATION_ERROR', 'Los datos del arqueo no son válidos.', { fieldErrors: parsed.error.flatten().fieldErrors })
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const result = await registerCount(employee, parsed.data)
      response.set('Cache-Control', 'no-store').status(result.duplicate ? 200 : 201).json({ data: result.arqueo, duplicate: result.duplicate })
    } catch (error) { next(error) }
  })

  router.get('/arqueos', ...authorize, async (request, response, next) => {
    try {
      const parsed = historyQuerySchema.safeParse(request.query)
      if (!parsed.success) throw new HttpError(400, 'VALIDATION_ERROR', 'La paginación no es válida.', { fieldErrors: parsed.error.flatten().fieldErrors })
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      response.set('Cache-Control', 'no-store').json(await listCounts(employee, parsed.data.page, parsed.data.pageSize, historyFilters(parsed.data)))
    } catch (error) { next(error) }
  })

  router.get('/arqueos/:id', ...authorize, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.id)
      if (!id.success) throw new HttpError(400, 'VALIDATION_ERROR', 'El identificador de arqueo no es válido.')
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const item = await getCount(id.data, employee)
      if (!item) throw new HttpError(404, 'CASH_COUNT_NOT_FOUND', 'No se encontró el arqueo solicitado.')
      response.set('Cache-Control', 'no-store').json({ data: item })
    } catch (error) { next(error) }
  })

  router.get('/sesiones/:id/arqueos', ...authorize, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.id)
      if (!id.success) throw new HttpError(400, 'VALIDATION_ERROR', 'El identificador de sesión no es válido.')
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const items = await listSessionCounts(id.data, employee)
      if (!items) throw new HttpError(404, 'CASH_SESSION_NOT_FOUND', 'No se encontró la sesión solicitada.')
      response.set('Cache-Control', 'no-store').json({ data: items })
    } catch (error) { next(error) }
  })

  router.get('/', ...authorize, async (_request, response, next) => {
    try { response.set('Cache-Control', 'no-store').json({ data: await state() }) } catch (error) { next(error) }
  })

  router.get('/estado', ...authorize, async (_request, response, next) => {
    try { response.set('Cache-Control', 'no-store').json({ data: await state() }) } catch (error) { next(error) }
  })

  router.get('/resumen', ...authorize, async (_request, response, next) => {
    try { response.set('Cache-Control', 'no-store').json({ data: await summary() }) } catch (error) { next(error) }
  })

  router.get('/sesion-activa', ...authorize, async (_request, response, next) => {
    try { response.set('Cache-Control', 'no-store').json({ data: await active() }) } catch (error) { next(error) }
  })

  router.get('/sesiones', ...authorize, async (request, response, next) => {
    try {
      const parsed = historyQuerySchema.safeParse(request.query)
      if (!parsed.success) throw new HttpError(400, 'VALIDATION_ERROR', 'La paginación no es válida.', { fieldErrors: parsed.error.flatten().fieldErrors })
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const result = await sessions(employee, parsed.data.page, parsed.data.pageSize, historyFilters(parsed.data))
      response.set('Cache-Control', 'no-store').json(result)
    } catch (error) { next(error) }
  })

  router.get('/movimientos', ...authorize, async (request, response, next) => {
    try {
      const parsed = historyQuerySchema.safeParse(request.query)
      if (!parsed.success) throw new HttpError(400, 'VALIDATION_ERROR', 'Los filtros de movimientos no son válidos.', { fieldErrors: parsed.error.flatten().fieldErrors })
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      response.set('Cache-Control', 'no-store').json(await movements(employee, parsed.data.page, parsed.data.pageSize, historyFilters(parsed.data)))
    } catch (error) { next(error) }
  })

  router.get('/diferencias', ...authorize, async (request, response, next) => {
    try {
      const parsed = historyQuerySchema.safeParse(request.query)
      if (!parsed.success) throw new HttpError(400, 'VALIDATION_ERROR', 'Los filtros de diferencias no son válidos.', { fieldErrors: parsed.error.flatten().fieldErrors })
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      response.set('Cache-Control', 'no-store').json(await differences(employee, parsed.data.page, parsed.data.pageSize, historyFilters(parsed.data)))
    } catch (error) { next(error) }
  })

  router.get('/integridad', authenticate, requireRoles('ADMINISTRADOR'), async (request, response, next) => {
    try {
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      response.set('Cache-Control', 'no-store').json({ data: await integrity(employee) })
    } catch (error) { next(error) }
  })

  router.get('/sesiones/:id', ...authorize, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.id)
      if (!id.success) throw new HttpError(400, 'VALIDATION_ERROR', 'El identificador de sesión no es válido.')
      const employee = request.employeeIdentity as EmployeeIdentity | undefined
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const session = await getSession(id.data, employee)
      if (!session) throw new HttpError(404, 'CASH_SESSION_NOT_FOUND', 'No se encontró la sesión de caja solicitada.')
      response.set('Cache-Control', 'no-store').json({ data: session })
    } catch (error) { next(error) }
  })

  return router
}
