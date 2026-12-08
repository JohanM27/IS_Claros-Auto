import { lazy, Suspense } from 'react'
import { PermissionGuard } from './auth/PermissionGuard'
import { StaffAccessPage } from './pages/StaffAccessPage'
import { Route, Routes } from 'react-router-dom'
import { PublicLayout } from './layouts/PublicLayout'
import { AppointmentsPage } from './pages/AppointmentsPage'
import { HomePage } from './pages/HomePage'
import { LoginPage } from './pages/LoginPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { ServicesPage } from './pages/ServicesPage'

const RolePermissionsPage = lazy(() => import('./pages/RolePermissionsPage').then(({ RolePermissionsPage }) => ({ default: RolePermissionsPage })))
const StaffUsersPage = lazy(() => import('./pages/StaffUsersPage').then(({ StaffUsersPage }) => ({ default: StaffUsersPage })))
const SettingsGeneralPage = lazy(() => import('./pages/SettingsGeneralPage').then(({ SettingsGeneralPage }) => ({ default: SettingsGeneralPage })))
const AdminPage = lazy(() => import('./pages/AdminPage').then(({ AdminPage }) => ({ default: AdminPage })))
const WorkOrdersPage = lazy(() => import('./pages/WorkOrdersPage').then(({ WorkOrdersPage }) => ({ default: WorkOrdersPage })))
const InventoryPage = lazy(() => import('./pages/InventoryPage').then(({ InventoryPage }) => ({ default: InventoryPage })))
const InventoryCategoriesPage = lazy(() => import('./pages/InventoryCategoriesPage').then(({ InventoryCategoriesPage }) => ({ default: InventoryCategoriesPage })))
const InventoryPartsPage = lazy(() => import('./pages/InventoryPartsPage').then(({ InventoryPartsPage }) => ({ default: InventoryPartsPage })))
const InventoryMovementsPage = lazy(() => import('./pages/InventoryMovementsPage').then(({ InventoryMovementsPage }) => ({ default: InventoryMovementsPage })))
const SalesPage = lazy(() => import('./pages/SalesPage').then(({ SalesPage }) => ({ default: SalesPage })))
const DirectSalePage = lazy(() => import('./pages/DirectSalePage').then(({ DirectSalePage }) => ({ default: DirectSalePage })))
const WorkOrderBillingPage = lazy(() => import('./pages/WorkOrderBillingPage').then(({ WorkOrderBillingPage }) => ({ default: WorkOrderBillingPage })))
const SalePaymentPage = lazy(() => import('./pages/SalePaymentPage').then(({ SalePaymentPage }) => ({ default: SalePaymentPage })))
const PaymentsPage = lazy(() => import('./pages/PaymentsPage').then(({ PaymentsPage }) => ({ default: PaymentsPage })))
const ReceivablesPage = lazy(() => import('./pages/ReceivablesPage').then(({ ReceivablesPage }) => ({ default: ReceivablesPage })))
const CashDeskPage = lazy(() => import('./pages/CashDeskPage').then(({ CashDeskPage }) => ({ default: CashDeskPage })))
const CashOpeningPage = lazy(() => import('./pages/CashOpeningPage').then(({ CashOpeningPage }) => ({ default: CashOpeningPage })))
const CashExpensePage = lazy(() => import('./pages/CashExpensePage').then(({ CashExpensePage }) => ({ default: CashExpensePage })))
const CashArqueoPage = lazy(() => import('./pages/CashArqueoPage').then(({ CashArqueoPage }) => ({ default: CashArqueoPage })))
const CashClosePage = lazy(() => import('./pages/CashClosePage').then(({ CashClosePage }) => ({ default: CashClosePage })))
const CashHistoryPage = lazy(() => import('./pages/CashHistoryPage').then(({ CashHistoryPage }) => ({ default: CashHistoryPage })))
const CashReportsPage = lazy(() => import('./pages/CashReportsPage').then(({ CashReportsPage }) => ({ default: CashReportsPage })))
const DemandForecastPage = lazy(() => import('./pages/DemandForecastPage').then(({ DemandForecastPage }) => ({ default: DemandForecastPage })))

export function App() {
  return (
    <PermissionGuard><Suspense fallback={<main role="status" className="p-8">Cargando página…</main>}><Routes>
      <Route path="/admin/configuracion/permisos" element={<RolePermissionsPage />} />
      <Route path="/admin/configuracion/usuarios" element={<StaffUsersPage />} />
      <Route path="/admin/perfil" element={<StaffUsersPage personal />} />
      <Route path="/acceso-personal" element={<StaffAccessPage />} />
      <Route path="/admin/configuracion/general" element={<SettingsGeneralPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/admin" element={<AdminPage />} />
      <Route path="/admin/ordenes" element={<WorkOrdersPage />} />
      <Route path="/admin/ordenes/nueva" element={<WorkOrdersPage />} />
      <Route path="/admin/ordenes/:id" element={<WorkOrdersPage />} />
      <Route path="/admin/inventario" element={<InventoryPage />} />
      <Route path="/admin/inteligencia-inventario" element={<DemandForecastPage />} />
      <Route path="/admin/inventario/repuestos" element={<InventoryPartsPage />} />
      <Route path="/admin/inventario/movimientos" element={<InventoryMovementsPage />} />
      <Route path="/admin/inventario/categorias" element={<InventoryCategoriesPage />} />
      <Route path="/admin/ventas" element={<SalesPage />} />
      <Route path="/admin/ventas/pagos" element={<PaymentsPage />} />
      <Route path="/admin/ventas/cuentas-por-cobrar" element={<ReceivablesPage />} />
      <Route path="/admin/ventas/cuentas-por-cobrar/clientes/:clienteId" element={<ReceivablesPage />} />
      <Route path="/admin/caja" element={<CashDeskPage />} />
      <Route path="/admin/caja/venta-directa" element={<DirectSalePage />} />
      <Route path="/admin/caja/ventas/:id" element={<DirectSalePage />} />
      <Route path="/admin/caja/ventas/:ventaId/cobrar" element={<SalePaymentPage />} />
      <Route path="/admin/caja/ordenes-finalizadas" element={<WorkOrderBillingPage />} />
      <Route path="/admin/caja/facturar-orden/:ordenId" element={<WorkOrderBillingPage />} />
      <Route path="/admin/caja/cobros" element={<PaymentsPage />} />
      <Route path="/admin/caja/cuentas-por-cobrar" element={<ReceivablesPage />} />
      <Route path="/admin/caja/cuentas-por-cobrar/clientes/:clienteId" element={<ReceivablesPage />} />
      <Route path="/admin/caja/apertura" element={<CashOpeningPage />} />
      <Route path="/admin/caja/egresos" element={<CashExpensePage />} />
      <Route path="/admin/caja/arqueo" element={<CashArqueoPage />} />
      <Route path="/admin/caja/cierre" element={<CashClosePage />} />
      <Route path="/admin/caja/historial" element={<CashHistoryPage />} />
      <Route path="/admin/caja/reportes" element={<CashReportsPage />} />
      <Route path="/admin/ventas/:ventaId/cobrar" element={<SalePaymentPage />} />
      <Route path="/admin/ventas/nueva" element={<DirectSalePage />} />
      <Route path="/admin/ventas/ordenes" element={<WorkOrderBillingPage />} />
      <Route path="/admin/ventas/facturar-orden/:ordenId" element={<WorkOrderBillingPage />} />
      <Route path="/admin/ventas/:id" element={<DirectSalePage />} />
      <Route element={<PublicLayout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/servicios" element={<ServicesPage />} />
        <Route path="/citas" element={<AppointmentsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes></Suspense></PermissionGuard>
  )
}
