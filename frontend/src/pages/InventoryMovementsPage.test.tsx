// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { InventoryMovementsPage } from './InventoryMovementsPage'

const mocks = vi.hoisted(() => ({
  session: { access_token: 'access-token' } as { access_token: string } | null,
  employee: { role: 'ADMINISTRADOR', displayName: 'Johan' } as {
    role: string
    displayName: string
  } | null,
  loading: false,
  employeeLoading: false,
  signOut: vi.fn(),
  list: vi.fn(),
  detail: vi.fn(),
  parts: vi.fn(),
  categories: vi.fn(),
  entry: vi.fn(),
  exit: vi.fn(),
}))

vi.mock('../auth/AuthContext', () => ({ useAuth: () => mocks }))
vi.mock('../services/api', () => ({
  createInventoryEntry: mocks.entry,
  createInventoryExit: mocks.exit,
  getInventoryMovement: mocks.detail,
  getInventoryMovements: mocks.list,
  getInventoryParts: mocks.parts,
  getInventoryCategories: mocks.categories,
}))

const part = {
  id: 'a4f76ce5-b2ee-4d3e-b8b1-d85768831e6d',
  sku: 'REP-00001',
  nombre: 'Filtro de aceite',
  unidadMedida: 'UNIDAD',
  stockActual: '10.000',
  precioCompra: '180.00',
  activo: true,
  estadoDisponibilidad: 'DISPONIBLE' as const,
  cantidadParaSuperarMinimo: '0.000',
}
const page = { data: [], pagination: { page: 1, pageSize: 10, total: 0, totalPages: 1 } }

function renderPage() {
  return render(
    <MemoryRouter>
      <InventoryMovementsPage />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.session = { access_token: 'access-token' }
  mocks.employee = { role: 'ADMINISTRADOR', displayName: 'Johan' }
  mocks.loading = false
  mocks.employeeLoading = false
  mocks.list.mockResolvedValue(page)
  mocks.parts.mockResolvedValue({
    data: [part],
    pagination: { page: 1, pageSize: 10, total: 1, totalPages: 1 },
  })
  mocks.categories.mockResolvedValue({ data: [], pagination: { page: 1, pageSize: 100, total: 0, totalPages: 1 } })
  mocks.entry.mockResolvedValue({ id: 'movement-1' })
  mocks.exit.mockResolvedValue({ id: 'movement-2' })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('página de movimientos de inventario', () => {
  it('muestra el historial a recepción y reserva las acciones de escritura a administración', async () => {
    renderPage()
    expect(await screen.findByText('No hay movimientos para mostrar.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Registrar entrada' })).toBeTruthy()

    cleanup()
    mocks.employee = { role: 'RECEPCIONISTA', displayName: 'Recepción' }
    renderPage()
    expect(await screen.findByText('No hay movimientos para mostrar.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Registrar entrada' })).toBeNull()
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(2))
  })

  it('registra una entrada confirmada con clave idempotente y muestra vista previa de stock', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    vi.spyOn(crypto, 'randomUUID').mockReturnValue('1218d43a-1e71-4f80-aef0-227d53d52968')
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Registrar entrada' }))
    await user.type(screen.getByLabelText('Buscar repuesto activo *'), 'filtro')
    await waitFor(() => expect(mocks.parts).toHaveBeenCalled())
    await user.click(await screen.findByRole('button', { name: /REP-00001 · Filtro de aceite/ }))
    await user.selectOptions(screen.getByLabelText('Motivo *'), 'COMPRA')
    await user.type(screen.getByLabelText(/Cantidad/), '2')
    await user.type(screen.getByLabelText(/Costo unitario/), '180')
    expect(screen.getByText('12 UNIDAD')).toBeTruthy()
    const submit = screen.getByRole('button', { name: 'Confirmar movimiento' }) as HTMLButtonElement
    expect(submit.disabled).toBe(false)
    expect(
      Array.from((submit.form as HTMLFormElement).querySelectorAll(':invalid')).map((field) => ({
        html: field.outerHTML,
        message: (field as HTMLInputElement).validationMessage,
      })),
    ).toEqual([])
    await user.click(submit)
    expect(confirm).toHaveBeenCalled()
    await waitFor(() =>
      expect(mocks.entry).toHaveBeenCalledWith(
        'access-token',
        expect.objectContaining({
          repuestoId: part.id,
          motivo: 'COMPRA',
          cantidad: '2',
          costoUnitario: '180',
          claveIdempotencia: '1218d43a-1e71-4f80-aef0-227d53d52968',
        }),
      ),
    )
    expect(confirm).toHaveBeenCalled()
    expect(
      await screen.findByText('El movimiento se registró y las existencias se actualizaron.'),
    ).toBeTruthy()
  })
})
