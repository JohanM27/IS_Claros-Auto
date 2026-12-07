import { deflateRawSync } from 'node:zlib'

function xmlEscape(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;')
}

function crc32(data: Buffer) {
  let crc = 0xffffffff
  for (const byte of data) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function zip(entries: { name: string; content: string }[]) {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8')
    const raw = Buffer.from(entry.content, 'utf8')
    const compressed = deflateRawSync(raw)
    const checksum = crc32(raw)
    const local = Buffer.alloc(30 + name.length)
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8)
    local.writeUInt32LE(checksum, 14); local.writeUInt32LE(compressed.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(name.length, 26); name.copy(local, 30)
    locals.push(local, compressed)
    const central = Buffer.alloc(46 + name.length)
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(8, 10)
    central.writeUInt32LE(checksum, 16); central.writeUInt32LE(compressed.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(name.length, 28); central.writeUInt32LE(0, 38); central.writeUInt32LE(offset, 42); name.copy(central, 46)
    centrals.push(central)
    offset += local.length + compressed.length
  }
  const centralBytes = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(centralBytes.length, 12); end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, centralBytes, end])
}

function excelColumn(index: number) {
  let value = index + 1
  let column = ''
  while (value > 0) { const remainder = (value - 1) % 26; column = String.fromCharCode(65 + remainder) + column; value = Math.floor((value - 1) / 26) }
  return column
}

export function createXlsx(title: string, headers: string[], rows: unknown[][]) {
  const values = [headers, ...rows].slice(0, 5001)
  const sheetRows = values.map((row, rowIndex) => `<row r="${rowIndex + 1}">${row.map((cell, column) => {
    let value = cell === null || cell === undefined ? '' : String(cell)
    if (/^[\s]*[=+\-@\t\r]/.test(value)) value = `'${value}`
    return `<c r="${excelColumn(column)}${rowIndex + 1}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(value)}</t></is></c>`
  }).join('')}</row>`).join('')
  const sheetName = xmlEscape(title.slice(0, 31).replaceAll('\\', ' ').replaceAll('/', ' ').replaceAll('?', ' ').replaceAll('*', ' ').replaceAll('[', ' ').replaceAll(']', ' ').replaceAll(':', ' ')) || 'Reporte'
  return zip([
    { name: '[Content_Types].xml', content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>' },
    { name: '_rels/.rels', content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { name: 'xl/workbook.xml', content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${sheetName}" sheetId="1" r:id="rId1"/></sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>' },
    { name: 'xl/worksheets/sheet1.xml', content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>` },
  ])
}

function pdfEscape(value: string) {
  return Array.from(value.normalize('NFC')).map((char) => {
    const code = char.codePointAt(0) ?? 32
    if (char === '\\' || char === '(' || char === ')') return `\\${char}`
    if (code >= 32 && code <= 126) return char
    return code <= 255 ? `\\${code.toString(8).padStart(3, '0')}` : '?'
  }).join('')
}

export function createTablePdf(title: string, lines: string[]) {
  const allLines = [title, 'CLAROS AUTO · Reporte interno', ...lines].slice(0, 5005)
  const pages = Array.from({ length: Math.max(1, Math.ceil(allLines.length / 48)) }, (_, index) => allLines.slice(index * 48, (index + 1) * 48))
  const fontId = 3 + pages.length * 2
  const objects = [Buffer.from('<< /Type /Catalog /Pages 2 0 R >>', 'ascii'), Buffer.from(`<< /Type /Pages /Kids [${pages.map((_, i) => `${3 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`, 'ascii')]
  pages.forEach((page, index) => {
    const pageId = 3 + index * 2
    const streamId = pageId + 1
    const stream = Buffer.from(page.map((line, lineIndex) => `BT /F1 9 Tf 40 ${790 - lineIndex * 15} Td (${pdfEscape(line.slice(0, 115))}) Tj ET`).join('\n'), 'latin1')
    objects.push(Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${streamId} 0 R >>`, 'ascii'))
    objects.push(Buffer.concat([Buffer.from(`<< /Length ${stream.length} >>\nstream\n`, 'ascii'), stream, Buffer.from('\nendstream', 'ascii')]))
  })
  objects.push(Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', 'ascii'))
  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n', 'ascii')]
  const offsets = [0]
  let length = chunks[0]!.length
  objects.forEach((object, index) => { offsets.push(length); const part = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`, 'ascii'), object, Buffer.from('\nendobj\n', 'ascii')]); chunks.push(part); length += part.length })
  const xref = length
  chunks.push(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`, 'ascii'))
  return Buffer.concat(chunks)
}
