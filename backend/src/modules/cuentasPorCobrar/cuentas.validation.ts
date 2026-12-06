import { z } from 'zod'

export const filtrosCarteraSchema = z.object({
  q: z.string().trim().max(120).optional(),
  condicionPago: z.enum(['CONTADO', 'CREDITO']).optional(),
  vencimiento: z.enum(['SIN_VENCIMIENTO', 'POR_VENCER', 'VENCE_HOY', 'VENCIDA', 'AL_DIA']).optional(),
  orden: z.enum(['SALDO_DESC', 'SALDO_ASC', 'VENCIMIENTO_ASC', 'CLIENTE_ASC']).default('SALDO_DESC'),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  pageSize: z.coerce.number().int().refine((value) => [10, 25, 50, 100].includes(value)).default(25),
}).strict()

export const rangoCobrosSchema = z.object({
  periodo: z.enum(['HOY', 'ULTIMOS_7', 'ULTIMOS_30', 'MES_ACTUAL', 'PERSONALIZADO']).default('MES_ACTUAL'),
  desde: z.iso.date().optional(),
  hasta: z.iso.date().optional(),
}).strict().refine((range) => range.periodo !== 'PERSONALIZADO' || Boolean(range.desde && range.hasta && range.desde <= range.hasta), {
  path: ['desde'], message: 'Selecciona un rango de fechas válido.',
})

export const fechaCreditoSchema = z.object({
  fechaVencimiento: z.iso.date(),
  motivo: z.string().trim().min(8).max(500),
}).strict()
