import { Router, type RequestHandler } from 'express'
import { z } from 'zod'
import { Prisma } from '../../generated/prisma/client.js'
import { prisma } from '../../config/database.js'
import { requireRoles } from '../auth/auth.middleware.js'
import type { EmployeeIdentity } from '../auth/auth.types.js'
import { HttpError } from '../../utils/httpError.js'
import { createTablePdf, createXlsx } from './caja.export.js'

const querySchema = z.object({
  desde: z.iso.date().optional(), hasta: z.iso.date().optional(), sesionCajaId: z.uuid().optional(),
}).strict().refine((query) => !query.desde || !query.hasta || query.desde <= query.hasta, { message: 'El inicio no puede ser posterior al fin.' })
const money = (value: Prisma.Decimal | number | null | undefined) => new Prisma.Decimal(value ?? 0).toFixed(2)

function rangeFor(query: z.infer<typeof querySchema>) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Tegucigalpa' }).format(new Date())
  const startText = query.desde ?? today
  const endText = query.hasta ?? startText
  const to = new Date(`${endText}T00:00:00-06:00`)
  to.setUTCDate(to.getUTCDate() + 1)
  return { from: new Date(`${startText}T00:00:00-06:00`), to, startText, endText }
}

async function reportFor(employee: EmployeeIdentity, query: z.infer<typeof querySchema>) {
  const range = rangeFor(query)
  const admin = employee.role === 'ADMINISTRADOR'
  let sessionId = query.sesionCajaId
  if (!admin) {
    const active = await prisma.sesionCaja.findFirst({ where: { estado: 'ABIERTA', usuarioAperturaId: employee.userId }, orderBy: { fechaApertura: 'desc' }, select: { id: true } })
    sessionId = active?.id
  }
  const movementWhere: Prisma.MovimientoCajaWhereInput = { fechaRegistro: { gte: range.from, lt: range.to }, ...(sessionId ? { sesionCajaId: sessionId } : {}), ...(!admin && !sessionId ? { id: '00000000-0000-0000-0000-000000000000' } : {}) }
  const paymentWhere: Prisma.PagoWhereInput = { fechaRegistro: { gte: range.from, lt: range.to }, venta: { estado: 'CONFIRMADA' }, ...(sessionId ? { movimientoCaja: { is: { sesionCajaId: sessionId } } } : {}), ...(!admin ? { id: '00000000-0000-0000-0000-000000000000' } : {}) }
  const salesWhere: Prisma.VentaWhereInput = { estado: 'CONFIRMADA', fechaConfirmacion: { gte: range.from, lt: range.to }, ...(admin ? {} : { id: '00000000-0000-0000-0000-000000000000' }) }
  const creditWhere: Prisma.VentaWhereInput = { estado: 'CONFIRMADA', condicionPago: 'CREDITO', ...(admin ? {} : { id: '00000000-0000-0000-0000-000000000000' }) }
  const [movements, payments, sales, creditRows, activeStatus, sessionRows, closures, marginDetails, dailyRows, responsibleMovements, responsibleSessions, responsibleCounts] = await Promise.all([
    prisma.movimientoCaja.groupBy({ by: ['tipoMovimiento', 'concepto'], where: movementWhere, _sum: { monto: true }, _count: { _all: true } }),
    prisma.pago.groupBy({ by: ['metodoPago'], where: paymentWhere, _sum: { monto: true } }),
    prisma.venta.aggregate({ where: salesWhere, _sum: { total: true }, _count: { _all: true } }),
    prisma.venta.findMany({ where: creditWhere, take: 10000, select: { total: true, fechaVencimiento: true, pagos: { select: { monto: true } } } }),
    admin && !sessionId ? prisma.sesionCaja.findFirst({ where: { estado: 'ABIERTA' }, orderBy: { fechaApertura: 'desc' }, include: { usuarioApertura: { select: { displayName: true } } } })
      : sessionId ? prisma.sesionCaja.findFirst({ where: { id: sessionId, estado: 'ABIERTA', ...(admin ? {} : { usuarioAperturaId: employee.userId }) }, include: { usuarioApertura: { select: { displayName: true } } } }) : Promise.resolve(null),
    admin ? prisma.sesionCaja.findMany({ where: { fechaApertura: { gte: range.from, lt: range.to } }, take: 5000, select: { id: true, estado: true, diferenciaCierre: true } }) : Promise.resolve([]),
    admin ? prisma.sesionCaja.aggregate({ where: { estado: 'CERRADA', fechaCierre: { gte: range.from, lt: range.to } }, _sum: { diferenciaCierre: true } }) : Promise.resolve({ _sum: { diferenciaCierre: null } }),
    admin ? prisma.detalleVenta.findMany({ where: { venta: { estado: 'CONFIRMADA', fechaConfirmacion: { gte: range.from, lt: range.to } }, tipoDetalle: 'REPUESTO', costoUnitarioReferencia: { not: null } }, take: 10000, select: { subtotal: true, descuento: true, costoUnitarioReferencia: true, cantidad: true } }) : Promise.resolve([]),
    prisma.movimientoCaja.findMany({ where: movementWhere, take: 5000, orderBy: [{ fechaRegistro: 'asc' }, { id: 'asc' }], select: { tipoMovimiento: true, concepto: true, monto: true, fechaRegistro: true } }),
    admin ? prisma.movimientoCaja.groupBy({ by: ['usuarioRegistroId', 'tipoMovimiento'], where: movementWhere, _sum: { monto: true }, _count: { _all: true } }) : Promise.resolve([]),
    admin ? prisma.sesionCaja.groupBy({ by: ['usuarioAperturaId', 'estado'], where: { fechaApertura: { gte: range.from, lt: range.to } }, _count: { _all: true } }) : Promise.resolve([]),
    admin ? prisma.arqueoCaja.groupBy({ by: ['usuarioRegistroId'], where: { fechaRegistro: { gte: range.from, lt: range.to } }, _count: { _all: true } }) : Promise.resolve([]),
  ])
  const activeMovements = activeStatus ? await prisma.movimientoCaja.groupBy({ by: ['tipoMovimiento'], where: { sesionCajaId: activeStatus.id }, _sum: { monto: true } }) : []
  const cashIncome = movements.filter((x) => x.tipoMovimiento === 'INGRESO').reduce((sum, x) => sum.plus(x._sum.monto ?? 0), new Prisma.Decimal(0))
  const cashExpense = movements.filter((x) => x.tipoMovimiento === 'EGRESO').reduce((sum, x) => sum.plus(x._sum.monto ?? 0), new Prisma.Decimal(0))
  const cashFlow = cashIncome.minus(cashExpense)
  const byConcept = Object.fromEntries(movements.map((item) => [`${item.tipoMovimiento}:${item.concepto}`, { cantidad: item._count._all, monto: money(item._sum.monto) }]))
  const byMethod = Object.fromEntries(payments.map((item) => [item.metodoPago, money(item._sum.monto)]))
  const salesTotal = money(sales._sum.total)
  const paymentsTotal = payments.reduce((sum, item) => sum.plus(item._sum.monto ?? 0), new Prisma.Decimal(0))
  const margin = marginDetails.reduce((sum, item) => sum.plus(item.subtotal).minus(item.descuento).minus(item.costoUnitarioReferencia!.mul(item.cantidad)), new Prisma.Decimal(0))
  let receivable = new Prisma.Decimal(0)
  let overdue = new Prisma.Decimal(0)
  const now = new Date()
  for (const sale of creditRows) {
    const balance = sale.total.minus(sale.pagos.reduce((sum, payment) => sum.plus(payment.monto), new Prisma.Decimal(0)))
    if (balance.greaterThan(0)) { receivable = receivable.plus(balance); if (sale.fechaVencimiento && sale.fechaVencimiento < now) overdue = overdue.plus(balance) }
  }
  const sessionStats = { abiertas: sessionRows.filter((x) => x.estado === 'ABIERTA').length, cerradas: sessionRows.filter((x) => x.estado === 'CERRADA').length, cuadradas: sessionRows.filter((x) => x.estado === 'CERRADA' && x.diferenciaCierre?.equals(0)).length, faltantes: sessionRows.filter((x) => x.estado === 'CERRADA' && x.diferenciaCierre?.lessThan(0)).length, sobrantes: sessionRows.filter((x) => x.estado === 'CERRADA' && x.diferenciaCierre?.greaterThan(0)).length }
  const difference = closures._sum.diferenciaCierre ?? new Prisma.Decimal(0)
  const activeIncome = activeMovements.find((item) => item.tipoMovimiento === 'INGRESO')?._sum.monto ?? new Prisma.Decimal(0)
  const activeExpense = activeMovements.find((item) => item.tipoMovimiento === 'EGRESO')?._sum.monto ?? new Prisma.Decimal(0)
  const dailyMap = new Map<string, { ingresos: Prisma.Decimal; egresos: Prisma.Decimal }>()
  for (const row of dailyRows) {
    const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Tegucigalpa' }).format(row.fechaRegistro)
    const item = dailyMap.get(date) ?? { ingresos: new Prisma.Decimal(0), egresos: new Prisma.Decimal(0) }
    if (row.tipoMovimiento === 'INGRESO') item.ingresos = item.ingresos.plus(row.monto)
    else item.egresos = item.egresos.plus(row.monto)
    dailyMap.set(date, item)
  }
  const daily = [...dailyMap].map(([fecha, item]) => ({ fecha, ingresos: money(item.ingresos), egresos: money(item.egresos), flujoNeto: money(item.ingresos.minus(item.egresos)) }))
  const peopleIds = [...new Set([...responsibleMovements.map((row) => row.usuarioRegistroId), ...responsibleSessions.map((row) => row.usuarioAperturaId), ...responsibleCounts.map((row) => row.usuarioRegistroId)])]
  const people = peopleIds.length ? await prisma.staffProfile.findMany({ where: { userId: { in: peopleIds } }, select: { userId: true, displayName: true } }) : []
  const responsibleReports = people.map((person) => {
    const movementRows = responsibleMovements.filter((item) => item.usuarioRegistroId === person.userId)
    const sessionsForPerson = responsibleSessions.filter((item) => item.usuarioAperturaId === person.userId)
    return { usuarioId: person.userId, usuario: person.displayName, sesionesAbiertas: sessionsForPerson.find((item) => item.estado === 'ABIERTA')?._count._all ?? 0, sesionesCerradas: sessionsForPerson.find((item) => item.estado === 'CERRADA')?._count._all ?? 0, ingresosEfectivoRegistrados: money(movementRows.filter((item) => item.tipoMovimiento === 'INGRESO').reduce((sum, item) => sum.plus(item._sum.monto ?? 0), new Prisma.Decimal(0))), egresosAutorizados: money(movementRows.filter((item) => item.tipoMovimiento === 'EGRESO').reduce((sum, item) => sum.plus(item._sum.monto ?? 0), new Prisma.Decimal(0))), movimientosRegistrados: movementRows.reduce((sum, item) => sum + item._count._all, 0), arqueosRealizados: responsibleCounts.find((item) => item.usuarioRegistroId === person.userId)?._count._all ?? 0, diferenciaAtribuida: null }
  })
  return {
    periodo: { desde: range.startText, hasta: range.endText, zonaHoraria: 'America/Tegucigalpa', alcance: admin ? sessionId ? 'sesion' : 'financiero_completo' : sessionId ? 'sesion_activa_autorizada' : 'sin_sesion_activa', sesionCajaId: sessionId ?? null },
    ventas: { totalVendido: salesTotal, cantidad: sales._count._all },
    cobros: { totalCobrado: money(paymentsTotal), efectivo: byMethod.EFECTIVO ?? '0.00', tarjetaDebito: byMethod.TARJETA_DEBITO ?? '0.00', tarjetaCredito: byMethod.TARJETA_CREDITO ?? '0.00', transferencia: byMethod.TRANSFERENCIA_BANCARIA ?? '0.00' },
    cuentasPorCobrar: { saldoPendiente: money(receivable), saldoVencido: money(overdue), cantidadVentasCreditoRevisadas: creditRows.length, truncado: creditRows.length === 10000 },
    caja: { ingresos: money(cashIncome), egresos: money(cashExpense), flujoNeto: money(cashFlow), saldoEsperadoActivo: activeStatus ? money(activeStatus.fondoInicial.plus(activeIncome).minus(activeExpense)) : '0.00', fondoInicialActivo: activeStatus ? money(activeStatus.fondoInicial) : '0.00', responsableSesionActiva: activeStatus?.usuarioApertura.displayName ?? null, retiros: byConcept['EGRESO:RETIRO_EFECTIVO']?.monto ?? '0.00', depositos: byConcept['EGRESO:DEPOSITO_BANCARIO']?.monto ?? '0.00', egresosOperativosSimples: byConcept['EGRESO:EGRESO_OPERATIVO']?.monto ?? '0.00', conceptos: byConcept },
    sesiones: { ...sessionStats, totalFaltantes: money(sessionRows.reduce((sum, row) => sum.plus(row.diferenciaCierre?.lessThan(0) ? row.diferenciaCierre.abs() : 0), new Prisma.Decimal(0))), totalSobrantes: money(sessionRows.reduce((sum, row) => sum.plus(row.diferenciaCierre?.greaterThan(0) ? row.diferenciaCierre : 0), new Prisma.Decimal(0))), diferenciaNeta: money(difference), truncado: sessionRows.length === 5000 },
    margenEstimadoRepuestos: admin ? { monto: money(margin), lineasConCostoHistorico: marginDetails.length, limite: 'Estimación de repuestos vendidos con costo histórico conocido.' } : null,
    gananciaNeta: null,
    advertencia: 'La ganancia neta no está disponible porque el sistema no registra todos los gastos operativos del taller. Los indicadores son reportes internos, no estados financieros certificados.',
    flujoDiario: daily,
    responsables: admin ? responsibleReports : [],
  }
}

export function crearRutasReportesCaja(authenticate: RequestHandler) {
  const router = Router()
  const allowed = [authenticate, requireRoles('ADMINISTRADOR', 'RECEPCIONISTA')]
  const read = (selector: (report: Awaited<ReturnType<typeof reportFor>>) => unknown = (report) => report) => async (request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1], next: Parameters<RequestHandler>[2]) => {
    try {
      const parsed = querySchema.safeParse(request.query)
      if (!parsed.success) throw new HttpError(400, 'VALIDATION_ERROR', 'El período o filtro no es válido.')
      const employee = request.employeeIdentity as EmployeeIdentity | undefined
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      response.set('Cache-Control', 'no-store').json({ data: selector(await reportFor(employee, parsed.data)) })
    } catch (error) { next(error) }
  }
  router.get('/resumen', ...allowed, read())
  router.get('/flujo-efectivo', ...allowed, read((report) => ({ periodo: report.periodo, caja: report.caja, flujoDiario: report.flujoDiario })))
  router.get('/sesiones', ...allowed, read((report) => ({ periodo: report.periodo, sesiones: report.sesiones })))
  router.get('/diferencias', authenticate, requireRoles('ADMINISTRADOR'), read((report) => ({ periodo: report.periodo, sesiones: report.sesiones })))
  router.get('/responsables', authenticate, requireRoles('ADMINISTRADOR'), read((report) => ({ periodo: report.periodo, responsables: report.responsables })))
  router.get('/comparacion', ...allowed, async (request, response, next) => {
    try {
      const parsed = querySchema.safeParse(request.query)
      if (!parsed.success || !parsed.data.desde || !parsed.data.hasta) throw new HttpError(400, 'VALIDATION_ERROR', 'Indica un rango de fechas para comparar.')
      const from = new Date(`${parsed.data.desde}T00:00:00-06:00`)
      const until = new Date(`${parsed.data.hasta}T00:00:00-06:00`)
      const duration = until.getTime() - from.getTime()
      const previousUntil = new Date(from.getTime() - 86_400_000).toISOString().slice(0, 10)
      const previousFrom = new Date(from.getTime() - duration - 86_400_000).toISOString().slice(0, 10)
      const employee = request.employeeIdentity as EmployeeIdentity | undefined
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const [current, previous] = await Promise.all([reportFor(employee, parsed.data), reportFor(employee, { desde: previousFrom, hasta: previousUntil, sesionCajaId: parsed.data.sesionCajaId })])
      const compare = (key: string) => {
        const currentValue = Number((current.caja as Record<string, unknown>)[key] ?? 0)
        const previousValue = Number((previous.caja as Record<string, unknown>)[key] ?? 0)
        return { actual: money(currentValue), anterior: money(previousValue), diferencia: money(currentValue - previousValue), variacionPorcentual: previousValue === 0 ? null : Number(((currentValue - previousValue) / Math.abs(previousValue) * 100).toFixed(2)) }
      }
      response.set('Cache-Control', 'no-store').json({ data: { periodoActual: current.periodo, periodoAnterior: previous.periodo, ingresos: compare('ingresos'), egresos: compare('egresos'), flujoNeto: compare('flujoNeto'), totalCobrado: { actual: current.cobros.totalCobrado, anterior: previous.cobros.totalCobrado } } })
    } catch (error) { next(error) }
  })
  router.get('/exportar', authenticate, requireRoles('ADMINISTRADOR'), async (request, response, next) => {
    try {
      const parsed = querySchema.extend({ formato: z.enum(['xlsx', 'pdf']).default('xlsx') }).safeParse(request.query)
      if (!parsed.success) throw new HttpError(400, 'VALIDATION_ERROR', 'Los parámetros de exportación no son válidos.')
      const employee = request.employeeIdentity as EmployeeIdentity | undefined
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const report = await reportFor(employee, parsed.data)
      const generatedAt = new Date().toISOString()
      const entries = Object.entries(report.caja).filter(([, value]) => typeof value === 'string' || typeof value === 'number')
      if (parsed.data.formato === 'pdf') {
        const pdf = createTablePdf('Reporte financiero de caja', [`Período: ${report.periodo.desde} a ${report.periodo.hasta}`, `Generado: ${generatedAt}`, `Responsable: ${employee.displayName ?? employee.email}`, ...entries.map(([key, value]) => `${key}: HNL ${value}`), report.advertencia])
        response.set({ 'Cache-Control': 'no-store', 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="reporte-caja.pdf"' }).send(pdf)
      } else {
        const xlsx = createXlsx('Reporte de caja', ['Indicador', 'Valor'], [['Período', `${report.periodo.desde} a ${report.periodo.hasta}`], ['Generado', generatedAt], ['Responsable', employee.displayName ?? employee.email], ...entries, ['Ganancia neta', 'No disponible'], ['Limitación', report.advertencia]])
        response.set({ 'Cache-Control': 'no-store', 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="reporte-caja.xlsx"' }).send(xlsx)
      }
    } catch (error) { next(error) }
  })
  return router
}
