import { PermissionGuard } from './auth/PermissionGuard'
import { RolePermissionsPage } from './pages/RolePermissionsPage'
import { StaffUsersPage } from './pages/StaffUsersPage'
import { StaffAccessPage } from './pages/StaffAccessPage'
import { SettingsGeneralPage } from './pages/SettingsGeneralPage'
import { Route, Routes } from 'react-router-dom'
import { PublicLayout } from './layouts/PublicLayout'
import { AppointmentsPage } from './pages/AppointmentsPage'
import { AdminPage } from './pages/AdminPage'
import { HomePage } from './pages/HomePage'
import { LoginPage } from './pages/LoginPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { ServicesPage } from './pages/ServicesPage'
import { WorkOrdersPage } from './pages/WorkOrdersPage'
import { InventoryPage } from './pages/InventoryPage'
import { InventoryCategoriesPage } from './pages/InventoryCategoriesPage'
import { InventoryPartsPage } from './pages/InventoryPartsPage'
import { InventoryMovementsPage } from './pages/InventoryMovementsPage'
import { SalesPage } from './pages/SalesPage'
import { DirectSalePage } from './pages/DirectSalePage'
import { WorkOrderBillingPage } from './pages/WorkOrderBillingPage'
import { SalePaymentPage } from './pages/SalePaymentPage'
import { PaymentsPage } from './pages/PaymentsPage'
import { ReceivablesPage } from './pages/ReceivablesPage'
import { CashDeskPage } from './pages/CashDeskPage'
import { CashOpeningPage } from './pages/CashOpeningPage'
import { CashExpensePage } from './pages/CashExpensePage'
import { CashArqueoPage } from './pages/CashArqueoPage'
import { CashClosePage } from './pages/CashClosePage'
import { CashHistoryPage } from './pages/CashHistoryPage'
import { CashReportsPage } from './pages/CashReportsPage'

export function App() {
  return (
    <PermissionGuard><Routes>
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
      <Route path="/admin/inventario/repuestos" element={<InventoryPartsPage />} />
      <Route path="/admin/inventario/movimientos" element={<InventoryMovementsPage />} />
      <Route path="/admin/inventario/categorias" element={<InventoryCategoriesPage />} />
      <Route path="/admin/ventas" element={<SalesPage />} />
      <Route path="/admin/ventas/pagos" element={<PaymentsPage />} />
      <Route path="/admin/ventas/cuentas-por-cobrar" element={<ReceivablesPage />} />
      <Route path="/admin/ventas/cuentas-por-cobrar/clientes/:clienteId" element={<ReceivablesPage />} />
      <Route path="/admin/caja" element={<CashDeskPage />} />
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
    </Routes></PermissionGuard>
  )
}
