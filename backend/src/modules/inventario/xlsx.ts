import { deflateRawSync } from 'node:zlib'

type Worksheet = { name: string; rows: readonly (readonly unknown[])[] }

const encoder = new TextEncoder()
const crcTable = Array.from({ length: 256 }, (_, index) => {
  let value = index
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
  return value >>> 0
})

function crc32(data: Uint8Array) {
  let value = 0xffffffff
  for (const byte of data) value = crcTable[(value ^ byte) & 0xff]! ^ (value >>> 8)
  return (value ^ 0xffffffff) >>> 0
}

function xml(value: unknown) {
  return Array.from(String(value ?? '')).filter((character) => {
    const point = character.codePointAt(0)!
    return point === 9 || point === 10 || point === 13 || point >= 32
  }).join('')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

function columnName(index: number) {
  let value = index + 1
  let name = ''
  while (value > 0) {
    const digit = (value - 1) % 26
    name = String.fromCharCode(65 + digit) + name
    value = Math.floor((value - 1) / 26)
  }
  return name
}

function worksheetXml(rows: Worksheet['rows']) {
  const content = rows
    .map(
      (row, rowIndex) =>
        `<row r="${rowIndex + 1}">${row
          .map((value, columnIndex) => {
            const reference = `${columnName(columnIndex)}${rowIndex + 1}`
            return `<c r="${reference}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`
          })
          .join('')}</row>`,
    )
    .join('')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${content}</sheetData></worksheet>`
}

function zip(files: Array<{ name: string; content: string }>) {
  const localParts: Uint8Array[] = []
  const centralParts: Uint8Array[] = []
  let offset = 0
  const put16 = (view: DataView, at: number, value: number) => view.setUint16(at, value, true)
  const put32 = (view: DataView, at: number, value: number) => view.setUint32(at, value, true)

  for (const file of files) {
    const name = encoder.encode(file.name)
    const plain = encoder.encode(file.content)
    const compressed = deflateRawSync(plain)
    const checksum = crc32(plain)
    const localHeader = new Uint8Array(30 + name.length)
    const localView = new DataView(localHeader.buffer)
    put32(localView, 0, 0x04034b50)
    put16(localView, 4, 20)
    put16(localView, 8, 8)
    put32(localView, 14, checksum)
    put32(localView, 18, compressed.length)
    put32(localView, 22, plain.length)
    put16(localView, 26, name.length)
    localHeader.set(name, 30)
    localParts.push(localHeader, compressed)

    const central = new Uint8Array(46 + name.length)
    const centralView = new DataView(central.buffer)
    put32(centralView, 0, 0x02014b50)
    put16(centralView, 4, 20)
    put16(centralView, 6, 20)
    put16(centralView, 10, 8)
    put32(centralView, 16, checksum)
    put32(centralView, 20, compressed.length)
    put32(centralView, 24, plain.length)
    put16(centralView, 28, name.length)
    put32(centralView, 42, offset)
    central.set(name, 46)
    centralParts.push(central)
    offset += localHeader.length + compressed.length
  }

  const centralSize = centralParts.reduce((sum, item) => sum + item.length, 0)
  const end = new Uint8Array(22)
  const endView = new DataView(end.buffer)
  put32(endView, 0, 0x06054b50)
  put16(endView, 8, files.length)
  put16(endView, 10, files.length)
  put32(endView, 12, centralSize)
  put32(endView, 16, offset)
  return Buffer.concat([...localParts, ...centralParts, end])
}

export function crearXlsx(sheetName: string, rows: Worksheet['rows']) {
  const safeName = Array.from(sheetName).map((character) => '\\/*?:[]'.includes(character) ? ' ' : character).join('').slice(0, 31)
  const files = [
    {
      name: '[Content_Types].xml',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    },
    {
      name: '_rels/.rels',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    },
    {
      name: 'xl/workbook.xml',
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${xml(safeName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    },
    { name: 'xl/worksheets/sheet1.xml', content: worksheetXml(rows) },
  ]
  return zip(files)
}
