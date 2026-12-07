import { createHash } from 'node:crypto'
import { Prisma } from '../../generated/prisma/client.js'
import { prisma } from '../../config/database.js'
import type { EmployeeIdentity } from '../auth/auth.types.js'
import { HttpError } from '../../utils/httpError.js'
import { calcularFondoPorDenominaciones, type CerrarCajaInput } from './caja.validation.js'

const includeClose: Prisma.SesionCajaInclude = {
  caja: { select: { id: true, codigo: true, nombre: true, activo: true } },
  usuarioApertura: { select: { userId: true, displayName: true } },
  usuarioCierre: { select: { userId: true, displayName: true } },
  usuarioAutorizacionCierre: { select: { userId: true, displayName: true } },
  conteosEfectivo: { where: { tipoConteo: 'CIERRE' }, orderBy: [{ denominacion: 'desc' }] },
}

function fingerprint(input: CerrarCajaInput, employee: EmployeeIdentity) {
  const contado = input.modo === 'DIRECTO' ? input.efectivoContado : calcularFondoPorDenominaciones(input.conteo)
  const conteo = input.modo === 'DENOMINACIONES' ? [...input.conteo].sort((a, b) => a.denominacion.localeCompare(b.denominacion)) : null
  return createHash('sha256').update(JSON.stringify({ userId: employee.userId, sesionCajaId: input.sesionCajaId, versionMovimientos: input.versionMovimientos, contado, conteo, observaciones: input.observaciones?.trim() || null, confirmarDiferencia: input.confirmarDiferencia })).digest('hex')
}

function serializeClose(session: Prisma.SesionCajaGetPayload<{ include: typeof includeClose }>, totals: { ingresos: Prisma.Decimal; egresos: Prisma.Decimal }) {
  return {
    id: session.id, numeroSesion: session.numeroSesion, estado: session.estado,
    usuarioApertura: session.usuarioApertura, usuarioCierre: session.usuarioCierre,
    usuarioAutorizacionCierre: session.usuarioAutorizacionCierre,
    fechaApertura: session.fechaApertura.toISOString(), fechaCierre: session.fechaCierre?.toISOString() ?? null,
    fondoInicial: session.fondoInicial.toFixed(2), ingresos: totals.ingresos.toFixed(2), egresos: totals.egresos.toFixed(2),
    saldoEsperado: session.saldoEsperadoCierre?.toFixed(2) ?? '0.00',
    efectivoContado: session.efectivoContadoCierre?.toFixed(2) ?? '0.00',
    diferencia: session.diferenciaCierre?.toFixed(2) ?? '0.00', observaciones: session.observacionesCierre,
    conteo: session.conteosEfectivo.map((item) => ({ tipoDenominacion: item.tipoDenominacion, denominacion: item.denominacion.toFixed(2), cantidad: item.cantidad, subtotal: item.subtotal.toFixed(2) })),
  }
}

async function totalsFor(sesionCajaId: string, tx: Prisma.TransactionClient | typeof prisma) {
  const groups = await tx.movimientoCaja.groupBy({ by: ['tipoMovimiento'], where: { sesionCajaId }, _sum: { monto: true } })
  return {
    ingresos: groups.find((item) => item.tipoMovimiento === 'INGRESO')?._sum.monto ?? new Prisma.Decimal(0),
    egresos: groups.find((item) => item.tipoMovimiento === 'EGRESO')?._sum.monto ?? new Prisma.Decimal(0),
  }
}

async function replayClose(key: string, hash: string, employee: EmployeeIdentity) {
  const prior = await prisma.sesionCaja.findUnique({ where: { claveIdempotenciaCierre: key }, include: includeClose })
  if (!prior) return null
  if (prior.usuarioCierreId !== employee.userId || prior.huellaSolicitudCierre !== hash)
    throw new HttpError(409, 'IDEMPOTENCY_KEY_REUSED', 'La clave de cierre ya se usó con otra solicitud.')
  return serializeClose(prior, await totalsFor(prior.id, prisma))
}

export async function cerrarSesionCaja(employee: EmployeeIdentity, input: CerrarCajaInput) {
  const hash = fingerprint(input, employee)
  const contado = new Prisma.Decimal(input.modo === 'DIRECTO' ? input.efectivoContado : calcularFondoPorDenominaciones(input.conteo))
  const observations = input.observaciones?.trim() || null
  try {
    return await prisma.$transaction(async (tx) => {
      const duplicate = await tx.sesionCaja.findUnique({ where: { claveIdempotenciaCierre: input.claveIdempotencia }, include: includeClose })
      if (duplicate) {
        if (duplicate.usuarioCierreId !== employee.userId || duplicate.huellaSolicitudCierre !== hash)
          throw new HttpError(409, 'IDEMPOTENCY_KEY_REUSED', 'La clave de cierre ya se usó con otra solicitud.')
        return { duplicate: true, cierre: serializeClose(duplicate, await totalsFor(duplicate.id, tx)) }
      }
      const locked = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT "id" FROM "SesionCaja" WHERE "id" = ${input.sesionCajaId}::uuid AND "estado" = 'ABIERTA' FOR UPDATE`)
      if (!locked[0]) throw new HttpError(409, 'CASH_SESSION_NOT_OPEN', 'La sesión ya está cerrada o no existe.')
      const session = await tx.sesionCaja.findUnique({ where: { id: input.sesionCajaId }, select: { id: true, estado: true, numeroSesion: true, usuarioAperturaId: true, fondoInicial: true } })
      if (!session || (employee.role !== 'ADMINISTRADOR' && session.usuarioAperturaId !== employee.userId))
        throw new HttpError(404, 'CASH_SESSION_NOT_FOUND', 'No se encontró una sesión autorizada.')
      const movements = await tx.movimientoCaja.findMany({
        where: { sesionCajaId: session.id }, orderBy: [{ id: 'asc' }],
        select: { id: true, tipoMovimiento: true, concepto: true, monto: true, fechaRegistro: true },
      })
      const version = createHash('sha256').update(JSON.stringify(movements.map((item) => ({ id: item.id, tipo: item.tipoMovimiento, concepto: item.concepto, monto: item.monto.toFixed(2), fecha: item.fechaRegistro.toISOString() })))).digest('hex')
      if (version !== input.versionMovimientos)
        throw new HttpError(409, 'CASH_COUNT_STALE', 'La caja cambió mientras realizabas el conteo final. Actualiza el saldo y cuenta de nuevo.')
      const totals = {
        ingresos: movements.filter((item) => item.tipoMovimiento === 'INGRESO').reduce((sum, item) => sum.plus(item.monto), new Prisma.Decimal(0)),
        egresos: movements.filter((item) => item.tipoMovimiento === 'EGRESO').reduce((sum, item) => sum.plus(item.monto), new Prisma.Decimal(0)),
      }
      const expected = session.fondoInicial.plus(totals.ingresos).minus(totals.egresos)
      if (expected.isNegative()) throw new HttpError(409, 'CASH_BALANCE_INVALID', 'El saldo esperado no puede ser negativo.')
      const difference = contado.minus(expected)
      if (!difference.isZero()) {
        if (!observations) throw new HttpError(400, 'CASH_CLOSE_OBSERVATIONS_REQUIRED', 'Agrega observaciones para explicar la diferencia del cierre.')
        if (!input.confirmarDiferencia) throw new HttpError(400, 'CASH_CLOSE_DIFFERENCE_CONFIRMATION_REQUIRED', 'Confirma explícitamente que reconoces la diferencia.')
        if (employee.role !== 'ADMINISTRADOR') throw new HttpError(403, 'CASH_CLOSE_ADMIN_AUTHORIZATION_REQUIRED', 'Una diferencia en el cierre requiere autorización del administrador.')
      }
      if (input.modo === 'DENOMINACIONES') await tx.conteoEfectivo.createMany({ data: input.conteo.map((item) => ({
        sesionCajaId: session.id, tipoConteo: 'CIERRE', tipoDenominacion: item.tipoDenominacion,
        denominacion: new Prisma.Decimal(item.denominacion), cantidad: item.cantidad,
        subtotal: new Prisma.Decimal(item.denominacion).mul(item.cantidad),
      })) })
      await tx.sesionCaja.update({ where: { id: session.id }, data: {
        estado: 'CERRADA', fechaCierre: new Date(), usuarioCierreId: employee.userId,
        usuarioAutorizacionCierreId: difference.isZero() ? null : employee.userId,
        saldoEsperadoCierre: expected, efectivoContadoCierre: contado, diferenciaCierre: difference,
        observacionesCierre: observations, claveIdempotenciaCierre: input.claveIdempotencia, huellaSolicitudCierre: hash,
      } })
      const closed = await tx.sesionCaja.findUniqueOrThrow({ where: { id: session.id }, include: includeClose })
      return { duplicate: false, cierre: serializeClose(closed, totals) }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === 'P2002' || error.code === 'P2034')) {
      const duplicate = await replayClose(input.claveIdempotencia, hash, employee)
      if (duplicate) return { duplicate: true, cierre: duplicate }
      if (error.code === 'P2034') throw new HttpError(409, 'CASH_CLOSE_CONFLICT', 'Otra operación cambió la caja. Actualiza y vuelve a contar.')
    }
    throw error
  }
}

export async function consultarCierreSesion(sesionCajaId: string, employee: EmployeeIdentity) {
  const session = await prisma.sesionCaja.findFirst({ where: {
    id: sesionCajaId, estado: 'CERRADA', ...(employee.role === 'ADMINISTRADOR' ? {} : { usuarioAperturaId: employee.userId }),
  }, include: includeClose })
  return session ? serializeClose(session, await totalsFor(session.id, prisma)) : null
}
