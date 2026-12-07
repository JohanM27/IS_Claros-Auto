import { createHash, randomUUID } from 'node:crypto'
import { prisma } from '../../config/database.js'
import { Prisma } from '../../generated/prisma/client.js'
import type { EmployeeIdentity } from '../auth/auth.types.js'
import { HttpError } from '../../utils/httpError.js'
import { cerrarSesionCaja, consultarCierreSesion } from './caja.cierre.js'
import { calcularFondoPorDenominaciones, denominacionesEfectivo, type AbrirCajaInput, type RegistrarArqueoCajaInput, type RegistrarEgresoCajaInput } from './caja.validation.js'

const cashboxCode = 'CAJA-PRINCIPAL'

function money(value: { toFixed: (places: number) => string } | null | undefined) {
  return value?.toFixed(2) ?? '0.00'
}

async function cargarResumenesMovimientos(sesionCajaIds: string[]) {
  return prisma.movimientoCaja.groupBy({
    by: ['sesionCajaId', 'tipoMovimiento'],
    where: { sesionCajaId: { in: sesionCajaIds } },
    _sum: { monto: true },
    _count: { _all: true },
  })
}

type GrupoMovimiento = Awaited<ReturnType<typeof cargarResumenesMovimientos>>[number]

function resumenMovimientos(groups: GrupoMovimiento[], fondo: Prisma.Decimal) {
  const ingresos = groups.find((group) => group.tipoMovimiento === 'INGRESO')
  const egresos = groups.find((group) => group.tipoMovimiento === 'EGRESO')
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

async function obtenerMovimientosSnapshot(sesionCajaId: string, transaction: Prisma.TransactionClient | typeof prisma = prisma) {
  const movements = await transaction.movimientoCaja.findMany({
    where: { sesionCajaId },
    orderBy: [{ id: 'asc' }],
    select: { id: true, tipoMovimiento: true, concepto: true, monto: true, fechaRegistro: true },
  })
  const versionMovimientos = createHash('sha256').update(JSON.stringify(movements.map((movement) => ({
    id: movement.id,
    tipo: movement.tipoMovimiento,
    concepto: movement.concepto,
    monto: movement.monto.toFixed(2),
    fecha: movement.fechaRegistro.toISOString(),
  })))).digest('hex')
  return { movements, versionMovimientos }
}

function resumirSnapshot(movements: Awaited<ReturnType<typeof obtenerMovimientosSnapshot>>['movements'], fondoInicial: Prisma.Decimal) {
  const totalIngresos = movements.filter((movement) => movement.tipoMovimiento === 'INGRESO').reduce((sum, movement) => sum.plus(movement.monto), new Prisma.Decimal(0))
  const totalEgresos = movements.filter((movement) => movement.tipoMovimiento === 'EGRESO').reduce((sum, movement) => sum.plus(movement.monto), new Prisma.Decimal(0))
  const saldoEsperado = fondoInicial.plus(totalIngresos).minus(totalEgresos)
  return { totalIngresos, totalEgresos, saldoEsperado }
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

const arqueoInclude = {
  sesionCaja: { select: { id: true, numeroSesion: true } },
  usuarioRegistro: { select: { userId: true, displayName: true } },
  conteosEfectivo: { orderBy: [{ denominacion: 'desc' as const }] },
} satisfies Prisma.ArqueoCajaInclude
type ArqueoRecord = Prisma.ArqueoCajaGetPayload<{ include: typeof arqueoInclude }>

function serializarArqueo(arqueo: ArqueoRecord) {
  return {
    id: arqueo.id,
    sesionCajaId: arqueo.sesionCajaId,
    sesion: arqueo.sesionCaja,
    numeroArqueo: arqueo.numeroArqueo,
    usuarioRegistro: arqueo.usuarioRegistro,
    fondoInicial: arqueo.fondoInicial.toFixed(2),
    totalIngresos: arqueo.totalIngresos.toFixed(2),
    totalEgresos: arqueo.totalEgresos.toFixed(2),
    saldoEsperado: arqueo.saldoEsperado.toFixed(2),
    efectivoContado: arqueo.efectivoContado.toFixed(2),
    diferencia: arqueo.diferencia.toFixed(2),
    resultado: arqueo.resultado,
    observaciones: arqueo.observaciones,
    versionMovimientos: arqueo.versionMovimientos.trim(),
    cantidadMovimientos: arqueo.cantidadMovimientos,
    conteo: arqueo.conteosEfectivo.map((item) => ({ tipoDenominacion: item.tipoDenominacion, denominacion: item.denominacion.toFixed(2), cantidad: item.cantidad, subtotal: item.subtotal.toFixed(2) })),
    fechaRegistro: arqueo.fechaRegistro.toISOString(),
  }
}

async function serializeSession(session: SessionRecord, groups?: GrupoMovimiento[]) {
  const movementTotals = resumenMovimientos(groups ?? await cargarResumenesMovimientos([session.id]), session.fondoInicial)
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

export type CajaHistorialFiltros = {
  desde?: Date; hasta?: Date; numeroSesion?: string; usuarioId?: string; estado?: 'ABIERTA' | 'CERRADA'
  tipoMovimiento?: 'INGRESO' | 'EGRESO'; concepto?: 'COBRO_VENTA' | 'COBRO_ABONO' | 'RETIRO_EFECTIVO' | 'DEPOSITO_BANCARIO' | 'EGRESO_OPERATIVO'
  ventaId?: string; operacionCobroId?: string; referencia?: string; resultado?: 'FALTANTE' | 'SOBRANTE'
  orden?: 'reciente' | 'antiguo'
}

function whereSesionHistorial(employee: EmployeeIdentity, filters: CajaHistorialFiltros = {}): Prisma.SesionCajaWhereInput {
  return {
    ...(employee.role === 'ADMINISTRADOR' ? (filters.usuarioId ? { usuarioAperturaId: filters.usuarioId } : {}) : { usuarioAperturaId: employee.userId }),
    ...(filters.estado ? { estado: filters.estado } : {}),
    ...(filters.numeroSesion ? { numeroSesion: { contains: filters.numeroSesion, mode: 'insensitive' } } : {}),
    ...(filters.desde || filters.hasta ? { fechaApertura: { ...(filters.desde ? { gte: filters.desde } : {}), ...(filters.hasta ? { lte: filters.hasta } : {}) } } : {}),
  }
}

export async function listarSesionesCaja(employee: EmployeeIdentity, page: number, pageSize: number, filters: CajaHistorialFiltros = {}) {
  const where = whereSesionHistorial(employee, filters)
  const [total, rows] = await Promise.all([
    prisma.sesionCaja.count({ where }),
    prisma.sesionCaja.findMany({ where, skip: (page - 1) * pageSize, take: pageSize, orderBy: [{ fechaApertura: filters.orden === 'antiguo' ? 'asc' : 'desc' }, { id: 'desc' }], include: sessionInclude }),
  ])
  const groups = rows.length ? await cargarResumenesMovimientos(rows.map((row) => row.id)) : []
  const groupsBySession = new Map<string, GrupoMovimiento[]>()
  for (const group of groups) {
    const sessionGroups = groupsBySession.get(group.sesionCajaId) ?? []
    sessionGroups.push(group)
    groupsBySession.set(group.sesionCajaId, sessionGroups)
  }
  const data = await Promise.all(rows.map((row) => serializeSession(row, groupsBySession.get(row.id) ?? [])))
  return { data, pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) } }
}

export async function consultarSesionCaja(id: string, employee: EmployeeIdentity) {
  const session = await prisma.sesionCaja.findFirst({
    where: { id, ...(employee.role === 'ADMINISTRADOR' ? {} : { usuarioAperturaId: employee.userId }) },
    include: {
      ...sessionInclude,
      movimientos: { orderBy: [{ fechaRegistro: 'asc' }, { id: 'asc' }], take: 100, include: { usuarioRegistro: { select: { userId: true, displayName: true } }, venta: { select: { id: true, numeroVenta: true } }, operacionCobro: { select: { id: true, numeroCobro: true } } } },
      conteosEfectivo: { orderBy: [{ fechaRegistro: 'asc' }, { denominacion: 'desc' }] },
      arqueos: { orderBy: [{ fechaRegistro: 'asc' }, { id: 'asc' }], include: arqueoInclude },
    },
  })
  return session ? { ...await serializeSession(session), movimientos: session.movimientos.map((movement) => ({
    id: movement.id, tipoMovimiento: movement.tipoMovimiento, concepto: movement.concepto, monto: movement.monto.toFixed(2), moneda: movement.moneda.trim(),
    referencia: movement.referencia, observaciones: movement.observaciones, fechaRegistro: movement.fechaRegistro.toISOString(), usuarioRegistro: movement.usuarioRegistro,
    venta: movement.venta, operacionCobro: movement.operacionCobro, saldoAnterior: null, saldoPosterior: null,
  })), conteosEfectivo: session.conteosEfectivo.map((item) => ({ tipoConteo: item.tipoConteo, tipoDenominacion: item.tipoDenominacion, denominacion: item.denominacion.toFixed(2), cantidad: item.cantidad, subtotal: item.subtotal.toFixed(2), fechaRegistro: item.fechaRegistro.toISOString() })), arqueos: session.arqueos.map(serializarArqueo) } : null
}

export async function listarMovimientosCaja(employee: EmployeeIdentity, page: number, pageSize: number, filters: CajaHistorialFiltros = {}) {
  const where: Prisma.MovimientoCajaWhereInput = {
    ...(employee.role === 'ADMINISTRADOR' ? {} : { sesionCaja: { usuarioAperturaId: employee.userId } }),
    ...(filters.usuarioId ? { usuarioRegistroId: filters.usuarioId } : {}),
    ...(filters.tipoMovimiento ? { tipoMovimiento: filters.tipoMovimiento } : {}),
    ...(filters.concepto ? { concepto: filters.concepto } : {}),
    ...(filters.ventaId ? { ventaId: filters.ventaId } : {}),
    ...(filters.operacionCobroId ? { operacionCobroId: filters.operacionCobroId } : {}),
    ...(filters.referencia ? { OR: [{ referencia: { contains: filters.referencia, mode: 'insensitive' } }, { observaciones: { contains: filters.referencia, mode: 'insensitive' } }] } : {}),
    ...(filters.desde || filters.hasta ? { fechaRegistro: { ...(filters.desde ? { gte: filters.desde } : {}), ...(filters.hasta ? { lte: filters.hasta } : {}) } } : {}),
    AND: [{ sesionCaja: {
      ...(employee.role === 'ADMINISTRADOR' ? {} : { usuarioAperturaId: employee.userId }),
      ...(filters.numeroSesion ? { numeroSesion: { contains: filters.numeroSesion, mode: 'insensitive' } } : {}),
      ...(filters.estado ? { estado: filters.estado } : {}),
    } }],
  }
  const [total, rows] = await Promise.all([
    prisma.movimientoCaja.count({ where }),
    prisma.movimientoCaja.findMany({
      where, skip: (page - 1) * pageSize, take: pageSize,
      orderBy: [{ fechaRegistro: filters.orden === 'antiguo' ? 'asc' : 'desc' }, { id: filters.orden === 'antiguo' ? 'asc' : 'desc' }],
      include: { sesionCaja: { select: { id: true, numeroSesion: true, estado: true } }, usuarioRegistro: { select: { userId: true, displayName: true } }, venta: { select: { id: true, numeroVenta: true } }, operacionCobro: { select: { id: true, numeroCobro: true } } },
    }),
  ])
  return { data: rows.map((movement) => ({
    id: movement.id, sesionCajaId: movement.sesionCajaId, sesion: movement.sesionCaja,
    tipoMovimiento: movement.tipoMovimiento, concepto: movement.concepto, monto: movement.monto.toFixed(2), moneda: movement.moneda.trim(),
    fechaRegistro: movement.fechaRegistro.toISOString(), referencia: movement.referencia, observaciones: movement.observaciones,
    venta: movement.venta, operacionCobro: movement.operacionCobro, usuarioRegistro: movement.usuarioRegistro,
    saldoAnterior: null, saldoPosterior: null,
  })), pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) } }
}

export async function listarDiferenciasCaja(employee: EmployeeIdentity, page: number, pageSize: number, filters: CajaHistorialFiltros = {}) {
  const sessionWhere = { ...whereSesionHistorial(employee, filters), estado: 'CERRADA' as const, diferenciaCierre: { not: 0 } }
  const arqueoWhere: Prisma.ArqueoCajaWhereInput = {
    resultado: filters.resultado,
    ...(employee.role === 'ADMINISTRADOR' ? {} : { sesionCaja: { usuarioAperturaId: employee.userId } }),
    ...(filters.usuarioId ? { usuarioRegistroId: filters.usuarioId } : {}),
    ...(filters.numeroSesion ? { sesionCaja: { ...(employee.role === 'ADMINISTRADOR' ? {} : { usuarioAperturaId: employee.userId }), numeroSesion: { contains: filters.numeroSesion, mode: 'insensitive' } } } : {}),
    ...(filters.desde || filters.hasta ? { fechaRegistro: { ...(filters.desde ? { gte: filters.desde } : {}), ...(filters.hasta ? { lte: filters.hasta } : {}) } } : {}),
  }
  const [sessions, counts] = await Promise.all([
    prisma.sesionCaja.findMany({ where: sessionWhere, take: 1000, orderBy: [{ fechaCierre: 'desc' }, { id: 'desc' }], include: { ...sessionInclude, conteosEfectivo: false } }),
    prisma.arqueoCaja.findMany({ where: arqueoWhere, take: 1000, orderBy: [{ fechaRegistro: 'desc' }, { id: 'desc' }], include: arqueoInclude }),
  ])
  const records = [
    ...sessions.map((item) => ({ tipo: 'CIERRE' as const, fecha: item.fechaCierre!.toISOString(), sesion: item.numeroSesion, sesionCajaId: item.id, responsable: item.usuarioApertura.displayName, usuarioRegistro: item.usuarioCierre?.displayName ?? null, autorizadoPor: item.usuarioAutorizacionCierre?.displayName ?? null, saldoEsperado: item.saldoEsperadoCierre!.toFixed(2), efectivoContado: item.efectivoContadoCierre!.toFixed(2), diferencia: item.diferenciaCierre!.toFixed(2), resultado: item.diferenciaCierre!.lessThan(0) ? 'FALTANTE' as const : 'SOBRANTE' as const, observaciones: item.observacionesCierre })),
    ...counts.map((item) => ({ tipo: 'ARQUEO' as const, fecha: item.fechaRegistro.toISOString(), sesion: item.sesionCaja.numeroSesion, sesionCajaId: item.sesionCajaId, responsable: item.usuarioRegistro.displayName, usuarioRegistro: item.usuarioRegistro.displayName, autorizadoPor: null, saldoEsperado: item.saldoEsperado.toFixed(2), efectivoContado: item.efectivoContado.toFixed(2), diferencia: item.diferencia.toFixed(2), resultado: item.resultado, observaciones: item.observaciones })),
  ].filter((item) => !filters.resultado || item.resultado === filters.resultado).sort((a, b) => (filters.orden === 'antiguo' ? a.fecha.localeCompare(b.fecha) : b.fecha.localeCompare(a.fecha)) || a.sesion.localeCompare(b.sesion))
  const total = records.length
  const data = records.slice((page - 1) * pageSize, page * pageSize)
  return { data, pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) }, truncado: sessions.length === 1000 || counts.length === 1000 }
}

export async function consultarIntegridadCaja(employee: EmployeeIdentity) {
  if (employee.role !== 'ADMINISTRADOR') throw new HttpError(403, 'CASH_INTEGRITY_ADMIN_REQUIRED', 'La auditoría de integridad está reservada a administración.')
  const fechaActivacionEfectivo = new Date('2026-12-14T00:00:00.000Z')
  const [missingPayments, cashWithoutPayment, sessions, openSessions, postClose, duplicatePayments, duplicateNumbers] = await Promise.all([
    prisma.pago.findMany({ where: { metodoPago: 'EFECTIVO', fechaRegistro: { gte: fechaActivacionEfectivo }, movimientoCaja: null }, take: 100, orderBy: [{ fechaRegistro: 'asc' }, { id: 'asc' }], include: { venta: { select: { numeroVenta: true } } } }),
    prisma.movimientoCaja.findMany({ where: { concepto: { in: ['COBRO_VENTA', 'COBRO_ABONO'] }, pagoId: null }, take: 100, orderBy: [{ fechaRegistro: 'asc' }, { id: 'asc' }], select: { id: true, sesionCajaId: true, monto: true, fechaRegistro: true } }),
    prisma.sesionCaja.findMany({ take: 1000, orderBy: [{ fechaApertura: 'desc' }, { id: 'desc' }], select: { id: true, numeroSesion: true, estado: true, fondoInicial: true, saldoEsperadoCierre: true } }),
    prisma.sesionCaja.findMany({ where: { estado: 'ABIERTA' }, take: 1000, select: { id: true, cajaId: true, numeroSesion: true } }),
    prisma.$queryRaw<Array<{ numeroSesion: string; movimientoId: string; fechaMovimiento: Date }>>(Prisma.sql`SELECT s."numeroSesion", m."id" AS "movimientoId", m."fechaRegistro" AS "fechaMovimiento" FROM "SesionCaja" s JOIN "MovimientoCaja" m ON m."sesionCajaId" = s."id" WHERE s."estado" = 'CERRADA' AND m."fechaRegistro" > s."fechaCierre" ORDER BY m."fechaRegistro" DESC LIMIT 100`),
    prisma.$queryRaw<Array<{ pagoId: string; cantidad: bigint }>>(Prisma.sql`SELECT "pagoId", COUNT(*) AS "cantidad" FROM "MovimientoCaja" WHERE "pagoId" IS NOT NULL GROUP BY "pagoId" HAVING COUNT(*) > 1 LIMIT 100`),
    prisma.$queryRaw<Array<{ numeroSesion: string; cantidad: bigint }>>(Prisma.sql`SELECT "numeroSesion", COUNT(*) AS "cantidad" FROM "SesionCaja" GROUP BY "numeroSesion" HAVING COUNT(*) > 1 LIMIT 100`),
  ])
  const bySession = new Map<string, { ingresos: Prisma.Decimal; egresos: Prisma.Decimal }>()
  const grouped = await prisma.movimientoCaja.groupBy({ by: ['sesionCajaId', 'tipoMovimiento'], where: { sesionCajaId: { in: sessions.map((item) => item.id) } }, _sum: { monto: true } })
  for (const group of grouped) {
    const totals = bySession.get(group.sesionCajaId) ?? { ingresos: new Prisma.Decimal(0), egresos: new Prisma.Decimal(0) }
    if (group.tipoMovimiento === 'INGRESO') totals.ingresos = group._sum.monto ?? new Prisma.Decimal(0)
    else totals.egresos = group._sum.monto ?? new Prisma.Decimal(0)
    bySession.set(group.sesionCajaId, totals)
  }
  const inconsistent = sessions.flatMap((item) => {
    if (item.estado !== 'CERRADA') return []
    const totals = bySession.get(item.id) ?? { ingresos: new Prisma.Decimal(0), egresos: new Prisma.Decimal(0) }
    const calculated = item.fondoInicial.plus(totals.ingresos).minus(totals.egresos)
    return calculated.equals(item.saldoEsperadoCierre ?? -1) ? [] : [{ sesion: item.numeroSesion, guardado: item.saldoEsperadoCierre?.toFixed(2) ?? null, reconstruido: calculated.toFixed(2) }]
  })
  const openByCashbox = new Map<string, string[]>()
  for (const item of openSessions) openByCashbox.set(item.cajaId, [...(openByCashbox.get(item.cajaId) ?? []), item.numeroSesion])
  const duplicateOpenSessions = [...openByCashbox].filter(([, ids]) => ids.length > 1)
  return {
    fechaInicioControlEfectivo: fechaActivacionEfectivo.toISOString(), limiteSesionesRevisadas: sessions.length,
    inconsistencias: [
      ...missingPayments.map((item) => ({ tipo: 'PAGO_EFECTIVO_SIN_MOVIMIENTO', id: item.id, referencia: item.venta.numeroVenta, fecha: item.fechaRegistro.toISOString(), monto: item.monto.toFixed(2) })),
      ...cashWithoutPayment.map((item) => ({ tipo: 'MOVIMIENTO_DE_COBRO_SIN_PAGO', id: item.id, referencia: item.sesionCajaId, fecha: item.fechaRegistro.toISOString(), monto: item.monto.toFixed(2) })),
      ...duplicateOpenSessions.map(([id, ids]) => ({ tipo: 'SESIONES_ABIERTAS_DUPLICADAS', id, detalle: ids.join(', ') })),
      ...postClose.map((item) => ({ tipo: 'MOVIMIENTO_POSTERIOR_AL_CIERRE', id: item.movimientoId, referencia: item.numeroSesion, fecha: item.fechaMovimiento.toISOString() })),
      ...duplicatePayments.map((item) => ({ tipo: 'MOVIMIENTO_DE_PAGO_DUPLICADO', id: item.pagoId, cantidad: Number(item.cantidad) })),
      ...duplicateNumbers.map((item) => ({ tipo: 'NUMERO_SESION_DUPLICADO', id: item.numeroSesion, cantidad: Number(item.cantidad) })),
      ...inconsistent.map((item) => ({ tipo: 'SALDO_CIERRE_INCONSISTENTE', referencia: item.sesion, guardado: item.guardado, reconstruido: item.reconstruido })),
    ],
  }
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
      await tx.sesionCaja.update({ where: { id: sessionId }, data: { fechaActualizacion: new Date() } })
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

function normalizarArqueo(input: RegistrarArqueoCajaInput) {
  return input.modo === 'DIRECTO'
    ? { modo: input.modo, efectivoContado: new Prisma.Decimal(input.efectivoContado).toFixed(2) }
    : { modo: input.modo, conteo: [...input.conteo].sort((a, b) => a.denominacion.localeCompare(b.denominacion)) }
}

function calcularConteoArqueo(input: RegistrarArqueoCajaInput) {
  return input.modo === 'DIRECTO' ? input.efectivoContado : calcularFondoPorDenominaciones(input.conteo)
}

async function consultarPreviaArqueo(sesionCajaId: string, employee: EmployeeIdentity) {
  const session = await prisma.sesionCaja.findFirst({
    where: { id: sesionCajaId, estado: 'ABIERTA', ...(employee.role === 'ADMINISTRADOR' ? {} : { usuarioAperturaId: employee.userId }) },
    select: { id: true, numeroSesion: true, usuarioAperturaId: true, fondoInicial: true },
  })
  if (!session) throw new HttpError(404, 'CASH_SESSION_NOT_FOUND', 'No se encontró una sesión abierta autorizada.')
  const snapshot = await obtenerMovimientosSnapshot(session.id)
  const totals = resumirSnapshot(snapshot.movements, session.fondoInicial)
  return {
    sesionCajaId: session.id,
    numeroSesion: session.numeroSesion,
    fondoInicial: session.fondoInicial.toFixed(2),
    totalIngresos: totals.totalIngresos.toFixed(2),
    totalEgresos: totals.totalEgresos.toFixed(2),
    saldoEsperado: totals.saldoEsperado.toFixed(2),
    cantidadMovimientos: snapshot.movements.length,
    versionMovimientos: snapshot.versionMovimientos,
  }
}

async function registrarArqueoCaja(employee: EmployeeIdentity, input: RegistrarArqueoCajaInput) {
  const normalized = normalizarArqueo(input)
  const observations = input.observaciones?.trim() || null
  const requestHash = createHash('sha256').update(JSON.stringify({ userId: employee.userId, sesionCajaId: input.sesionCajaId, versionMovimientos: input.versionMovimientos, ...normalized, observations })).digest('hex')
  const replayArqueo = (record: ArqueoRecord) => {
    if (record.usuarioRegistroId !== employee.userId || record.huellaSolicitud !== requestHash)
      throw new HttpError(409, 'IDEMPOTENCY_KEY_REUSED', 'La clave ya se usó con otra solicitud.')
    return { duplicate: true, arqueo: serializarArqueo(record) }
  }
  try {
    const result = await prisma.$transaction(async (tx) => {
      const prior = await tx.arqueoCaja.findUnique({ where: { claveIdempotencia: input.claveIdempotencia }, include: arqueoInclude })
      if (prior) return replayArqueo(prior)
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "SesionCaja" WHERE "id" = ${input.sesionCajaId}::uuid AND "estado" = 'ABIERTA' FOR UPDATE
      `
      if (!locked[0]) throw new HttpError(409, 'CASH_SESSION_NOT_OPEN', 'La sesión ya no está abierta. Actualiza la caja.')
      const session = await tx.sesionCaja.findUnique({ where: { id: input.sesionCajaId }, select: { id: true, numeroSesion: true, usuarioAperturaId: true, fondoInicial: true, estado: true } })
      if (!session || (employee.role !== 'ADMINISTRADOR' && session.usuarioAperturaId !== employee.userId))
        throw new HttpError(404, 'CASH_SESSION_NOT_FOUND', 'No se encontró una sesión autorizada.')
      const snapshot = await obtenerMovimientosSnapshot(session.id, tx)
      const totals = resumirSnapshot(snapshot.movements, session.fondoInicial)
      if (snapshot.versionMovimientos !== input.versionMovimientos)
        throw new HttpError(409, 'CASH_COUNT_STALE', 'La caja cambió mientras realizabas el conteo. Actualiza los valores y confirma de nuevo.', {
          versionMovimientos: snapshot.versionMovimientos,
          cantidadMovimientos: snapshot.movements.length,
          saldoEsperado: totals.saldoEsperado.toFixed(2),
        })
      const efectivoContado = new Prisma.Decimal(calcularConteoArqueo(input))
      const diferencia = efectivoContado.minus(totals.saldoEsperado)
      if (!diferencia.isZero() && !observations)
        throw new HttpError(400, 'CASH_COUNT_OBSERVATIONS_REQUIRED', 'Agrega una observación cuando el conteo tenga una diferencia.', { diferencia: diferencia.toFixed(2) })
      const resultado = diferencia.isZero() ? 'CUADRADO' : diferencia.lessThan(0) ? 'FALTANTE' : 'SOBRANTE'
      const sequence = await tx.$queryRaw<Array<{ value: bigint }>>`SELECT nextval('"ArqueoCaja_numeroArqueo_seq"') AS value`
      const id = randomUUID()
      await tx.arqueoCaja.create({ data: {
        id,
        sesionCajaId: session.id,
        numeroArqueo: `ARQ-${sequence[0]!.value.toString().padStart(6, '0')}`,
        usuarioRegistroId: employee.userId,
        fondoInicial: session.fondoInicial,
        totalIngresos: totals.totalIngresos,
        totalEgresos: totals.totalEgresos,
        saldoEsperado: totals.saldoEsperado,
        efectivoContado,
        diferencia,
        resultado,
        observaciones: observations,
        versionMovimientos: snapshot.versionMovimientos,
        cantidadMovimientos: snapshot.movements.length,
        claveIdempotencia: input.claveIdempotencia,
        huellaSolicitud: requestHash,
      }, include: arqueoInclude })
      if (input.modo === 'DENOMINACIONES') {
        await tx.conteoEfectivo.createMany({ data: input.conteo.map((item) => ({
          sesionCajaId: session.id,
          arqueoCajaId: id,
          tipoConteo: 'ARQUEO',
          tipoDenominacion: item.tipoDenominacion,
          denominacion: new Prisma.Decimal(item.denominacion),
          cantidad: item.cantidad,
          subtotal: new Prisma.Decimal(item.denominacion).mul(item.cantidad),
        })) })
      }
      const withCounts = await tx.arqueoCaja.findUniqueOrThrow({ where: { id }, include: arqueoInclude })
      return { duplicate: false, arqueo: serializarArqueo(withCounts) }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })
    return result
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === 'P2002' || error.code === 'P2034')) {
      const prior = await prisma.arqueoCaja.findUnique({ where: { claveIdempotencia: input.claveIdempotencia }, include: arqueoInclude })
      if (prior) return replayArqueo(prior)
      if (error.code === 'P2034') throw new HttpError(409, 'CASH_COUNT_CONFLICT', 'Otro movimiento o arqueo cambió la sesión. Actualiza y vuelve a contar.')
    }
    throw error
  }
}

function arqueoScope(employee: EmployeeIdentity): Prisma.ArqueoCajaWhereInput {
  return employee.role === 'ADMINISTRADOR' ? {} : { sesionCaja: { usuarioAperturaId: employee.userId } }
}

async function listarArqueosCaja(employee: EmployeeIdentity, page: number, pageSize: number, filters: CajaHistorialFiltros = {}) {
  const where: Prisma.ArqueoCajaWhereInput = {
    ...(filters.resultado ? { resultado: filters.resultado } : {}),
    ...(filters.usuarioId ? { usuarioRegistroId: filters.usuarioId } : {}),
    ...(filters.desde || filters.hasta ? { fechaRegistro: { ...(filters.desde ? { gte: filters.desde } : {}), ...(filters.hasta ? { lte: filters.hasta } : {}) } } : {}),
    AND: [{ sesionCaja: {
      ...(employee.role === 'ADMINISTRADOR' ? {} : { usuarioAperturaId: employee.userId }),
      ...(filters.numeroSesion ? { numeroSesion: { contains: filters.numeroSesion, mode: 'insensitive' } } : {}),
    } }],
  }
  const [total, rows] = await Promise.all([
    prisma.arqueoCaja.count({ where }),
    prisma.arqueoCaja.findMany({ where, skip: (page - 1) * pageSize, take: pageSize, orderBy: [{ fechaRegistro: 'desc' }, { id: 'desc' }], include: arqueoInclude }),
  ])
  return { data: rows.map(serializarArqueo), pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) } }
}

async function consultarArqueoCaja(id: string, employee: EmployeeIdentity) {
  const record = await prisma.arqueoCaja.findFirst({ where: { id, ...arqueoScope(employee) }, include: arqueoInclude })
  return record ? serializarArqueo(record) : null
}

async function listarArqueosSesion(sesionCajaId: string, employee: EmployeeIdentity) {
  const session = await prisma.sesionCaja.findFirst({
    where: { id: sesionCajaId, ...(employee.role === 'ADMINISTRADOR' ? {} : { usuarioAperturaId: employee.userId }) },
    select: { id: true },
  })
  if (!session) return null
  const records = await prisma.arqueoCaja.findMany({ where: { sesionCajaId }, orderBy: [{ fechaRegistro: 'desc' }, { id: 'desc' }], include: arqueoInclude })
  return records.map(serializarArqueo)
}

export const cajaRepository = {
  consultarSesionActiva, consultarEstadoCaja, consultarResumenCaja, listarSesionesCaja, consultarSesionCaja,
  abrirSesionCaja, listarDenominaciones: () => denominacionesEfectivo, registrarEgresoCaja,
  consultarPreviaArqueo, registrarArqueoCaja, listarArqueosCaja, consultarArqueoCaja, listarArqueosSesion,
  cerrarSesionCaja, consultarCierreSesion, listarMovimientosCaja, listarDiferenciasCaja, consultarIntegridadCaja,
}
