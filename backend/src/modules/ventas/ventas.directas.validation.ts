import { z } from 'zod'

const line = z
  .object({
    repuestoId: z.uuid(),
    cantidad: z
      .string()
      .regex(/^\d{1,9}(?:\.\d{1,3})?$/)
      .refine((value) => Number(value) > 0),
  })
  .strict()

export const buscarCatalogoVentasSchema = z
  .object({
    q: z.string().trim().max(180).optional(),
    categoriaId: z.uuid().optional(),
    marca: z.string().trim().max(100).optional(),
    ids: z
      .string()
      .transform((value) => value.split(',').filter(Boolean))
      .pipe(z.array(z.uuid()).min(1).max(100))
      .optional(),
    page: z.coerce.number().int().min(1).max(10000).default(1),
    pageSize: z.coerce
      .number()
      .int()
      .refine((value) => [10, 25, 50].includes(value))
      .default(25),
  })
  .strict()

export const crearVentaDirectaSchema = z
  .object({
    clienteId: z.uuid().nullable().optional(),
    observaciones: z.string().trim().max(2000).nullable().optional(),
    detalles: z.array(line).min(1).max(100),
  })
  .strict()

export const actualizarVentaDirectaSchema = z
  .object({
    clienteId: z.uuid().nullable().optional(),
    observaciones: z.string().trim().max(2000).nullable().optional(),
    detalles: z.array(line).min(1).max(100),
    fechaActualizacionEsperada: z.iso.datetime({ offset: true }),
  })
  .strict()

export const confirmarVentaDirectaSchema = z
  .object({
    claveIdempotencia: z.uuid(),
    fechaActualizacionEsperada: z.iso.datetime({ offset: true }),
  })
  .strict()

export const descartarVentaDirectaSchema = z
  .object({
    fechaActualizacionEsperada: z.iso.datetime({ offset: true }),
  })
  .strict()

export type DirectSaleLineInput = z.infer<typeof line>
export type CreateDirectSaleInput = z.infer<typeof crearVentaDirectaSchema>
export type UpdateDirectSaleInput = z.infer<typeof actualizarVentaDirectaSchema>
