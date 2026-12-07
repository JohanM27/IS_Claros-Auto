import { Router, type RequestHandler } from 'express'
import { z } from 'zod'
import { requireRoles } from '../auth/auth.middleware.js'
import type { EmployeeIdentity } from '../auth/auth.types.js'
import { HttpError } from '../../utils/httpError.js'
import { cajaRepository } from './caja.repository.js'
import { abrirCajaSchema, cerrarCajaSchema, registrarArqueoCajaSchema, registrarEgresoCajaSchema } from './caja.validation.js'

type CajaService = Partial<typeof cajaRepository>

const pageSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().refine((value) => [10, 25, 50, 100].includes(value)).default(25),
})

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
      const parsed = pageSchema.safeParse(request.query)
      if (!parsed.success) throw new HttpError(400, 'VALIDATION_ERROR', 'La paginación no es válida.', { fieldErrors: parsed.error.flatten().fieldErrors })
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      response.set('Cache-Control', 'no-store').json(await listCounts(employee, parsed.data.page, parsed.data.pageSize))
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
      const parsed = pageSchema.safeParse(request.query)
      if (!parsed.success) throw new HttpError(400, 'VALIDATION_ERROR', 'La paginación no es válida.', { fieldErrors: parsed.error.flatten().fieldErrors })
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const result = await sessions(employee, parsed.data.page, parsed.data.pageSize)
      response.set('Cache-Control', 'no-store').json(result)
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
