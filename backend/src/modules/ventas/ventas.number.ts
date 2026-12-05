import { prisma } from '../../config/database.js'

export function formatNumeroVenta(sequence: bigint) {
  if (sequence < 1n) throw new RangeError('La secuencia de ventas debe ser positiva.')
  return `VEN-${sequence.toString().padStart(6, '0')}`
}

export async function generarNumeroVenta() {
  const [row] = await prisma.$queryRaw<Array<{ value: bigint }>>`
    SELECT nextval('"Venta_numeroVenta_seq"') AS value
  `
  if (!row) throw new Error('No se pudo generar el número interno de venta.')
  return formatNumeroVenta(row.value)
}
