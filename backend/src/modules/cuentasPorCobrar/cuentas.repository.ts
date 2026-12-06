import { Prisma } from '../../generated/prisma/client.js'
import { prisma } from '../../config/database.js'
import { HttpError } from '../../utils/httpError.js'
import { redondearImporteVenta, sumarImportesVenta } from '../ventas/ventas.monetario.js'
import { clasificarVencimiento } from './cuentas.domain.js'

export type ReceivableFilters = {
  q?: string
  condicionPago?: 'CONTADO' | 'CREDITO'
  vencimiento?: 'SIN_VENCIMIENTO' | 'POR_VENCER' | 'VENCE_HOY' | 'VENCIDA' | 'AL_DIA'
  orden?: 'SALDO_DESC' | 'SALDO_ASC' | 'VENCIMIENTO_ASC' | 'CLIENTE_ASC'
  page: number
  pageSize: number
}

function fail(status: number, code: string, message: string): never {
  throw new HttpError(status, code, message)
}

function dateOnly(date: Date) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Tegucigalpa', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(date)
}

function paymentState(saldo: Prisma.Decimal, pagado: Prisma.Decimal) {
  return saldo.isZero() ? 'PAGADO' : pagado.isZero() ? 'PENDIENTE' : 'PAGO_PARCIAL'
}

function serialize(row: {
  id: string; numeroVenta: string; tipoVenta: string; clienteId: string | null; estado: string
  condicionPago: string; fechaVencimiento: Date | null; fechaConfirmacion: Date | null; fechaCreacion: Date
  total: Prisma.Decimal; moneda: string; cliente: { id: string; name: string; phone: string; email: string | null } | null
  pagos: Array<{ monto: Prisma.Decimal }>
}, today = dateOnly(new Date())) {
  const pagado = sumarImportesVenta(row.pagos.map((payment) => payment.monto))
  const saldo = redondearImporteVenta(row.total).minus(pagado)
  const due = row.fechaVencimiento ? row.fechaVencimiento.toISOString().slice(0, 10) : null
  const dueState = clasificarVencimiento(due, today, dueSoonDays())
  const estadoVencimiento = saldo.isZero() ? 'PAGADO' : dueState.estado
  return {
    id: row.id, numeroVenta: row.numeroVenta, tipoVenta: row.tipoVenta, clienteId: row.clienteId,
    cliente: row.cliente, condicionPago: row.condicionPago, estadoPago: paymentState(saldo, pagado),
    total: row.total.toFixed(2), totalPagado: pagado.toFixed(2), saldoPendiente: saldo.toFixed(2),
    moneda: row.moneda.trim(), fechaConfirmacion: row.fechaConfirmacion?.toISOString() ?? null,
    fechaCreacion: row.fechaCreacion.toISOString(), fechaVencimiento: due,
    diasVencidos: saldo.isZero() ? 0 : dueState.diasVencidos,
    estadoVencimiento,
  }
}

function dueSoonDays() {
  const value = Number(process.env.RECEIVABLE_DUE_SOON_DAYS ?? 7)
  return Number.isInteger(value) && value >= 0 && value <= 365 ? value : 7
}

function baseWhere(usuarioId?: string): Prisma.VentaWhereInput {
  return {
    estado: 'CONFIRMADA',
    ...(usuarioId ? { usuarioRegistroId: usuarioId } : {}),
  }
}

async function fetchSales(where: Prisma.VentaWhereInput) {
  return prisma.venta.findMany({
    where,
    orderBy: [{ fechaConfirmacion: 'desc' }, { id: 'desc' }],
    select: {
      id: true, numeroVenta: true, tipoVenta: true, clienteId: true, estado: true,
      condicionPago: true, fechaVencimiento: true, fechaConfirmacion: true, fechaCreacion: true,
      total: true, moneda: true,
      cliente: { select: { id: true, name: true, phone: true, email: true } },
      pagos: { select: { monto: true } },
    },
  })
}

export async function listarCuentasPorCobrar(filters: ReceivableFilters, usuarioId?: string) {
  const AND: Prisma.VentaWhereInput[] = [{ clienteId: { not: null } }]
  if (filters.condicionPago) AND.push({ condicionPago: filters.condicionPago })
  if (filters.q) AND.push({ OR: [
    { numeroVenta: { contains: filters.q, mode: 'insensitive' } },
    { cliente: { is: { name: { contains: filters.q, mode: 'insensitive' } } } },
    { cliente: { is: { phone: { contains: filters.q } } } },
  ] })
  const rows = await fetchSales({ ...baseWhere(usuarioId), AND })
  const data = rows.map((row) => serialize(row)).filter((row) => row.estadoPago !== 'PAGADO')
    .filter((row) => !filters.vencimiento || row.estadoVencimiento === filters.vencimiento)
  if (filters.orden === 'SALDO_ASC') data.sort((a, b) => new Prisma.Decimal(a.saldoPendiente).comparedTo(b.saldoPendiente))
  else if (filters.orden === 'VENCIMIENTO_ASC') data.sort((a, b) => (a.fechaVencimiento ?? '9999-12-31').localeCompare(b.fechaVencimiento ?? '9999-12-31'))
  else if (filters.orden === 'CLIENTE_ASC') data.sort((a, b) => (a.cliente?.name ?? '').localeCompare(b.cliente?.name ?? '', 'es'))
  else data.sort((a, b) => new Prisma.Decimal(b.saldoPendiente).comparedTo(a.saldoPendiente))
  const start = (filters.page - 1) * filters.pageSize
  return {
    data: data.slice(start, start + filters.pageSize),
    pagination: { page: filters.page, pageSize: filters.pageSize, total: data.length, totalPages: Math.max(1, Math.ceil(data.length / filters.pageSize)) },
  }
}

export async function consultarResumenCartera(usuarioId?: string, range: { periodo: 'HOY' | 'ULTIMOS_7' | 'ULTIMOS_30' | 'MES_ACTUAL' | 'PERSONALIZADO'; desde?: string; hasta?: string } = { periodo: 'MES_ACTUAL' }) {
  const rows = await fetchSales(baseWhere(usuarioId))
  const open = rows.map((row) => serialize(row)).filter((row) => row.estadoPago !== 'PAGADO')
  const sum = (items: typeof open) => items.reduce((acc, row) => acc.plus(row.saldoPendiente), new Prisma.Decimal(0)).toFixed(2)
  const today = dateOnly(new Date())
  const unassignedSales = rows.filter((row) => row.clienteId === null).map((row) => serialize(row, today)).filter((row) => row.estadoPago !== 'PAGADO')
  const creditSales = open.filter((row) => row.condicionPago === 'CREDITO')
  const customerTotals = new Map<string, { clienteId: string; cliente: string; ventasPendientes: number; saldo: Prisma.Decimal }>()
  for (const row of open) {
    if (!row.clienteId || !row.cliente) continue
    const customer = customerTotals.get(row.clienteId) ?? { clienteId: row.clienteId, cliente: row.cliente.name, ventasPendientes: 0, saldo: new Prisma.Decimal(0) }
    customer.ventasPendientes += 1
    customer.saldo = customer.saldo.plus(row.saldoPendiente)
    customerTotals.set(row.clienteId, customer)
  }
  const principalesClientes = [...customerTotals.values()].sort((a, b) => b.saldo.comparedTo(a.saldo)).slice(0, 10)
    .map(({ clienteId, cliente, ventasPendientes, saldo }) => ({ clienteId, cliente, ventasPendientes, saldoPendiente: saldo.toFixed(2) }))
  let from: string
  let until: string
  if (range.periodo === 'PERSONALIZADO') { from = range.desde!; until = range.hasta! }
  else {
    const todayDate = new Date(`${today}T00:00:00Z`)
    if (range.periodo === 'HOY') from = today
    else if (range.periodo === 'ULTIMOS_7') { todayDate.setUTCDate(todayDate.getUTCDate() - 6); from = todayDate.toISOString().slice(0, 10) }
    else if (range.periodo === 'ULTIMOS_30') { todayDate.setUTCDate(todayDate.getUTCDate() - 29); from = todayDate.toISOString().slice(0, 10) }
    else from = `${today.slice(0, 7)}-01`
    until = today
  }
  const rangeStart = new Date(`${from}T00:00:00-06:00`)
  const rangeEnd = new Date(`${until}T00:00:00-06:00`); rangeEnd.setUTCDate(rangeEnd.getUTCDate() + 1)
  const cashReceived = await prisma.pago.aggregate({ where: { fechaRegistro: { gte: rangeStart, lt: rangeEnd } }, _sum: { monto: true } })
  return {
    fechaConsulta: today, moneda: 'HNL', ventasConSaldo: open.length, saldoPendiente: sum(open), principalesClientes,
    saldoAsignadoAClientes: sum(open.filter((row) => row.clienteId !== null)),
    saldoCredito: sum(creditSales), saldoVencido: sum(open.filter((row) => row.estadoVencimiento === 'VENCIDA')),
    porVencer: sum(open.filter((row) => row.estadoVencimiento === 'POR_VENCER')),
    venceHoy: sum(open.filter((row) => row.estadoVencimiento === 'VENCE_HOY')),
    cobrosPeriodo: (cashReceived._sum.monto ?? new Prisma.Decimal(0)).toFixed(2),
    periodoCobros: { periodo: range.periodo, desde: from, hasta: until },
    sinCliente: unassignedSales.length, ventasCreditoSinVencimiento: creditSales.filter((row) => !row.fechaVencimiento).length,
    cuentasPorEstado: Object.fromEntries(['SIN_VENCIMIENTO', 'AL_DIA', 'POR_VENCER', 'VENCE_HOY', 'VENCIDA'].map((key) => [key, open.filter((row) => row.estadoVencimiento === key).length])),
  }
}

export async function consultarAntiguedad(usuarioId?: string) {
  const rows = await fetchSales({ ...baseWhere(usuarioId), clienteId: { not: null } })
  const open = rows.map((row) => serialize(row)).filter((row) => row.estadoPago !== 'PAGADO')
  const groups: Record<string, typeof open> = { SIN_VENCIMIENTO: [], NO_VENCIDO: [], DIAS_1_30: [], DIAS_31_60: [], DIAS_61_90: [], MAS_90: [] }
  for (const row of open) {
    if (!row.fechaVencimiento) groups.SIN_VENCIMIENTO!.push(row)
    else if (row.estadoVencimiento !== 'VENCIDA') groups.NO_VENCIDO!.push(row)
    else if (row.diasVencidos <= 30) groups.DIAS_1_30!.push(row)
    else if (row.diasVencidos <= 60) groups.DIAS_31_60!.push(row)
    else if (row.diasVencidos <= 90) groups.DIAS_61_90!.push(row)
    else groups.MAS_90!.push(row)
  }
  return Object.fromEntries(Object.entries(groups).map(([key, items]) => [key, {
    cantidad: items.length,
    saldo: items.reduce((acc, row) => acc.plus(row.saldoPendiente), new Prisma.Decimal(0)).toFixed(2),
  }]))
}

export async function consultarAlertas(usuarioId?: string) {
  const rows = await fetchSales(baseWhere(usuarioId))
  const today = dateOnly(new Date())
  const open = rows.map((row) => serialize(row, today)).filter((row) => row.estadoPago !== 'PAGADO')
  const alertas = [
    ...open.filter((row) => row.estadoVencimiento === 'POR_VENCER').map((row) => ({ tipo: 'POR_VENCER', ...row })),
    ...open.filter((row) => row.estadoVencimiento === 'VENCE_HOY').map((row) => ({ tipo: 'VENCE_HOY', ...row })),
    ...open.filter((row) => row.estadoVencimiento === 'VENCIDA').map((row) => ({ tipo: 'VENCIDA', ...row })),
    ...open.filter((row) => row.clienteId === null).map((row) => ({ tipo: 'SIN_CLIENTE', ...row })),
    ...open.filter((row) => row.condicionPago === 'CREDITO' && !row.fechaVencimiento).map((row) => ({ tipo: 'CREDITO_SIN_VENCIMIENTO', ...row })),
  ]
  return alertas.sort((a, b) => (a.fechaVencimiento ?? '9999-12-31').localeCompare(b.fechaVencimiento ?? '9999-12-31'))
}

export async function consultarCarteraCliente(clienteId: string, usuarioId?: string) {
  const customer = await prisma.customer.findUnique({ where: { id: clienteId }, select: { id: true, name: true, phone: true, email: true } })
  if (!customer) fail(404, 'CUSTOMER_NOT_FOUND', 'No se encontró el cliente solicitado.')
  const sales = await prisma.venta.findMany({
    where: { ...baseWhere(usuarioId), clienteId },
    orderBy: [{ fechaConfirmacion: 'desc' }, { id: 'desc' }],
    select: {
      id: true, numeroVenta: true, tipoVenta: true, clienteId: true, estado: true, condicionPago: true,
      fechaVencimiento: true, fechaConfirmacion: true, fechaCreacion: true, total: true, moneda: true,
      cliente: { select: { id: true, name: true, phone: true, email: true } },
      pagos: { select: { id: true, monto: true, metodoPago: true, referencia: true, fechaRegistro: true, usuarioRegistro: { select: { userId: true, displayName: true } }, operacionCobroId: true } },
      operacionesCobro: { orderBy: [{ fechaRegistro: 'desc' }, { id: 'desc' }], select: { id: true, numeroCobro: true, fechaRegistro: true, observaciones: true, usuarioRegistro: { select: { displayName: true } }, pagos: { select: { monto: true, metodoPago: true, referencia: true } } } },
      auditoriasCredito: { orderBy: [{ fechaCambio: 'desc' }, { id: 'desc' }], select: { id: true, accion: true, condicionAnterior: true, condicionNueva: true, fechaVencimientoAnterior: true, fechaVencimientoNueva: true, motivo: true, fechaCambio: true, usuario: { select: { displayName: true } } } },
    },
  })
  const today = dateOnly(new Date())
  const serialized = sales.map((row) => ({ ...serialize(row, today), pagos: row.pagos }))
  const pending = serialized.filter((row) => row.estadoPago !== 'PAGADO')
  const historicalTotal = sales.reduce((acc, row) => acc.plus(row.total), new Prisma.Decimal(0))
  const historicalPaid = sales.reduce((acc, row) => acc.plus(sumarImportesVenta(row.pagos.map((payment) => payment.monto))), new Prisma.Decimal(0))
  const overdue = pending.filter((row) => row.estadoVencimiento === 'VENCIDA')
  const lastPayment = sales.flatMap((row) => row.pagos).sort((a, b) => b.fechaRegistro.getTime() - a.fechaRegistro.getTime())[0]
  return {
    cliente: customer,
    resumen: {
      ventasConfirmadas: sales.length, totalVendido: historicalTotal.toFixed(2), totalPagado: historicalPaid.toFixed(2),
      saldoPendiente: pending.reduce((acc, row) => acc.plus(row.saldoPendiente), new Prisma.Decimal(0)).toFixed(2),
      saldoVencido: overdue.reduce((acc, row) => acc.plus(row.saldoPendiente), new Prisma.Decimal(0)).toFixed(2),
      ventasPendientes: pending.length, ventasPagadas: sales.length - pending.length,
      ultimoPago: lastPayment?.fechaRegistro.toISOString() ?? null,
    },
    ventasPendientes: pending,
    historialAbonos: sales.flatMap((row) => row.operacionesCobro.map((operation) => ({
      ...operation, ventaId: row.id, numeroVenta: row.numeroVenta,
      totalCobrado: operation.pagos.reduce((sum, payment) => sum.plus(payment.monto), new Prisma.Decimal(0)).toFixed(2),
    }))).sort((a, b) => b.fechaRegistro.getTime() - a.fechaRegistro.getTime()),
    historialCredito: sales.flatMap((row) => row.auditoriasCredito.map((audit) => ({
      ...audit, ventaId: row.id, numeroVenta: row.numeroVenta,
      fechaVencimientoAnterior: audit.fechaVencimientoAnterior?.toISOString().slice(0, 10) ?? null,
      fechaVencimientoNueva: audit.fechaVencimientoNueva.toISOString().slice(0, 10),
      fechaCambio: audit.fechaCambio.toISOString(),
    }))).sort((a, b) => b.fechaCambio.localeCompare(a.fechaCambio)),
    moneda: 'HNL',
  }
}

function dueDate(value: string) { return new Date(`${value}T00:00:00.000Z`) }

async function mutateDueDate(ventaId: string, fechaVencimiento: string, usuarioId: string, motivo: string, action: 'CREDITO_AUTORIZADO' | 'VENCIMIENTO_ACTUALIZADO') {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Venta" WHERE "id" = ${ventaId}::uuid FOR UPDATE`
    const sale = await tx.venta.findUnique({ where: { id: ventaId }, select: { id: true, estado: true, clienteId: true, condicionPago: true, fechaVencimiento: true, total: true, pagos: { select: { monto: true } } } })
    if (!sale) fail(404, 'SALE_NOT_FOUND', 'No se encontró la venta solicitada.')
    if (sale.estado !== 'CONFIRMADA') fail(409, 'SALE_NOT_CONFIRMED', 'Solo se pueden gestionar ventas confirmadas.')
    if (!sale.clienteId) fail(409, 'CREDIT_CUSTOMER_REQUIRED', 'Asocia un cliente antes de autorizar o modificar el crédito.')
    const saldo = redondearImporteVenta(sale.total).minus(sumarImportesVenta(sale.pagos.map((payment) => payment.monto)))
    if (saldo.isZero()) fail(409, 'SALE_ALREADY_PAID', 'No se puede crear vencimiento para una venta pagada.')
    if (action === 'CREDITO_AUTORIZADO' && sale.condicionPago === 'CREDITO') fail(409, 'CREDIT_ALREADY_AUTHORIZED', 'La venta ya está autorizada a crédito; modifica su vencimiento.')
    if (action === 'VENCIMIENTO_ACTUALIZADO' && sale.condicionPago !== 'CREDITO') fail(409, 'SALE_NOT_CREDIT', 'La venta no tiene crédito autorizado.')
    const date = dueDate(fechaVencimiento)
    const nowDay = dueDate(dateOnly(new Date()))
    if (date < nowDay) fail(400, 'DUE_DATE_IN_PAST', 'La fecha de vencimiento no puede estar en el pasado.')
    const plazoCreditoDias = Math.max(0, Math.round((date.getTime() - nowDay.getTime()) / 86_400_000))
    const previousCondition = sale.condicionPago
    await tx.venta.update({
      where: { id: ventaId },
      data: { condicionPago: 'CREDITO', fechaVencimiento: date, plazoCreditoDias, ...(action === 'CREDITO_AUTORIZADO' ? { fechaAutorizacionCredito: new Date(), creditoAutorizadoPorId: usuarioId } : {}) },
    })
    await tx.ventaCreditoAudit.create({ data: {
      ventaId, usuarioId, accion: action, condicionAnterior: action === 'CREDITO_AUTORIZADO' ? previousCondition : 'CREDITO',
      condicionNueva: 'CREDITO', fechaVencimientoAnterior: sale.fechaVencimiento,
      fechaVencimientoNueva: date, motivo: motivo.trim(),
    } })
    return { ventaId, condicionPago: 'CREDITO', fechaVencimiento: fechaVencimiento, plazoCreditoDias }
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })
}

export function autorizarCredito(ventaId: string, fechaVencimiento: string, usuarioId: string, motivo: string) {
  return mutateDueDate(ventaId, fechaVencimiento, usuarioId, motivo, 'CREDITO_AUTORIZADO')
}

export function actualizarVencimiento(ventaId: string, fechaVencimiento: string, usuarioId: string, motivo: string) {
  return mutateDueDate(ventaId, fechaVencimiento, usuarioId, motivo, 'VENCIMIENTO_ACTUALIZADO')
}
