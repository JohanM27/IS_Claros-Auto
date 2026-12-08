// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CashSession } from '../services/api'
import { CashDailyActions } from './CashDailyActions'

const mocks = vi.hoisted(() => ({
  open: vi.fn(),
  close: vi.fn(),
  preview: vi.fn(),
  changed: vi.fn(),
  permissions: null as string[] | null,
}))
vi.mock('../services/api', () => ({
  openCashSession: mocks.open,
  closeCashSession: mocks.close,
  getCashClosePreview: mocks.preview,
}))
vi.mock('../auth/PermissionGuard', () => ({
  usePermissions: () => ({
    can: (code: string) => mocks.permissions === null || mocks.permissions.includes(code),
  }),
}))

const active = { id: 'session-1', numeroSesion: 'CAJ-001', fondoInicial: '100.00' } as CashSession
const preview = {
  sesionCajaId: active.id,
  saldoEsperado: '300.00',
  versionMovimientos: 'snapshot-1',
}
function view(session: CashSession | null = active, administrator = true) {
  return render(
    <MemoryRouter>
      <CashDailyActions
        token="token"
        activeSession={session}
        administrator={administrator}
        onChanged={mocks.changed}
      />
    </MemoryRouter>,
  )
}
beforeEach(() => {
  vi.resetAllMocks()
  mocks.permissions = null
  mocks.preview.mockResolvedValue(preview)
  mocks.changed.mockResolvedValue(undefined)
})
afterEach(cleanup)

describe('flujo diario simplificado de caja', () => {
  it('abre con un solo importe y conserva la clave al reintentar un fallo de red', async () => {
    mocks.open.mockRejectedValueOnce(new Error('Sin conexión')).mockResolvedValueOnce({})
    const user = userEvent.setup()
    view(null)
    await user.type(screen.getByLabelText('Efectivo inicial (L)'), '500.50')
    await user.click(screen.getByRole('button', { name: 'Abrir caja' }))
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Sin conexión')
    await user.click(screen.getByRole('button', { name: 'Abrir caja' }))
    await waitFor(() => expect(mocks.changed).toHaveBeenCalledOnce())
    expect(mocks.open.mock.calls[0][1]).toEqual(mocks.open.mock.calls[1][1])
    expect(mocks.open.mock.calls[0][1]).toMatchObject({
      modo: 'DIRECTO',
      fondoInicial: '500.50',
      claveIdempotencia: expect.any(String),
    })
  })

  it('revisa el importe y solo cierra después de una confirmación explícita', async () => {
    mocks.close.mockResolvedValue({
      data: { fondoInicial: '100.00', efectivoContado: '300.00', diferencia: '0.00' },
    })
    const user = userEvent.setup()
    view()
    await user.click(screen.getByRole('button', { name: 'Cerrar caja' }))
    await user.type(await screen.findByLabelText('Efectivo contado (L)'), '300')
    expect(screen.getByText('Caja cuadrada')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Revisar cierre' }))
    expect(mocks.close).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Confirmar cierre' }))
    expect(await screen.findByRole('heading', { name: 'Caja cerrada' })).toBeTruthy()
    expect(mocks.close).toHaveBeenCalledWith(
      'token',
      expect.objectContaining({
        modo: 'DIRECTO',
        sesionCajaId: 'session-1',
        efectivoContado: '300',
        versionMovimientos: 'snapshot-1',
        confirmarDiferencia: false,
      }),
    )
  })

  it('exige motivo y autorización para cerrar con diferencia', async () => {
    const user = userEvent.setup()
    view()
    await user.click(screen.getByRole('button', { name: 'Cerrar caja' }))
    await user.type(await screen.findByLabelText('Efectivo contado (L)'), '290')
    expect(screen.getByText(/Faltan/)).toBeTruthy()
    await user.type(
      screen.getByLabelText('¿Por qué hay una diferencia?'),
      'Diferencia revisada al contar.',
    )
    await user.click(screen.getByRole('button', { name: 'Revisar cierre' }))
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'Explica la diferencia y confirma su autorización antes de cerrar.',
    )
    expect(mocks.close).not.toHaveBeenCalled()
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Revisar cierre' }))
    expect(screen.getByRole('button', { name: 'Confirmar cierre' })).toBeTruthy()
  })

  it('bloquea la autorización de diferencias para recepción', async () => {
    const user = userEvent.setup()
    view(active, false)
    await user.click(screen.getByRole('button', { name: 'Cerrar caja' }))
    await user.type(await screen.findByLabelText('Efectivo contado (L)'), '290')
    await user.type(screen.getByLabelText('¿Por qué hay una diferencia?'), 'Revisar diferencia')
    await user.click(screen.getByRole('button', { name: 'Revisar cierre' }))
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'La diferencia requiere autorización del administrador.',
    )
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(mocks.close).not.toHaveBeenCalled()
  })

  it('consulta otra versión si los movimientos cambian y conserva el cierre sin confirmar', async () => {
    const user = userEvent.setup()
    view()
    await user.click(screen.getByRole('button', { name: 'Cerrar caja' }))
    await user.type(await screen.findByLabelText('Efectivo contado (L)'), '300')
    mocks.preview.mockResolvedValue({
      ...preview,
      saldoEsperado: '350.00',
      versionMovimientos: 'snapshot-2',
    })
    await user.click(screen.getByRole('button', { name: 'Actualizar saldo' }))
    expect(await screen.findByText(/Faltan/)).toBeTruthy()
    expect(mocks.close).not.toHaveBeenCalled()
  })

  it('oculta apertura y cierre si no hay permisos', () => {
    mocks.permissions = []
    view(null)
    expect(screen.queryByRole('button', { name: 'Abrir caja' })).toBeNull()
    expect(mocks.open).not.toHaveBeenCalled()
  })
})
