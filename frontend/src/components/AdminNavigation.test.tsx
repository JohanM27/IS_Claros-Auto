// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AdminNavigation } from './AdminNavigation'

vi.mock('../auth/PermissionGuard', () => ({
  Permission: ({ children }: { children: ReactNode }) => children,
  usePermissions: () => ({ can: () => true, permissions: [] }),
}))

afterEach(cleanup)

describe('navegación administrativa móvil', () => {
  it('abre el menú con teclado y lo cierra al elegir una sección', async () => {
    const user = userEvent.setup()
    render(<MemoryRouter><AdminNavigation title="Panel" employee={null} onSignOut={vi.fn()} /></MemoryRouter>)

    const toggle = screen.getByRole('button', { name: 'Menú' })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    toggle.focus()
    await user.keyboard('{Enter}')
    expect(toggle.getAttribute('aria-expanded')).toBe('true')

    const nav = screen.getByRole('navigation', { name: 'Navegación administrativa' })
    await user.click(within(nav).getByText('Ventas', { selector: 'summary' }))
    await user.click(within(nav).getByRole('link', { name: 'Ventas y facturación' }))
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
  })
})
