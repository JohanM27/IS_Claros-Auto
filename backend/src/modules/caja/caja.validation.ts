import { z } from 'zod'

export const denominacionesEfectivo = [
  { tipo: 'BILLETE', denominacion: '500.00', etiqueta: 'L 500' },
  { tipo: 'BILLETE', denominacion: '200.00', etiqueta: 'L 200' },
  { tipo: 'BILLETE', denominacion: '100.00', etiqueta: 'L 100' },
  { tipo: 'BILLETE', denominacion: '50.00', etiqueta: 'L 50' },
  { tipo: 'BILLETE', denominacion: '20.00', etiqueta: 'L 20' },
  { tipo: 'BILLETE', denominacion: '10.00', etiqueta: 'L 10' },
  { tipo: 'BILLETE', denominacion: '5.00', etiqueta: 'L 5' },
  { tipo: 'BILLETE', denominacion: '2.00', etiqueta: 'L 2' },
  { tipo: 'BILLETE', denominacion: '1.00', etiqueta: 'L 1' },
  { tipo: 'MONEDA', denominacion: '0.50', etiqueta: 'L 0.50' },
  { tipo: 'MONEDA', denominacion: '0.20', etiqueta: 'L 0.20' },
  { tipo: 'MONEDA', denominacion: '0.10', etiqueta: 'L 0.10' },
  { tipo: 'MONEDA', denominacion: '0.05', etiqueta: 'L 0.05' },
] as const

const denominationKeys = denominacionesEfectivo.map(({ tipo, denominacion }) => `${tipo}:${denominacion}`)
const moneySchema = z.string().regex(/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/, 'Ingresa un importe no negativo con hasta dos decimales.')
const countSchema = z.object({
  tipoDenominacion: z.enum(['BILLETE', 'MONEDA']),
  denominacion: z.enum(denominacionesEfectivo.map((item) => item.denominacion)),
  cantidad: z.number().int().min(0).max(1_000_000),
}).strict()
const conteoDenominacionesSchema = z.array(countSchema).length(denominationKeys.length)
  .superRefine((conteo, context) => {
    const keys = conteo.map((entry) => `${entry.tipoDenominacion}:${entry.denominacion}`)
    if (new Set(keys).size !== keys.length || denominationKeys.some((key) => !keys.includes(key))) {
      context.addIssue({ code: 'custom', path: [], message: 'Incluye una sola cantidad para cada denominación válida.' })
    }
  })

const commonFields = {
  claveIdempotencia: z.uuid(),
  observacionesApertura: z.string().trim().max(1000).nullable().optional(),
}

export const abrirCajaSchema = z.discriminatedUnion('modo', [
  z.object({ ...commonFields, modo: z.literal('DIRECTO'), fondoInicial: moneySchema }).strict(),
  z.object({ ...commonFields, modo: z.literal('DENOMINACIONES'), conteo: conteoDenominacionesSchema }).strict(),
])

const arqueoCommonFields = {
  sesionCajaId: z.uuid(),
  claveIdempotencia: z.uuid(),
  versionMovimientos: z.string().regex(/^[a-f0-9]{64}$/),
  observaciones: z.string().trim().max(2000).nullable().optional(),
}

export const registrarArqueoCajaSchema = z.discriminatedUnion('modo', [
  z.object({ ...arqueoCommonFields, modo: z.literal('DIRECTO'), efectivoContado: moneySchema }).strict(),
  z.object({ ...arqueoCommonFields, modo: z.literal('DENOMINACIONES'), conteo: conteoDenominacionesSchema }).strict(),
])

const cierreCommonFields = {
  sesionCajaId: z.uuid(),
  claveIdempotencia: z.uuid(),
  versionMovimientos: z.string().regex(/^[a-f0-9]{64}$/),
  observaciones: z.string().trim().max(2000).nullable().optional(),
  confirmarDiferencia: z.boolean(),
}

export const cerrarCajaSchema = z.discriminatedUnion('modo', [
  z.object({ ...cierreCommonFields, modo: z.literal('DIRECTO'), efectivoContado: moneySchema }).strict(),
  z.object({ ...cierreCommonFields, modo: z.literal('DENOMINACIONES'), conteo: conteoDenominacionesSchema }).strict(),
])

export const registrarEgresoCajaSchema = z.object({
  claveIdempotencia: z.uuid(),
  concepto: z.enum(['RETIRO_EFECTIVO', 'DEPOSITO_BANCARIO', 'EGRESO_OPERATIVO']),
  monto: moneySchema.refine((value) => Number(value) > 0, 'El importe debe ser mayor que cero.'),
  motivo: z.string().trim().min(5).max(500),
  referencia: z.string().trim().max(150).optional().or(z.literal('')),
  observaciones: z.string().trim().max(1000).optional().or(z.literal('')),
}).strict()

export type AbrirCajaInput = z.infer<typeof abrirCajaSchema>
export type RegistrarEgresoCajaInput = z.infer<typeof registrarEgresoCajaSchema>
export type RegistrarArqueoCajaInput = z.infer<typeof registrarArqueoCajaSchema>
export type CerrarCajaInput = z.infer<typeof cerrarCajaSchema>

export function calcularFondoPorDenominaciones(conteo: Extract<AbrirCajaInput, { modo: 'DENOMINACIONES' }>['conteo']) {
  const centavos = conteo.reduce((total, item) => {
    const [units, fraction = '00'] = item.denominacion.split('.')
    return total + BigInt(units!) * 100n * BigInt(item.cantidad) + BigInt(fraction.padEnd(2, '0')) * BigInt(item.cantidad)
  }, 0n)
  return `${centavos / 100n}.${(centavos % 100n).toString().padStart(2, '0')}`
}
