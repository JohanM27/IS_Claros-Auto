import { describe, expect, it } from 'vitest'
import { clasificarVencimiento } from './cuentas.domain.js'

describe('clasificación dinámica de vencimientos', () => {
  it('mantiene aparte las cuentas sin fecha y las futuras al día', () => {
    expect(clasificarVencimiento(null, '2026-12-05').estado).toBe('SIN_VENCIMIENTO')
    expect(clasificarVencimiento('2026-12-20', '2026-12-05').estado).toBe('AL_DIA')
  })

  it('marca hoy y los siguientes siete días como alerta', () => {
    expect(clasificarVencimiento('2026-12-05', '2026-12-05').estado).toBe('VENCE_HOY')
    expect(clasificarVencimiento('2026-12-12', '2026-12-05').estado).toBe('POR_VENCER')
    expect(clasificarVencimiento('2026-12-13', '2026-12-05').estado).toBe('AL_DIA')
  })

  it('calcula días vencidos sin mezclarlo con el estado de pago', () => {
    expect(clasificarVencimiento('2026-11-25', '2026-12-05')).toEqual({ estado: 'VENCIDA', diasVencidos: 10 })
  })

  it('permite configurar el umbral de alerta', () => {
    expect(clasificarVencimiento('2026-12-15', '2026-12-05', 10).estado).toBe('POR_VENCER')
  })
})
