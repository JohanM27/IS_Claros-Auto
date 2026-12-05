import { inflateRawSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { crearXlsx } from './xlsx.js'

function unzipLocalFiles(archive: Buffer) {
  const files: string[] = []
  let offset = 0
  while (archive.readUInt32LE(offset) === 0x04034b50) {
    const compressedSize = archive.readUInt32LE(offset + 18)
    const nameLength = archive.readUInt16LE(offset + 26)
    const extraLength = archive.readUInt16LE(offset + 28)
    const contentStart = offset + 30 + nameLength + extraLength
    files.push(inflateRawSync(archive.subarray(contentStart, contentStart + compressedSize)).toString('utf8'))
    offset = contentStart + compressedSize
  }
  return files
}

describe('exportación XLSX', () => {
  it('genera un libro Office Open XML con contenido escapado como texto, nunca como fórmula', () => {
    const file = crearXlsx('Historial', [['Producto', 'Referencia'], ['Filtro <aceite>', '=HYPERLINK("https://bad.test")']])
    expect(file.subarray(0, 2).toString()).toBe('PK')
    const contents = unzipLocalFiles(file).join('\n')
    expect(contents).toContain('<workbook')
    expect(contents).toContain('<worksheet')
    expect(contents).toContain('Filtro &lt;aceite&gt;')
    expect(contents).toContain('=HYPERLINK')
    expect(contents).not.toContain('<f>')
  })
})
