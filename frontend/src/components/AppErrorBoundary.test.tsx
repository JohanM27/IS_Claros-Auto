// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { AppErrorBoundary } from './AppErrorBoundary'

afterEach(cleanup)

it('muestra una recuperación cuando falla el render', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  function CrashingPage(): never {
    throw new Error('dato privado')
  }
  try {
    render(
      <AppErrorBoundary>
        <CrashingPage />
      </AppErrorBoundary>,
    )
    expect(screen.getByRole('heading', { name: 'No se pudo mostrar esta página' })).toBeTruthy()
    expect(screen.queryByText('dato privado')).toBeNull()
  } finally {
    error.mockRestore()
  }
})
