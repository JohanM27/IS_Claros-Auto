import { describe, expect, it } from 'vitest'
import { Prisma } from '../../generated/prisma/client.js'
import {
  calcularSubtotalRepuesto,
  validarCantidadRepuesto,
  validarExistenciaTotal,
} from './ordenTrabajo.repuestos.repository.js'

describe('reglas de repuestos en órdenes de trabajo', () => {
  it('calcula el subtotal con Decimal y redondeo monetario a dos decimales', () => {
    expect(calcularSubtotalRepuesto('1.250', '280.00')).toBe('350.00')
    expect(calcularSubtotalRepuesto('1', '0.105')).toBe('0.11')
  })

  it('valida unidades enteras y fraccionables', () => {
    expect(() => validarCantidadRepuesto('UNIDAD', '1.5')).toThrow('requiere cantidades enteras')
    expect(() => validarCantidadRepuesto('LITRO', '1.5')).not.toThrow()
    expect(() => validarCantidadRepuesto('LITRO', '0')).toThrow('mayor que cero')
  })

  it('cuenta cantidades que ya están asignadas antes de aprobar una solicitud', () => {
    expect(validarExistenciaTotal('10', '6', '4').toFixed(3)).toBe('0.000')
    expect(() => validarExistenciaTotal(new Prisma.Decimal('10'), '6', '5')).toThrow(
      'supera las existencias actuales',
    )
  })
})
