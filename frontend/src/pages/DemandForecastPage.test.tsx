// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { DemandForecastPage } from './DemandForecastPage'

const mocks = vi.hoisted(() => ({
  summary: vi.fn(),
  history: vi.fn(),
  predictions: vi.fn(),
  categories: vi.fn(),
  metrics: vi.fn(),
}))

vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({
    session: { access_token: 'admin-token' },
    employee: { id: 'admin-1', role: 'ADMINISTRADOR', displayName: 'Johan', email: null },
    employeeLoading: false,
    loading: false,
    signOut: vi.fn(),
  }),
}))
vi.mock('../components/AdminNavigation', () => ({
  AdminNavigation: () => <nav aria-label="Administración" />,
}))
vi.mock('../components/PageMetadata', () => ({ PageMetadata: () => null }))
vi.mock('../services/api', () => ({
  getDemandForecastSummary: mocks.summary,
  getDemandForecastHistory: mocks.history,
  getDemandForecastPredictions: mocks.predictions,
  getDemandForecastCategories: mocks.categories,
  getDemandForecastMetrics: mocks.metrics,
}))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('panel de inteligencia de inventario', () => {
  it('muestra el aviso experimental, indicadores, gráficas, métricas y predicciones filtrables', async () => {
    mocks.summary.mockResolvedValue({
      unidadesHistoricas: 4951,
      demandaProximoMes: 30,
      productosAnalizados: 2,
      productoMayorDemanda: { sku: 'REP-001', producto: 'Filtro aceite', demandaEstimada: 18 },
      modeloSeleccionado: 'Promedio móvil',
      mesPrediccion: '2026-11-01',
    })
    mocks.history.mockResolvedValue([
      {
        mes: '2026-09-01',
        sku: 'REP-001',
        producto: 'Filtro aceite',
        categoria: 'Filtros',
        cantidad_consumida: 11,
      },
      {
        mes: '2026-10-01',
        sku: 'REP-001',
        producto: 'Filtro aceite',
        categoria: 'Filtros',
        cantidad_consumida: 14,
      },
    ])
    mocks.predictions.mockResolvedValue([
      {
        sku: 'REP-001',
        producto: 'Filtro aceite',
        categoria: 'Filtros',
        ultimo_mes: '2026-10-01',
        consumo_ultimo_mes: 14,
        mes_prediccion: '2026-11-01',
        demanda_estimada: 18,
        variacion_porcentual: 28.57,
        modelo: 'Promedio móvil',
      },
      {
        sku: 'REP-002',
        producto: 'Pastillas',
        categoria: 'Frenos',
        ultimo_mes: '2026-10-01',
        consumo_ultimo_mes: 12,
        mes_prediccion: '2026-11-01',
        demanda_estimada: 12,
        variacion_porcentual: 0,
        modelo: 'Promedio móvil',
      },
    ])
    mocks.categories.mockResolvedValue([
      { categoria: 'Filtros', productos: 1, demanda_estimada: 18 },
      { categoria: 'Frenos', productos: 1, demanda_estimada: 12 },
    ])
    mocks.metrics.mockResolvedValue([
      {
        modelo: 'Promedio móvil',
        mae: 2,
        rmse: 3,
        mape_porcentaje: 10,
        casos_mape_excluidos: 2,
        casos_evaluados: 24,
        casos_mape_incluidos: 22,
      },
    ])

    render(
      <MemoryRouter>
        <DemandForecastPage />
      </MemoryRouter>,
    )
    expect(await screen.findByText(/Módulo experimental de Ciencia de Datos II/)).toBeTruthy()
    expect(screen.getByText('4,951')).toBeTruthy()
    expect(screen.getByRole('img', { name: 'Unidades consumidas por mes' })).toBeTruthy()
    expect(screen.getByRole('img', { name: /demanda total estimada/ })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Comparación de modelos' })).toBeTruthy()
    const table = screen.getByRole('table', { name: 'Predicciones estimadas por producto' })
    expect(within(table).getByText('Pastillas')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Categoría'), { target: { value: 'Filtros' } })
    expect(within(table).getByText('Filtro aceite')).toBeTruthy()
    expect(within(table).queryByText('Pastillas')).toBeNull()
  })

  it('muestra una respuesta recuperable cuando el API local no tiene resultados', async () => {
    mocks.summary.mockRejectedValue(new Error('Ejecuta el modelo local primero.'))
    render(
      <MemoryRouter>
        <DemandForecastPage />
      </MemoryRouter>,
    )
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByText('Ejecuta el modelo local primero.')).toBeTruthy()
  })
})
