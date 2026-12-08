// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { pagePermission, Permission, PermissionGuard } from './PermissionGuard'
const { auth } = vi.hoisted(() => ({
  auth: {
    session: { access_token: 'token' },
    loading: false,
    employeeLoading: false,
    employee: { role: 'RECEPCIONISTA', permissions: ['citas.ver', 'ventas.ver'] },
  },
}))
vi.mock('./AuthContext', () => ({ useAuth: () => auth }))
afterEach(cleanup)
describe('guardia de permisos de interfaz', () => {
  it('mantiene los permisos de consulta de ventas dentro de caja', () => {
    expect(pagePermission('/admin/caja/historial/ventas')).toBe('ventas.ver')
    expect(pagePermission('/admin/caja/historial')).toBe('caja.ver')
    expect(pagePermission('/admin/caja/cobros')).toBe('pagos.ver')
    expect(pagePermission('/admin/caja/ventas/venta/cobrar')).toBe('pagos.registrar')
  })
  it('muestra acceso denegado en una URL directa restringida', () => {
    render(
      <MemoryRouter initialEntries={['/admin/configuracion/usuarios']}>
        <PermissionGuard>
          <p>Datos privados</p>
        </PermissionGuard>
      </MemoryRouter>,
    )
    expect(screen.getByRole('alert').textContent).toContain('Acceso denegado')
    expect(screen.queryByText('Datos privados')).toBeNull()
  })
  it('oculta acciones revocadas y conserva las autorizadas', () => {
    render(
      <>
        <Permission code="ventas.crear">
          <button>Nueva venta</button>
        </Permission>
        <Permission code="ventas.ver">
          <p>Listado autorizado</p>
        </Permission>
      </>,
    )
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText('Listado autorizado')).toBeTruthy()
  })
})
