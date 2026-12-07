import { describe, expect, it } from 'vitest'
import { abrirCajaSchema, calcularFondoPorDenominaciones, cerrarCajaSchema, denominacionesEfectivo, registrarArqueoCajaSchema, registrarEgresoCajaSchema } from './caja.validation.js'

const key = 'e12ac9fd-cf7d-4a46-950f-77f340520cef'

describe('validación de apertura y conteo de efectivo', () => {
  it('permite un fondo directo igual a cero', () => {
    expect(abrirCajaSchema.safeParse({ modo: 'DIRECTO', fondoInicial: '0.00', claveIdempotencia: key }).success).toBe(true)
  })

  it.each(['-1.00', '1.001', '1,000.00', 'NaN'])('rechaza importes no válidos: %s', (fondoInicial) => {
    expect(abrirCajaSchema.safeParse({ modo: 'DIRECTO', fondoInicial, claveIdempotencia: key }).success).toBe(false)
  })

  it('calcula el conteo de denominaciones con centavos exactos', () => {
    const conteo = denominacionesEfectivo.map((item) => ({ tipoDenominacion: item.tipo, denominacion: item.denominacion, cantidad: item.denominacion === '100.00' ? 2 : item.denominacion === '0.05' ? 3 : 0 }))
    expect(abrirCajaSchema.safeParse({ modo: 'DENOMINACIONES', conteo, claveIdempotencia: key }).success).toBe(true)
    expect(calcularFondoPorDenominaciones(conteo)).toBe('200.15')
  })

  it('exige cada denominación exactamente una vez y cantidades enteras', () => {
    const conteo = denominacionesEfectivo.map((item) => ({ tipoDenominacion: item.tipo, denominacion: item.denominacion, cantidad: 0 }))
    expect(abrirCajaSchema.safeParse({ modo: 'DENOMINACIONES', conteo: conteo.slice(1), claveIdempotencia: key }).success).toBe(false)
    expect(abrirCajaSchema.safeParse({ modo: 'DENOMINACIONES', conteo: conteo.map((item, i) => i === 0 ? { ...item, cantidad: 1.5 } : item), claveIdempotencia: key }).success).toBe(false)
  })

  it('acepta egresos descritos y rechaza importe cero o motivos vacíos', () => {
    expect(registrarEgresoCajaSchema.safeParse({ claveIdempotencia: key, concepto: 'DEPOSITO_BANCARIO', monto: '12.50', motivo: 'Depósito de cierre' }).success).toBe(true)
    expect(registrarEgresoCajaSchema.safeParse({ claveIdempotencia: key, concepto: 'EGRESO_OPERATIVO', monto: '0.00', motivo: 'Compra' }).success).toBe(false)
    expect(registrarEgresoCajaSchema.safeParse({ claveIdempotencia: key, concepto: 'EGRESO_OPERATIVO', monto: '10.00', motivo: '   ' }).success).toBe(false)
  })

  it('valida el snapshot y los formatos de conteo para arqueos', () => {
    const direct = { modo: 'DIRECTO', sesionCajaId: key, claveIdempotencia: key, versionMovimientos: 'a'.repeat(64), efectivoContado: '0.00' }
    expect(registrarArqueoCajaSchema.safeParse(direct).success).toBe(true)
    expect(registrarArqueoCajaSchema.safeParse({ ...direct, versionMovimientos: 'invalid' }).success).toBe(false)
    const conteo = denominacionesEfectivo.map((item) => ({ tipoDenominacion: item.tipo, denominacion: item.denominacion, cantidad: 0 }))
    expect(registrarArqueoCajaSchema.safeParse({ modo: 'DENOMINACIONES', sesionCajaId: key, claveIdempotencia: key, versionMovimientos: 'a'.repeat(64), conteo }).success).toBe(true)
  })

  it('valida cierre final directo y requiere confirmación explícita de diferencias', () => {
    const direct = { modo: 'DIRECTO', sesionCajaId: key, claveIdempotencia: key, versionMovimientos: 'b'.repeat(64), efectivoContado: '100.00', confirmarDiferencia: false }
    expect(cerrarCajaSchema.safeParse(direct).success).toBe(true)
    expect(cerrarCajaSchema.safeParse({ ...direct, versionMovimientos: 'invalid' }).success).toBe(false)
    expect(cerrarCajaSchema.safeParse({ ...direct, confirmarDiferencia: 'yes' }).success).toBe(false)
    const conteo = denominacionesEfectivo.map((item) => ({ tipoDenominacion: item.tipo, denominacion: item.denominacion, cantidad: 0 }))
    expect(cerrarCajaSchema.safeParse({ modo: 'DENOMINACIONES', sesionCajaId: key, claveIdempotencia: key, versionMovimientos: 'b'.repeat(64), conteo, confirmarDiferencia: false }).success).toBe(true)
  })
})
