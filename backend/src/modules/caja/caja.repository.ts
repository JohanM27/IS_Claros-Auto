import { prisma } from '../../config/database.js'
import { Prisma } from '../../generated/prisma/client.js'
import type { EmployeeIdentity } from '../auth/auth.types.js'
import { HttpError } from '../../utils/httpError.js'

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

export const cajaRepository = { consultarSesionActiva, consultarEstadoCaja, consultarResumenCaja, listarSesionesCaja, consultarSesionCaja }
