import { effectivePermissions } from '../auth/permissions.catalog.js'
import { createHash, randomUUID } from 'node:crypto'
import { Prisma } from '../../generated/prisma/client.js'
import { prisma } from '../../config/database.js'
import { HttpError } from '../../utils/httpError.js'
import { redondearImporteVenta, sumarImportesVenta } from './ventas.monetario.js'
import type { FiltrosPagos, RegistrarCobroInput } from './pagos.validation.js'

const operationInclude = {
  usuarioRegistro: { select: { userId: true, displayName: true } },
  pagos: {
    orderBy: [{ numeroPago: 'asc' as const }],
    include: { usuarioRegistro: { select: { userId: true, displayName: true } } },
  },
} satisfies Prisma.OperacionCobroInclude

function fail(status: number, code: string, message: string, details?: unknown): never {
  throw new HttpError(status, code, message, details)
}

function serializeOperation(operation: Prisma.OperacionCobroGetPayload<{ include: typeof operationInclude }>) {
  const amount = sumarImportesVenta(operation.pagos.map((payment) => payment.monto))
  return {
    id: operation.id,
    numeroCobro: operation.numeroCobro,
    ventaId: operation.ventaId,
    totalCobrado: amount.toFixed(2),
    efectivoRecibido: operation.efectivoRecibido.toFixed(2),
    cambioEntregado: operation.cambioEntregado.toFixed(2),
    observaciones: operation.observaciones,
    fechaRegistro: operation.fechaRegistro.toISOString(),
    usuarioRegistro: operation.usuarioRegistro,
    pagos: operation.pagos.map((payment) => ({
      id: payment.id,
      numeroPago: payment.numeroPago,
      metodoPago: payment.metodoPago,
      monto: payment.monto.toFixed(2),
      moneda: payment.moneda.trim(),
      referencia: payment.referencia,
      entidadBancaria: payment.entidadBancaria,
      observaciones: payment.observaciones,
      fechaRegistro: payment.fechaRegistro.toISOString(),
      usuarioRegistro: payment.usuarioRegistro,
    })),
  }
}

function formatNumeroCobro(sequence: bigint) {
  if (sequence < 1n) throw new RangeError('La secuencia de cobros debe ser positiva.')
  return `COB-${sequence.toString().padStart(6, '0')}`
}

async function generarNumeroCobro(transaction: Prisma.TransactionClient) {
  const row = await transaction.$queryRaw<Array<{ value: bigint }>>`
    SELECT nextval('"OperacionCobro_numeroCobro_seq"') AS value
  `
  return formatNumeroCobro(row[0]!.value)
}

function normalizar(input: RegistrarCobroInput) {
  return {
    pagos: input.pagos.map((payment) => ({
      ...payment,
      monto: redondearImporteVenta(payment.monto).toFixed(2),
      referencia: payment.referencia?.trim() || null,
      entidadBancaria: payment.entidadBancaria?.trim() || null,
      observaciones: payment.observaciones?.trim() || null,
    })),
    efectivoRecibido: redondearImporteVenta(input.efectivoRecibido).toFixed(2),
    observaciones: input.observaciones?.trim() || null,
  }
}

function huella(ventaId: string, input: ReturnType<typeof normalizar>) {
  return createHash('sha256').update(JSON.stringify({ ventaId, ...input })).digest('hex')
}

async function operationByKey(claveIdempotencia: string) {
  return prisma.operacionCobro.findUnique({
    where: { claveIdempotencia },
    include: operationInclude,
  })
}

function replay(
  operation: Awaited<ReturnType<typeof operationByKey>>,
  requestHash: string,
  usuarioRegistroId: string,
) {
  if (!operation) return null
  if (operation.usuarioRegistroId !== usuarioRegistroId)
    fail(409, 'IDEMPOTENCY_KEY_REUSED', 'La clave ya está asociada a otra operación.')
  if (operation.huellaSolicitud !== requestHash)
    fail(409, 'IDEMPOTENCY_KEY_REUSED', 'La clave ya se usó con datos diferentes.')
  return serializeOperation(operation)
}

export async function consultarResumenPago(ventaId: string) {
  const sale = await prisma.venta.findUnique({
    where: { id: ventaId },
    select: {
      id: true,
      numeroVenta: true,
      estado: true,
      tipoVenta: true,
      moneda: true,
      total: true,
      cliente: { select: { id: true, name: true, phone: true, email: true } },
      ordenTrabajo: {
        select: {
          id: true,
          numeroOrden: true,
          vehiculo: { select: { make: true, model: true, year: true, plate: true } },
        },
      },
      pagos: { select: { monto: true } },
    },
  })
  if (!sale) fail(404, 'SALE_NOT_FOUND', 'No se encontró la venta solicitada.')
  const totalPagado = sumarImportesVenta(sale.pagos.map((payment) => payment.monto))
  const saldo = redondearImporteVenta(sale.total).minus(totalPagado)
  const estadoPago = saldo.isZero() ? 'PAGADO' : totalPagado.isZero() ? 'PENDIENTE' : 'PAGO_PARCIAL'
  const porcentajePagado = redondearImporteVenta(sale.total).isZero()
    ? new Prisma.Decimal(100)
    : totalPagado.div(sale.total).mul(100).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
  return {
    id: sale.id,
    numeroVenta: sale.numeroVenta,
    estado: sale.estado,
    estadoPago,
    tipoVenta: sale.tipoVenta,
    moneda: sale.moneda.trim(),
    total: sale.total.toFixed(2),
    totalPagado: totalPagado.toFixed(2),
    saldoPendiente: saldo.toFixed(2),
    porcentajePagado: porcentajePagado.toFixed(2),
    cliente: sale.cliente,
    ordenTrabajo: sale.ordenTrabajo,
  }
}

export async function listarPagosVenta(ventaId: string) {
  const sale = await prisma.venta.findUnique({ where: { id: ventaId }, select: { id: true, total: true } })
  if (!sale) fail(404, 'SALE_NOT_FOUND', 'No se encontró la venta solicitada.')
  const operations = await prisma.operacionCobro.findMany({
    where: { ventaId },
    orderBy: [{ numeroCobro: 'asc' }, { id: 'asc' }],
    include: operationInclude,
  })
  let balance = redondearImporteVenta(sale.total)
  const history = operations.map((operation) => {
    const saldoAnterior = balance
    balance = balance.minus(sumarImportesVenta(operation.pagos.map((payment) => payment.monto)))
    return { ...serializeOperation(operation), saldoAnterior: saldoAnterior.toFixed(2), saldoPosterior: balance.toFixed(2) }
  })
  return history.reverse()
}

export async function asociarClienteAVenta(ventaId: string, clienteId: string, usuarioId: string, motivo: string) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Venta" WHERE "id" = ${ventaId}::uuid FOR UPDATE`
    const sale = await tx.venta.findUnique({
      where: { id: ventaId },
      select: { id: true, estado: true, clienteId: true, pagos: { select: { id: true }, take: 1 } },
    })
    if (!sale) fail(404, 'SALE_NOT_FOUND', 'No se encontró la venta solicitada.')
    if (sale.estado !== 'CONFIRMADA') fail(409, 'SALE_NOT_CONFIRMED', 'Solo se puede asociar un cliente a una venta confirmada.')
    if (sale.clienteId) fail(409, 'SALE_CUSTOMER_ALREADY_ASSIGNED', 'La venta ya tiene un cliente asociado.')
    if (sale.pagos.length) fail(409, 'SALE_ALREADY_HAS_PAYMENTS', 'No se puede cambiar el cliente después de registrar pagos.')
    const customer = await tx.customer.findUnique({ where: { id: clienteId }, select: { id: true } })
    if (!customer) fail(404, 'CUSTOMER_NOT_FOUND', 'No se encontró el cliente seleccionado.')
    await tx.venta.update({ where: { id: ventaId }, data: { clienteId } })
    await tx.ventaClienteAudit.create({ data: { ventaId, clienteId, usuarioId, motivo: motivo.trim() } })
    return { ventaId, clienteId }
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })
}

export async function registrarCobro(
  ventaId: string,
  usuarioRegistroId: string,
  input: RegistrarCobroInput,
) {
  const normalized = normalizar(input)
  const requestHash = huella(ventaId, normalized)
  const prior = replay(await operationByKey(input.claveIdempotencia), requestHash, usuarioRegistroId)
  if (prior) return prior

  const cash = normalized.pagos.find((payment) => payment.metodoPago === 'EFECTIVO')
  const cashAssigned = new Prisma.Decimal(cash?.monto ?? '0.00')
  const cashReceived = new Prisma.Decimal(normalized.efectivoRecibido)
  if (cashReceived.lessThan(cashAssigned))
    fail(400, 'CASH_RECEIVED_INSUFFICIENT', 'El efectivo recibido no puede ser inferior al importe asignado.')
  const change = cashReceived.minus(cashAssigned)
  const requestedAmount = sumarImportesVenta(normalized.pagos.map((payment) => payment.monto))

  try {
    const operationId = await prisma.$transaction(
      async (tx) => {
        const repeated = await tx.operacionCobro.findUnique({
          where: { claveIdempotencia: input.claveIdempotencia },
          select: { id: true, huellaSolicitud: true, usuarioRegistroId: true },
        })
        if (repeated) {
          if (repeated.usuarioRegistroId !== usuarioRegistroId)
            fail(409, 'IDEMPOTENCY_KEY_REUSED', 'La clave ya está asociada a otra operación.')
          if (repeated.huellaSolicitud !== requestHash)
            fail(409, 'IDEMPOTENCY_KEY_REUSED', 'La clave ya se usó con datos diferentes.')
          return repeated.id
        }

        await tx.$queryRaw`SELECT "id" FROM "Venta" WHERE "id" = ${ventaId}::uuid FOR UPDATE`
        const sale = await tx.venta.findUnique({
          where: { id: ventaId },
          select: { id: true, estado: true, clienteId: true, moneda: true, total: true, pagos: { select: { monto: true } } },
        })
        if (!sale) fail(404, 'SALE_NOT_FOUND', 'No se encontró la venta solicitada.')
        if (sale.estado !== 'CONFIRMADA')
          fail(409, 'SALE_NOT_PAYABLE', 'Solo se aceptan pagos para ventas confirmadas.')
        if (sale.moneda.trim() !== 'HNL') fail(409, 'SALE_CURRENCY_UNSUPPORTED', 'La venta no está expresada en HNL.')
        if(sale.pagos.length>0||requestedAmount.lessThan(sale.total)){
          const actor=await tx.staffProfile.findUniqueOrThrow({where:{userId:usuarioRegistroId},select:{role:true,active:true}})
          const rules=actor.role==='RECEPCIONISTA'?await tx.configuracionPermisos.findUnique({where:{rol:'RECEPCIONISTA'}}):null
          if(!actor.active||!effectivePermissions(actor.role,rules?.revocados).includes('pagos.registrar_abono'))fail(403,'INSUFFICIENT_PERMISSIONS','No tienes permiso para registrar abonos.')
        }
        const balance = redondearImporteVenta(sale.total).minus(
          sumarImportesVenta(sale.pagos.map((payment) => payment.monto)),
        )
        if (balance.lessThanOrEqualTo(0))
          fail(409, 'SALE_ALREADY_PAID', 'La venta ya no tiene saldo pendiente.')
        if (requestedAmount.greaterThan(balance))
          fail(400, 'PAYMENT_EXCEEDS_BALANCE', 'El abono no puede superar el saldo pendiente.', {
            saldoPendiente: balance.toFixed(2),
          })
        if (requestedAmount.lessThanOrEqualTo(0))
          fail(400, 'PAYMENT_AMOUNT_INVALID', 'El abono debe ser mayor que cero.')
        if (requestedAmount.lessThan(balance) && !sale.clienteId)
          fail(409, 'PARTIAL_PAYMENT_CLIENT_REQUIRED', 'Asocia un cliente a esta venta antes de registrar un abono que deje saldo pendiente.')
        if (cashReceived.lessThan(cashAssigned) || change.lessThan(0))
          fail(400, 'CASH_CHANGE_INVALID', 'Verifica el efectivo recibido y el cambio.')

        const operation = await tx.operacionCobro.create({
          data: {
            numeroCobro: await generarNumeroCobro(tx),
            ventaId,
            efectivoRecibido: cashReceived,
            cambioEntregado: change,
            observaciones: normalized.observaciones,
            usuarioRegistroId,
            claveIdempotencia: input.claveIdempotencia,
            huellaSolicitud: requestHash,
          },
          select: { id: true },
        })
        let cashSessionId: string | null = null
        if (cashAssigned.greaterThan(0)) {
          const sessions = await tx.$queryRaw<Array<{ id: string }>>`
            SELECT s."id"
            FROM "SesionCaja" s
            INNER JOIN "Caja" c ON c."id" = s."cajaId"
            WHERE c."codigo" = 'CAJA-PRINCIPAL' AND c."activo" = true AND s."estado" = 'ABIERTA'
            FOR UPDATE OF s
          `
          cashSessionId = sessions[0]?.id ?? null
          if (!cashSessionId)
            fail(409, 'CASH_SESSION_REQUIRED', 'Abre la caja principal antes de confirmar un cobro en efectivo.')
          await tx.sesionCaja.update({ where: { id: cashSessionId }, data: { fechaActualizacion: new Date() } })
        }

        for (const [index, paymentInput] of normalized.pagos.entries()) {
          const payment = await tx.pago.create({
            data: {
            ventaId,
            operacionCobroId: operation.id,
            numeroPago: index + 1,
            metodoPago: paymentInput.metodoPago,
            monto: new Prisma.Decimal(paymentInput.monto),
            moneda: 'HNL',
            referencia: paymentInput.referencia,
            entidadBancaria: paymentInput.entidadBancaria,
            observaciones: paymentInput.observaciones,
            usuarioRegistroId,
            },
            select: { id: true, metodoPago: true, monto: true },
          })
          if (payment.metodoPago === 'EFECTIVO' && cashSessionId) {
            const movementFingerprint = createHash('sha256').update(JSON.stringify({ operationId: operation.id, paymentId: payment.id, cashSessionId, monto: payment.monto.toFixed(2) })).digest('hex')
            await tx.movimientoCaja.create({
              data: {
                id: randomUUID(),
                sesionCajaId: cashSessionId,
                tipoMovimiento: 'INGRESO',
                concepto: sale.pagos.length === 0 && requestedAmount.equals(sale.total) ? 'COBRO_VENTA' : 'COBRO_ABONO',
                monto: payment.monto,
                moneda: 'HNL',
                ventaId,
                operacionCobroId: operation.id,
                pagoId: payment.id,
                usuarioRegistroId,
                claveIdempotencia: randomUUID(),
                huellaSolicitud: movementFingerprint,
              },
            })
          }
        }
        return operation.id
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    )
    const operation = await prisma.operacionCobro.findUnique({ where: { id: operationId }, include: operationInclude })
    if (!operation) fail(500, 'PAYMENT_RESULT_MISSING', 'No se pudo recuperar el cobro confirmado.')
    return serializeOperation(operation)
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const repeated = replay(
        await operationByKey(input.claveIdempotencia),
        requestHash,
        usuarioRegistroId,
      )
      if (repeated) return repeated
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
      const repeated = replay(await operationByKey(input.claveIdempotencia), requestHash, usuarioRegistroId)
      if (repeated) return repeated
      fail(409, 'PAYMENT_CONFLICT', 'Otro cobro se confirmó al mismo tiempo. Actualiza la venta.')
    }
    throw error
  }
}

function dateBoundary(value: string, exclusive = false) {
  const date = new Date(`${value}T00:00:00-06:00`)
  if (exclusive) date.setUTCDate(date.getUTCDate() + 1)
  return date
}

export async function listarOperacionesCobro(filters: FiltrosPagos, usuarioId?: string) {
  const AND: Prisma.OperacionCobroWhereInput[] = []
  if (usuarioId) AND.push({ usuarioRegistroId: usuarioId })
  if (filters.q) {
    AND.push({
      OR: [
        { numeroCobro: { contains: filters.q, mode: 'insensitive' } },
        { venta: { numeroVenta: { contains: filters.q, mode: 'insensitive' } } },
        { venta: { cliente: { is: { name: { contains: filters.q, mode: 'insensitive' } } } } },
      ],
    })
  }
  if (filters.metodoPago) AND.push({ pagos: { some: { metodoPago: filters.metodoPago } } })
  if (filters.fechaDesde || filters.fechaHasta) {
    const fechaRegistro: Prisma.DateTimeFilter = {}
    if (filters.fechaDesde) fechaRegistro.gte = dateBoundary(filters.fechaDesde)
    if (filters.fechaHasta) fechaRegistro.lt = dateBoundary(filters.fechaHasta, true)
    AND.push({ fechaRegistro })
  }
  const where: Prisma.OperacionCobroWhereInput = AND.length ? { AND } : {}
  const [total, rows] = await Promise.all([
    prisma.operacionCobro.count({ where }),
    prisma.operacionCobro.findMany({
      where,
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
      orderBy: [{ fechaRegistro: 'desc' }, { id: 'desc' }],
      include: {
        ...operationInclude,
        venta: { select: { id: true, numeroVenta: true, tipoVenta: true, cliente: { select: { name: true } } } },
      },
    }),
  ])
  return {
    data: rows.map((row) => ({
      ...serializeOperation(row),
      venta: row.venta,
      metodosPago: [...new Set(row.pagos.map((payment) => payment.metodoPago))],
    })),
    pagination: { page: filters.page, pageSize: filters.pageSize, total, totalPages: Math.max(1, Math.ceil(total / filters.pageSize)) },
  }
}

export async function consultarOperacionCobro(id: string) {
  const row = await prisma.operacionCobro.findUnique({
    where: { id },
    include: {
      ...operationInclude,
      venta: { select: { id: true, numeroVenta: true, tipoVenta: true, total: true, cliente: { select: { id: true, name: true } }, ordenTrabajo: { select: { numeroOrden: true } } } },
    },
  })
  if (!row) return null
  return { ...serializeOperation(row), venta: { ...row.venta, total: row.venta.total.toFixed(2) } }
}

export async function consultarResumenCobros(now = new Date()) {
  const local = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Tegucigalpa', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  const month = local.slice(0, 7)
  const todayStart = dateBoundary(local)
  const tomorrowStart = dateBoundary(local, true)
  const monthStart = dateBoundary(`${month}-01`)
  const [all, today, currentMonth, todayByMethod, monthByMethod, paidCounts] = await Promise.all([
    prisma.pago.aggregate({ _sum: { monto: true } }),
    prisma.pago.aggregate({ where: { fechaRegistro: { gte: todayStart, lt: tomorrowStart } }, _sum: { monto: true } }),
    prisma.pago.aggregate({ where: { fechaRegistro: { gte: monthStart } }, _sum: { monto: true } }),
    prisma.pago.groupBy({ by: ['metodoPago'], where: { fechaRegistro: { gte: todayStart, lt: tomorrowStart } }, _sum: { monto: true } }),
    prisma.pago.groupBy({ by: ['metodoPago'], where: { fechaRegistro: { gte: monthStart } }, _sum: { monto: true } }),
    prisma.$queryRaw<Array<{ pagadas: bigint; pendientes: bigint; saldo: Prisma.Decimal | null }>>`
      SELECT COUNT(*) FILTER (WHERE COALESCE(p.total_pagado, 0) >= v."total") AS pagadas,
             COUNT(*) FILTER (WHERE COALESCE(p.total_pagado, 0) < v."total") AS pendientes,
             COALESCE(SUM(v."total" - COALESCE(p.total_pagado, 0)), 0) AS saldo
      FROM "Venta" v
      LEFT JOIN (SELECT "ventaId", SUM("monto") AS total_pagado FROM "Pago" GROUP BY "ventaId") p
        ON p."ventaId" = v."id"
      WHERE v."estado" = 'CONFIRMADA'
    `,
  ])
  const mapMethods = (rows: typeof todayByMethod) => Object.fromEntries(
    (['EFECTIVO', 'TARJETA_DEBITO', 'TARJETA_CREDITO', 'TRANSFERENCIA_BANCARIA'] as const).map((method) => [
      method,
      (rows.find((row) => row.metodoPago === method)?._sum.monto ?? new Prisma.Decimal(0)).toFixed(2),
    ]),
  )
  return {
    totalCobrado: (all._sum.monto ?? new Prisma.Decimal(0)).toFixed(2),
    cobrosHoy: (today._sum.monto ?? new Prisma.Decimal(0)).toFixed(2),
    cobrosMes: (currentMonth._sum.monto ?? new Prisma.Decimal(0)).toFixed(2),
    pagosPorMetodoHoy: mapMethods(todayByMethod),
    pagosPorMetodoMes: mapMethods(monthByMethod),
    ventasPagadas: Number(paidCounts[0]?.pagadas ?? 0),
    ventasPendientesPago: Number(paidCounts[0]?.pendientes ?? 0),
    saldoPendiente: (paidCounts[0]?.saldo ?? new Prisma.Decimal(0)).toFixed(2),
    moneda: 'HNL' as const,
  }
}
