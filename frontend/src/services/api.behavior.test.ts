import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ApiError,
  downloadCashClosePdf,
  downloadCashHistoryExport,
  exportInventoryMovements,
  exportSalesHistory,
  getAdminInventorySummary,
  getAdminWorkOrders,
  getCommercialDocumentPdf,
  getEmployeeIdentity,
  getServices,
} from './api'

afterEach(() => vi.unstubAllGlobals())

describe('contrato de errores de la API', () => {
  it('distingue una falla de conexión de una respuesta JSON inválida', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    await expect(getServices()).rejects.toMatchObject({
      name: 'ApiError',
      status: 0,
      message: 'No fue posible conectar con el taller. Intenta de nuevo más tarde.',
    })

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => { throw new SyntaxError('invalid JSON') },
    }))
    await expect(getServices()).rejects.toMatchObject({
      status: 200,
      message: 'El servidor devolvió una respuesta inesperada.',
    })
  })

  it('conserva los errores de campos y refresca permisos ante un 403 administrativo', async () => {
    const dispatchEvent = vi.fn()
    vi.stubGlobal('window', { dispatchEvent })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      json: async () => ({ error: {
        message: 'Sin permiso',
        details: { fieldErrors: { estado: ['No autorizado'] }, code: 'FORBIDDEN' },
      } }),
    }))

    await expect(getAdminInventorySummary('token')).rejects.toMatchObject({
      status: 403,
      message: 'Sin permiso',
      fieldErrors: { estado: ['No autorizado'] },
      details: { code: 'FORBIDDEN' },
    })
    expect(dispatchEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'claros-permissions-refresh' }))

    await expect(getEmployeeIdentity('token')).rejects.toBeInstanceOf(ApiError)
    expect(dispatchEvent).toHaveBeenCalledTimes(1)
  })

  it('comparte una lectura simultánea y vuelve a consultar tras resolverla', async () => {
    let resolveFetch!: (value: unknown) => void
    const pending = new Promise((resolve) => { resolveFetch = resolve })
    const fetchMock = vi.fn().mockReturnValue(pending)
    vi.stubGlobal('fetch', fetchMock)

    const first = getAdminWorkOrders('token')
    const second = getAdminWorkOrders('token')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    resolveFetch({ ok: true, status: 200, json: async () => ({ data: [], pagination: {} }) })
    await expect(Promise.all([first, second])).resolves.toEqual([
      { data: [], pagination: {} },
      { data: [], pagination: {} },
    ])
    await getAdminWorkOrders('token')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

describe('exportaciones autenticadas', () => {
  it('excluye la paginación al exportar ventas y comunica el fallo del servidor', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 503 })
    vi.stubGlobal('fetch', fetchMock)
    await expect(exportSalesHistory('token', { q: 'Frenos', page: 2, pageSize: 10 })).rejects.toMatchObject({
      status: 503,
      message: 'No se pudo exportar el historial de ventas.',
    })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/ventas/exportar?q=Frenos',
      { headers: { Authorization: 'Bearer token' } },
    )
  })

  it('descarga el historial de ventas y revoca la URL temporal', async () => {
    const anchor = { href: '', download: '', click: vi.fn() }
    const createObjectURL = vi.fn().mockReturnValue('blob:sales-export')
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      blob: async () => new Blob(['sales']),
    }))
    vi.stubGlobal('document', { createElement: vi.fn().mockReturnValue(anchor) })
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL })

    await exportSalesHistory('token', { q: 'Frenos' })
    expect(anchor.download).toBe('claros-auto-historial-ventas.xlsx')
    expect(anchor.href).toBe('blob:sales-export')
    expect(anchor.click).toHaveBeenCalledOnce()
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:sales-export')
  })

  it('devuelve el PDF autorizado y codifica el identificador del documento', async () => {
    const pdf = new Blob(['PDF'], { type: 'application/pdf' })
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, blob: async () => pdf })
    vi.stubGlobal('fetch', fetchMock)
    await expect(getCommercialDocumentPdf('token', 'doc/1', 'CARTA')).resolves.toBe(pdf)
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/ventas/documentos/doc%2F1/pdf?formato=CARTA',
      { headers: { Authorization: 'Bearer token' } },
    )
  })

  it('descarga el archivo de caja con nombre y libera su URL temporal', async () => {
    const click = vi.fn()
    const anchor = { href: '', download: '', click }
    const createObjectURL = vi.fn().mockReturnValue('blob:cash-export')
    const revokeObjectURL = vi.fn()
    const setTimeout = vi.fn((callback: () => void) => { callback(); return 1 })
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      blob: async () => new Blob(['report']),
    })
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('document', { createElement: vi.fn().mockReturnValue(anchor) })
    vi.stubGlobal('window', { setTimeout })
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL })

    await downloadCashHistoryExport('token', 'movimientos', 'xlsx', { desde: '2026-12-01' })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/caja/exportar?tipo=movimientos&formato=xlsx&desde=2026-12-01',
      { headers: { Authorization: 'Bearer token' } },
    )
    expect(anchor.download).toBe('caja-movimientos.xlsx')
    expect(anchor.href).toBe('blob:cash-export')
    expect(click).toHaveBeenCalledOnce()
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:cash-export')
  })

  it('propaga el error de red y el detalle del servidor al descargar un cierre', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    await expect(downloadCashClosePdf('token', 'caja/1', 'carta')).rejects.toMatchObject({
      status: 0,
      message: 'No fue posible conectar con el taller. Intenta de nuevo más tarde.',
    })

    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 409,
      json: async () => ({ error: { message: 'Cierre no disponible' } }),
    })
    vi.stubGlobal('fetch', fetchMock)
    await expect(downloadCashClosePdf('token', 'caja/1', 'carta')).rejects.toMatchObject({
      status: 409,
      message: 'Cierre no disponible',
    })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/caja/sesiones/caja%2F1/comprobante/pdf?formato=carta',
      { headers: { Authorization: 'Bearer token' } },
    )
  })

  it('exporta movimientos de inventario con filtros y un archivo reutilizable', async () => {
    const anchor = { href: '', download: '', click: vi.fn() }
    const createObjectURL = vi.fn().mockReturnValue('blob:inventory-export')
    const revokeObjectURL = vi.fn()
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      blob: async () => new Blob(['inventory']),
    })
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('document', { createElement: vi.fn().mockReturnValue(anchor) })
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL })

    await exportInventoryMovements('token', { tipoMovimiento: 'ENTRADA', q: 'aceite' })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/admin/inventario/movimientos/exportar?tipoMovimiento=ENTRADA&q=aceite',
      { headers: { Authorization: 'Bearer token' } },
    )
    expect(anchor.download).toBe('claros-auto-historial-inventario.xlsx')
    expect(anchor.href).toBe('blob:inventory-export')
    expect(anchor.click).toHaveBeenCalledOnce()
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:inventory-export')
  })
})
