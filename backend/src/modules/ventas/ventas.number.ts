import { prisma } from '../../config/database.js'
import { Prisma } from '../../generated/prisma/client.js'

export function formatNumeroVenta(sequence: bigint) {
  if (sequence < 1n) throw new RangeError('La secuencia de ventas debe ser positiva.')
  return `VEN-${sequence.toString().padStart(6, '0')}`
}

export async function generarNumeroVenta(transaction: Prisma.TransactionClient | typeof prisma = prisma) {
  const [row] = await transaction.$queryRaw<Array<{ value: bigint }>>`
    SELECT nextval('"Venta_numeroVenta_seq"') AS value
  `
  if (!row) throw new Error('No se pudo generar el número interno de venta.')
  return formatNumeroVenta(row.value)
}
