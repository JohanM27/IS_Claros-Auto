import { describe, expect, it } from 'vitest'
import { crearPdfDocumento, esFormatoDocumento, type DocumentoSnapshot } from './documentos.pdf.js'

const document: DocumentoSnapshot = {
  titulo: 'Comprobante interno de venta',
  numero: 'VEN-000010',
  fecha: '5 dic 2026, 10:00 a. m.',
  taller: {
    nombre: 'Claros Auto',
    rtn: null,
    direccion: null,
    telefono: null,
    correo: null,
    mensajePie: null,
  },
  cliente: { nombre: 'José Pérez', telefono: '9999-0000', correo: null },
  filas: [
    { descripcion: 'Filtro de aceite', cantidad: '1.000', precio: '350.00', subtotal: '350.00' },
  ],
  totales: [{ etiqueta: 'Total', valor: '350.00' }],
  notas: [],
  legal: 'Documento interno. No es factura fiscal.',
}

describe('PDF de documentos comerciales', () => {
  it('genera PDF carta y térmico con número y aviso fiscal interno', () => {
    for (const format of ['CARTA', 'TERMICO_80MM'] as const) {
      const pdf = crearPdfDocumento(document, format)
      expect(pdf.subarray(0, 8).toString('latin1')).toBe('%PDF-1.4')
      expect(pdf.toString('latin1')).toContain('VEN-000010')
      expect(pdf.toString('latin1')).toContain('Documento interno')
      expect(pdf.toString('latin1')).toContain('factura fiscal')
      expect(pdf.toString('latin1')).toContain('xref')
    }
  })

  it('solo acepta los dos formatos impresos admitidos', () => {
    expect(esFormatoDocumento('CARTA')).toBe(true)
    expect(esFormatoDocumento('TERMICO_80MM')).toBe(true)
    expect(esFormatoDocumento('LEGAL')).toBe(false)
  })
})
