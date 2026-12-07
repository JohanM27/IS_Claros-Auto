export type DocumentoSnapshot = {
  titulo: string
  numero: string
  fecha: string
  taller: {
    nombre: string
    rtn: string | null
    direccion: string | null
    telefono: string | null
    correo: string | null
    mensajePie: string | null
  }
  cliente: { nombre: string; telefono: string | null; correo: string | null }
  filas: Array<{ descripcion: string; cantidad: string; precio: string; subtotal: string }>
  totales: Array<{ etiqueta: string; valor: string }>
  notas: string[]
  legal: string
}

type FormatoDocumento = 'CARTA' | 'TERMICO_80MM'

function pdfText(value: string) {
  const normalized = value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  const latin = Array.from(normalized, (char) => (char.codePointAt(0)! <= 255 ? char : '?')).join(
    '',
  )
  return latin.replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)')
}

function wrapped(value: string, limit: number) {
  const words = value.split(/\s+/)
  const result: string[] = []
  let line = ''
  for (const word of words) {
    if (line && `${line} ${word}`.length > limit) {
      result.push(line)
      line = word
    } else line = line ? `${line} ${word}` : word
  }
  if (line) result.push(line)
  return result
}

function makeLines(document: DocumentoSnapshot, thermal: boolean) {
  const width = thermal ? 30 : 90
  const lines = [
    document.taller.nombre,
    document.titulo,
    `Documento: ${document.numero}`,
    `Fecha: ${document.fecha}`,
  ]
  if (document.taller.rtn) lines.push(`RTN: ${document.taller.rtn}`)
  if (document.taller.direccion) lines.push(...wrapped(document.taller.direccion, width))
  if (document.taller.telefono) lines.push(`Telefono: ${document.taller.telefono}`)
  if (document.taller.correo) lines.push(`Correo: ${document.taller.correo}`)
  lines.push('', `Cliente: ${document.cliente.nombre}`)
  if (document.cliente.telefono) lines.push(`Telefono cliente: ${document.cliente.telefono}`)
  if (document.cliente.correo) lines.push(`Correo cliente: ${document.cliente.correo}`)
  if (document.filas.length) {
    lines.push('', 'Detalle')
    for (const row of document.filas) {
      lines.push(...wrapped(row.descripcion, width))
      lines.push(`${row.cantidad} x HNL ${row.precio} = HNL ${row.subtotal}`)
    }
  }
  for (const total of document.totales) lines.push(`${total.etiqueta}: HNL ${total.valor}`)
  for (const note of document.notas) lines.push(...wrapped(note, width))
  lines.push('', ...wrapped(document.legal, width))
  if (document.taller.mensajePie) lines.push(...wrapped(document.taller.mensajePie, width))
  return lines
}

export function crearPdfDocumento(document: DocumentoSnapshot, formato: FormatoDocumento) {
  const thermal = formato === 'TERMICO_80MM'
  const pageWidth = thermal ? 226.77 : 612
  const pageHeight = thermal ? Math.max(360, makeLines(document, true).length * 14 + 60) : 792
  const margin = thermal ? 16 : 48
  const fontSize = thermal ? 9 : 10
  const maxLines = Math.floor((pageHeight - margin * 2) / (fontSize + 5))
  const allLines = makeLines(document, thermal)
  const chunks: string[][] = []
  for (let index = 0; index < allLines.length; index += maxLines)
    chunks.push(allLines.slice(index, index + maxLines))
  const objects: Buffer[] = []
  const add = (value: string | Buffer) => {
    objects.push(Buffer.isBuffer(value) ? value : Buffer.from(value, 'latin1'))
    return objects.length
  }
  add('<< /Type /Catalog /Pages 2 0 R >>')
  add('')
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')
  const pageIds: number[] = []
  const contentIds: number[] = []
  for (const chunk of chunks) {
    const content = chunk
      .map((line, index) => {
        const y = pageHeight - margin - index * (fontSize + 5)
        return `BT /F1 ${fontSize} Tf ${margin} ${y} Td (${pdfText(line)}) Tj ET`
      })
      .join('\n')
    const contentBuffer = Buffer.from(content, 'latin1')
    const contentId = add(
      Buffer.concat([
        Buffer.from(`<< /Length ${contentBuffer.length} >>\nstream\n`, 'ascii'),
        contentBuffer,
        Buffer.from('\nendstream', 'ascii'),
      ]),
    )
    const pageId = add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`,
    )
    pageIds.push(pageId)
    contentIds.push(contentId)
  }
  void contentIds
  objects[1] = Buffer.from(
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`,
    'ascii',
  )
  const parts: Buffer[] = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'latin1')]
  const offsets = [0]
  let length = parts[0]!.length
  objects.forEach((object, index) => {
    offsets.push(length)
    const part = Buffer.concat([
      Buffer.from(`${index + 1} 0 obj\n`, 'ascii'),
      object,
      Buffer.from('\nendobj\n', 'ascii'),
    ])
    parts.push(part)
    length += part.length
  })
  const xrefOffset = length
  const xref = [
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`,
    ...offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`),
  ].join('')
  parts.push(
    Buffer.from(
      `${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`,
      'ascii',
    ),
  )
  return Buffer.concat(parts)
}

export function esFormatoDocumento(value: unknown): value is FormatoDocumento {
  return value === 'CARTA' || value === 'TERMICO_80MM'
}
