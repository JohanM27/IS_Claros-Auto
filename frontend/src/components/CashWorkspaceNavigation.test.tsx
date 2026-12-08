// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { CashWorkspaceNavigation } from './CashWorkspaceNavigation'
import { cashSectionForPath, cashSections, isCashWorkspace } from './cashNavigation'

const mocks = vi.hoisted(() => ({ permissions: null as string[] | null }))
vi.mock('../auth/PermissionGuard', () => ({
  usePermissions: () => ({
    can: (code: string) => mocks.permissions === null || mocks.permissions.includes(code),
  }),
}))
beforeEach(() => {
  mocks.permissions = null
})
afterEach(cleanup)

describe('caja unificada', () => {
  it.each([
    ['/admin/caja', 'resumen'],
    ['/admin/caja/arqueo', 'resumen'],
    ['/admin/caja/apertura', 'resumen'],
    ['/admin/caja/cierre', 'resumen'],
    ['/admin/caja/venta-directa', 'operaciones'],
    ['/admin/caja/ventas/1/cobrar', 'operaciones'],
    ['/admin/caja/ordenes-finalizadas', 'operaciones'],
    ['/admin/caja/cuentas-por-cobrar/clientes/1', 'pendientes'],
    ['/admin/caja/historial/ventas', 'historial'],
    ['/admin/caja/cobros', 'historial'],
    ['/admin/caja/reportes', 'historial'],
    ['/admin/ventas', 'historial'],
  ])('mantiene %s dentro de la sección %s', (path, section) => {
    expect(cashSectionForPath(path)).toBe(section)
    expect(isCashWorkspace(path)).toBe(true)
  })

  it('muestra solo cuatro accesos principales y agrupa las consultas en Historial', () => {
    render(
      <MemoryRouter initialEntries={['/admin/caja/historial/ventas']}>
        <CashWorkspaceNavigation />
      </MemoryRouter>,
    )
    const main = screen.getByRole('navigation', { name: 'Secciones de caja' })
    expect(
      within(main)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Volver a mi caja', 'Vender y cobrar', 'Cuentas pendientes', 'Historial'])
    expect(within(main).getByRole('link', { name: 'Historial' }).getAttribute('aria-current')).toBe(
      'page',
    )
    const history = screen.getByRole('navigation', { name: 'Consultas de caja' })
    expect(within(history).getAllByRole('link')).toHaveLength(4)
    expect(within(history).getByRole('link', { name: 'Ventas' }).getAttribute('href')).toBe(
      '/admin/caja/historial/ventas',
    )
  })

  it('oculta accesos revocados y elige una entrada permitida', () => {
    mocks.permissions = ['pagos.ver']
    expect(cashSections((code) => mocks.permissions!.includes(code))).toEqual([
      { id: 'historial', label: 'Historial', to: '/admin/caja/cobros' },
    ])
    render(
      <MemoryRouter initialEntries={['/admin/caja/cobros']}>
        <CashWorkspaceNavigation />
      </MemoryRouter>,
    )
    const main = screen.getByRole('navigation', { name: 'Secciones de caja' })
    expect(within(main).getAllByRole('link')).toHaveLength(1)
    expect(screen.queryByRole('link', { name: 'Reportes' })).toBeNull()
  })
})
