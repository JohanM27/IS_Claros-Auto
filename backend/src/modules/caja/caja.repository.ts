import { createHash, randomUUID } from 'node:crypto'
import { prisma } from '../../config/database.js'
import { Prisma } from '../../generated/prisma/client.js'
import type { EmployeeIdentity } from '../auth/auth.types.js'
import { HttpError } from '../../utils/httpError.js'
import { calcularFondoPorDenominaciones, denominacionesEfectivo, type AbrirCajaInput, type RegistrarEgresoCajaInput } from './caja.validation.js'

const cashboxCode = 'CAJA-PRINCIPAL'

function money(value: { toFixed: (places: number) => string } | null | undefined) {
  return value?.toFixed(2) ?? '0.00'
}

async function resumenMovimientos(sesionCajaId: string) {
  const groups = await prisma.movimientoCaja.groupBy({
    by: ['tipoMovimiento'],
    where: { sesionCajaId },
    _sum: { monto: true },
    _count: { _all: true },
  })
  const ingresos = groups.find((group) => group.tipoMovimiento === 'INGRESO')
  const egresos = groups.find((group) => group.tipoMovimiento === 'EGRESO')
  const fondo = (await prisma.sesionCaja.findUniqueOrThrow({ where: { id: sesionCajaId }, select: { fondoInicial: true } })).fondoInicial
  const totalIngresos = ingresos?._sum.monto
  const totalEgresos = egresos?._sum.monto
  return {
    fondoInicial: money(fondo),
    ingresos: money(totalIngresos),
    egresos: money(totalEgresos),
    saldoEsperado: fondo.plus(totalIngresos ?? 0).minus(totalEgresos ?? 0).toFixed(2),
    cantidadIngresos: ingresos?._count._all ?? 0,
    cantidadEgresos: egresos?._count._all ?? 0,
  }
}

async function obtenerCajaPrincipal() {
  const cashbox = await prisma.caja.findUnique({ where: { codigo: cashboxCode } })
  if (!cashbox) throw new HttpError(503, 'CASHBOX_NOT_CONFIGURED', 'La caja principal no está configurada.')
  return cashbox
}

const sessionInclude = {
  caja: { select: { id: true, codigo: true, nombre: true, activo: true } },
  usuarioApertura: { select: { userId: true, displayName: true } },
  usuarioCierre: { select: { userId: true, displayName: true } },
  usuarioAutorizacionCierre: { select: { userId: true, displayName: true } },
} as const

type SessionRecord = Prisma.SesionCajaGetPayload<{ include: typeof sessionInclude }>

async function serializeSession(session: SessionRecord) {
  const movementTotals = await resumenMovimientos(session.id)
  return {
    id: session.id,
    numeroSesion: session.numeroSesion,
    estado: session.estado,
    caja: session.caja,
    usuarioApertura: session.usuarioApertura,
    usuarioCierre: session.usuarioCierre,
    usuarioAutorizacionCierre: session.usuarioAutorizacionCierre,
    fechaApertura: session.fechaApertura.toISOString(),
    fechaCierre: session.fechaCierre?.toISOString() ?? null,
    observacionesApertura: session.observacionesApertura,
    observacionesCierre: session.observacionesCierre,
    ...movementTotals,
    saldoEsperadoCierre: money(session.saldoEsperadoCierre),
    efectivoContadoCierre: money(session.efectivoContadoCierre),
    diferenciaCierre: money(session.diferenciaCierre),
  }
}

export async function consultarSesionActiva() {
  const cashbox = await obtenerCajaPrincipal()
  const session = await prisma.sesionCaja.findFirst({ where: { cajaId: cashbox.id, estado: 'ABIERTA' }, include: sessionInclude })
  return session ? serializeSession(session) : null
}

export async function consultarEstadoCaja() {
  const cashbox = await obtenerCajaPrincipal()
  const activeSession = await prisma.sesionCaja.findFirst({ where: { cajaId: cashbox.id, estado: 'ABIERTA' }, include: sessionInclude })
  return {
    caja: { id: cashbox.id, codigo: cashbox.codigo, nombre: cashbox.nombre, activa: cashbox.activo },
    estado: activeSession ? 'ABIERTA' : 'CERRADA',
    sesionActiva: activeSession ? await serializeSession(activeSession) : null,
  }
}

export async function consultarResumenCaja() {
  const state = await consultarEstadoCaja()
  return {
    ...state,
    resumen: state.sesionActiva ? {
      numeroSesion: state.sesionActiva.numeroSesion,
      responsable: state.sesionActiva.usuarioApertura.displayName ?? 'Empleado',
      fechaApertura: state.sesionActiva.fechaApertura,
      fondoInicial: state.sesionActiva.fondoInicial,
      ingresos: state.sesionActiva.ingresos,
      egresos: state.sesionActiva.egresos,
      saldoEsperado: state.sesionActiva.saldoEsperado,
    } : { fondoInicial: '0.00', ingresos: '0.00', egresos: '0.00', saldoEsperado: '0.00' },
  }
}

export async function listarSesionesCaja(employee: EmployeeIdentity, page: number, pageSize: number) {
  const where = employee.role === 'ADMINISTRADOR' ? {} : { usuarioAperturaId: employee.userId }
  const [total, rows] = await Promise.all([
    prisma.sesionCaja.count({ where }),
    prisma.sesionCaja.findMany({ where, skip: (page - 1) * pageSize, take: pageSize, orderBy: [{ fechaApertura: 'desc' }, { id: 'desc' }], include: sessionInclude }),
  ])
  const data = await Promise.all(rows.map(serializeSession))
  return { data, pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) } }
}

export async function consultarSesionCaja(id: string, employee: EmployeeIdentity) {
  const session = await prisma.sesionCaja.findFirst({
    where: { id, ...(employee.role === 'ADMINISTRADOR' ? {} : { usuarioAperturaId: employee.userId }) },
    include: { ...sessionInclude, movimientos: { orderBy: [{ fechaRegistro: 'asc' }, { id: 'asc' }], take: 100, include: { usuarioRegistro: { select: { userId: true, displayName: true } } } } },
  })
  return session ? { ...await serializeSession(session), movimientos: session.movimientos.map((movement) => ({
    id: movement.id, tipoMovimiento: movement.tipoMovimiento, concepto: movement.concepto, monto: movement.monto.toFixed(2), moneda: movement.moneda.trim(),
    referencia: movement.referencia, observaciones: movement.observaciones, fechaRegistro: movement.fechaRegistro.toISOString(), usuarioRegistro: movement.usuarioRegistro,
  })) } : null
}

function hashApertura(employee: EmployeeIdentity, cajaId: string, input: AbrirCajaInput) {
  const request = input.modo === 'DIRECTO'
    ? { modo: input.modo, fondoInicial: new Prisma.Decimal(input.fondoInicial).toFixed(2) }
    : { modo: input.modo, conteo: [...input.conteo].sort((a, b) => a.denominacion.localeCompare(b.denominacion)) }
  return createHash('sha256').update(JSON.stringify({ userId: employee.userId, cajaId, ...request, observacionesApertura: input.observacionesApertura?.trim() || null })).digest('hex')
}

async function abrirSesionCaja(employee: EmployeeIdentity, input: AbrirCajaInput) {
  const cashbox = await obtenerCajaPrincipal()
  const requestHash = hashApertura(employee, cashbox.id, input)
  const fondo = input.modo === 'DIRECTO' ? input.fondoInicial : calcularFondoPorDenominaciones(input.conteo)

  try {
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Caja" WHERE "id" = ${cashbox.id}::uuid FOR UPDATE`
      const prior = await tx.sesionCaja.findUnique({ where: { claveIdempotencia: input.claveIdempotencia }, select: { id: true, usuarioAperturaId: true, huellaSolicitud: true } })
      if (prior) {
        if (prior.usuarioAperturaId !== employee.userId || prior.huellaSolicitud !== requestHash)
          throw new HttpError(409, 'IDEMPOTENCY_KEY_REUSED', 'La clave de apertura ya se usó con otra solicitud.')
        return { id: prior.id, duplicate: true }
      }
      const lockedCashbox = await tx.caja.findUnique({ where: { id: cashbox.id }, select: { activo: true } })
      if (!lockedCashbox?.activo) throw new HttpError(409, 'CASHBOX_INACTIVE', 'La caja principal está desactivada.')
      const active = await tx.sesionCaja.findFirst({ where: { cajaId: cashbox.id, estado: 'ABIERTA' }, select: { id: true } })
      if (active) throw new HttpError(409, 'CASH_SESSION_ALREADY_OPEN', 'Ya existe una sesión abierta para la caja principal.')
      const sequence = await tx.$queryRaw<Array<{ value: bigint }>>`SELECT nextval('"SesionCaja_numeroSesion_seq"') AS value`
      const numeroSesion = `CAJ-${sequence[0]!.value.toString().padStart(6, '0')}`
      const id = randomUUID()
      await tx.sesionCaja.create({
        data: {
          id,
          cajaId: cashbox.id,
          numeroSesion,
          usuarioAperturaId: employee.userId,
          fondoInicial: new Prisma.Decimal(fondo),
          estado: 'ABIERTA',
          claveIdempotencia: input.claveIdempotencia,
          huellaSolicitud: requestHash,
          observacionesApertura: input.observacionesApertura?.trim() || null,
        },
      })
      if (input.modo === 'DENOMINACIONES') {
        await tx.conteoEfectivo.createMany({
          data: input.conteo.map((item) => ({
            sesionCajaId: id,
            tipoConteo: 'APERTURA',
            tipoDenominacion: item.tipoDenominacion,
            denominacion: new Prisma.Decimal(item.denominacion),
            cantidad: item.cantidad,
            subtotal: new Prisma.Decimal(item.denominacion).mul(item.cantidad),
          })),
        })
      }
      return { id, duplicate: false }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })
    const session = await prisma.sesionCaja.findUnique({ where: { id: result.id }, include: sessionInclude })
    if (!session) throw new HttpError(500, 'CASH_SESSION_RESULT_MISSING', 'No se pudo recuperar la apertura confirmada.')
    return { duplicate: result.duplicate, sesion: await serializeSession(session) }
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === 'P2002' || error.code === 'P2034')) {
      const repeated = await prisma.sesionCaja.findUnique({ where: { claveIdempotencia: input.claveIdempotencia }, include: sessionInclude })
      if (repeated) {
        if (repeated.usuarioAperturaId !== employee.userId || repeated.huellaSolicitud !== requestHash)
          throw new HttpError(409, 'IDEMPOTENCY_KEY_REUSED', 'La clave de apertura ya se usó con otra solicitud.')
        return { duplicate: true, sesion: await serializeSession(repeated) }
      }
      const active = await prisma.sesionCaja.findFirst({ where: { cajaId: cashbox.id, estado: 'ABIERTA' }, select: { id: true } })
      if (active) throw new HttpError(409, 'CASH_SESSION_ALREADY_OPEN', 'Ya existe una sesión abierta para la caja principal.')
      if (error.code === 'P2034') throw new HttpError(409, 'CASH_OPENING_CONFLICT', 'Otra operación modificó la caja. Intenta de nuevo.')
    }
    throw error
  }
}

function normalizarEgreso(input: RegistrarEgresoCajaInput) {
  return {
    concepto: input.concepto,
    monto: new Prisma.Decimal(input.monto).toFixed(2),
    motivo: input.motivo.trim(),
    referencia: input.referencia?.trim() || null,
    observaciones: input.observaciones?.trim() || null,
  }
}

function serializarMovimiento(movement: Prisma.MovimientoCajaGetPayload<object>) {
  return {
    id: movement.id,
    sesionCajaId: movement.sesionCajaId,
    tipoMovimiento: movement.tipoMovimiento,
    concepto: movement.concepto,
    monto: movement.monto.toFixed(2),
    moneda: movement.moneda.trim(),
    referencia: movement.referencia,
    observaciones: movement.observaciones,
    fechaRegistro: movement.fechaRegistro.toISOString(),
    usuarioRegistroId: movement.usuarioRegistroId,
  }
}

async function registrarEgresoCaja(employee: EmployeeIdentity, input: RegistrarEgresoCajaInput) {
  const normalized = normalizarEgreso(input)
  const requestHash = createHash('sha256').update(JSON.stringify({ userId: employee.userId, ...normalized })).digest('hex')
  const replayMovement = (movement: Prisma.MovimientoCajaGetPayload<object>) => {
    if (movement.usuarioRegistroId !== employee.userId || movement.huellaSolicitud !== requestHash)
      throw new HttpError(409, 'IDEMPOTENCY_KEY_REUSED', 'La clave ya se usó con otra solicitud.')
    return serializarMovimiento(movement)
  }
  try {
    const result = await prisma.$transaction(async (tx) => {
      const prior = await tx.movimientoCaja.findUnique({ where: { claveIdempotencia: input.claveIdempotencia } })
      if (prior) return { duplicate: true, movimiento: replayMovement(prior) }
      const rows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT s."id" FROM "SesionCaja" s
        INNER JOIN "Caja" c ON c."id" = s."cajaId"
        WHERE c."codigo" = 'CAJA-PRINCIPAL' AND c."activo" = true AND s."estado" = 'ABIERTA'
        FOR UPDATE OF s
      `
      const sessionId = rows[0]?.id
      if (!sessionId) throw new HttpError(409, 'CASH_SESSION_REQUIRED', 'Abre la caja principal antes de registrar una salida de efectivo.')
      const session = await tx.sesionCaja.findUnique({ where: { id: sessionId }, select: { fondoInicial: true } })
      if (!session) throw new HttpError(409, 'CASH_SESSION_REQUIRED', 'No hay una sesión de caja disponible.')
      const totals = await tx.movimientoCaja.groupBy({ by: ['tipoMovimiento'], where: { sesionCajaId: sessionId }, _sum: { monto: true } })
      const ingresos = totals.find((item) => item.tipoMovimiento === 'INGRESO')?._sum.monto ?? new Prisma.Decimal(0)
      const egresos = totals.find((item) => item.tipoMovimiento === 'EGRESO')?._sum.monto ?? new Prisma.Decimal(0)
      const disponible = session.fondoInicial.plus(ingresos).minus(egresos)
      const requested = new Prisma.Decimal(normalized.monto)
      if (requested.greaterThan(disponible))
        throw new HttpError(409, 'CASH_BALANCE_INSUFFICIENT', 'El egreso supera el efectivo disponible.', { saldoDisponible: disponible.toFixed(2) })
      const movement = await tx.movimientoCaja.create({ data: {
        id: randomUUID(), sesionCajaId: sessionId, tipoMovimiento: 'EGRESO', concepto: normalized.concepto,
        monto: requested, moneda: 'HNL', referencia: normalized.referencia, observaciones: `${normalized.motivo}${normalized.observaciones ? ` · ${normalized.observaciones}` : ''}`,
        usuarioRegistroId: employee.userId, claveIdempotencia: input.claveIdempotencia, huellaSolicitud: requestHash,
      } })
      return { duplicate: false, movimiento: serializarMovimiento(movement) }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })
    return result
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === 'P2002' || error.code === 'P2034')) {
      const prior = await prisma.movimientoCaja.findUnique({ where: { claveIdempotencia: input.claveIdempotencia } })
      if (prior) return { duplicate: true, movimiento: replayMovement(prior) }
      if (error.code === 'P2034') throw new HttpError(409, 'CASH_MOVEMENT_CONFLICT', 'Otra operación modificó el saldo de caja. Actualiza e intenta de nuevo.')
    }
    throw error
  }
}

export const cajaRepository = { consultarSesionActiva, consultarEstadoCaja, consultarResumenCaja, listarSesionesCaja, consultarSesionCaja, abrirSesionCaja, listarDenominaciones: () => denominacionesEfectivo, registrarEgresoCaja }
