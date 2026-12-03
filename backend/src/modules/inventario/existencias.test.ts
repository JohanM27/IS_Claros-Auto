import { describe, expect, it } from 'vitest'
import {
  cantidadParaSuperarMinimo,
  clasificarDisponibilidad,
  validarStockMinimo,
} from './existencias.js'

describe('reglas de existencia', () => {
  it('clasifica correctamente el umbral y respeta stock mínimo cero', () => {
    expect(clasificarDisponibilidad(true, '6', '5')).toBe('DISPONIBLE')
    expect(clasificarDisponibilidad(true, '5', '5')).toBe('STOCK_BAJO')
    expect(clasificarDisponibilidad(true, '0', '0')).toBe('AGOTADO')
    expect(clasificarDisponibilidad(false, '10', '2')).toBe('INACTIVO')
    expect(clasificarDisponibilidad(true, '0.125', '0.125')).toBe('STOCK_BAJO')
  })

  it('calcula el incremento mínimo para superar el umbral', () => {
    expect(cantidadParaSuperarMinimo('2', '5', 'UNIDAD')).toBe('4.000')
    expect(cantidadParaSuperarMinimo('1.25', '2', 'LITRO')).toBe('0.751')
    expect(cantidadParaSuperarMinimo('10', '5', 'UNIDAD')).toBe('0.000')
  })

  it('valida mínimos fraccionados según unidad', () => {
    expect(validarStockMinimo('UNIDAD', '2.5')).toBe(false)
    expect(validarStockMinimo('UNIDAD', '0')).toBe(true)
    expect(validarStockMinimo('LITRO', '2.5')).toBe(true)
  })
})
