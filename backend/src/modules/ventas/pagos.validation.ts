import { z } from 'zod'

export const metodosPago = [
  'EFECTIVO',
  'TARJETA_DEBITO',
  'TARJETA_CREDITO',
  'TRANSFERENCIA_BANCARIA',
] as const

const importe = z
  .string()
  .trim()
  .regex(/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/, 'Usa un importe con hasta dos decimales.')
  .refine((value) => Number(value) > 0, 'El importe debe ser mayor que cero.')

const pagoSchema = z
  .object({
    metodoPago: z.enum(metodosPago),
    monto: importe,
    referencia: z.string().trim().max(150).optional().or(z.literal('')),
    entidadBancaria: z.string().trim().max(120).optional().or(z.literal('')),
    observaciones: z.string().trim().max(1000).optional().or(z.literal('')),
  })
  .strict()
  .superRefine((payment, context) => {
    if (payment.metodoPago !== 'EFECTIVO' && !payment.referencia?.trim()) {
      context.addIssue({ code: 'custom', path: ['referencia'], message: 'La referencia es obligatoria.' })
    }
    if (payment.metodoPago === 'TRANSFERENCIA_BANCARIA' && !payment.entidadBancaria?.trim()) {
      context.addIssue({ code: 'custom', path: ['entidadBancaria'], message: 'Indica el banco de la transferencia.' })
    }
  })

export const registrarCobroSchema = z
  .object({
    claveIdempotencia: z.uuid(),
    pagos: z.array(pagoSchema).min(1).max(4),
    efectivoRecibido: z
      .string()
      .trim()
      .regex(/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/, 'Usa un importe con hasta dos decimales.')
      .default('0'),
    observaciones: z.string().trim().max(1000).optional().or(z.literal('')),
  })
  .strict()
  .superRefine((input, context) => {
    const cashCount = input.pagos.filter((payment) => payment.metodoPago === 'EFECTIVO').length
    if (cashCount > 1)
      context.addIssue({ code: 'custom', path: ['pagos'], message: 'Agrega un solo registro de efectivo por operación.' })
    if (cashCount === 0 && Number(input.efectivoRecibido) !== 0)
      context.addIssue({ code: 'custom', path: ['efectivoRecibido'], message: 'Solo se recibe efectivo cuando hay un pago en efectivo.' })
  })

export const filtrosPagosSchema = z
  .object({
    q: z.string().trim().max(120).optional(),
    metodoPago: z.enum(metodosPago).optional(),
    fechaDesde: z.iso.date().optional(),
    fechaHasta: z.iso.date().optional(),
    page: z.coerce.number().int().min(1).max(10000).default(1),
    pageSize: z.coerce.number().int().refine((value) => [10, 25, 50, 100].includes(value)).default(10),
  })
  .strict()
  .refine(({ fechaDesde, fechaHasta }) => !fechaDesde || !fechaHasta || fechaDesde <= fechaHasta, {
    path: ['fechaHasta'],
    message: 'La fecha final debe ser igual o posterior a la inicial.',
  })

export type RegistrarCobroInput = z.infer<typeof registrarCobroSchema>
export type FiltrosPagos = z.infer<typeof filtrosPagosSchema>
