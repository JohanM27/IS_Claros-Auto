import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { effectivePermissions } from '../../../backend/src/modules/auth/permissions.catalog'
import { useAuth } from './AuthContext'
export function usePermissions() {
  const { employee } = useAuth()
  const permissions = employee?.permissions ?? effectivePermissions(employee?.role ?? '')
  return { can: (code: string) => permissions.includes(code), permissions }
}
export function Permission({ code, children }: { code: string; children: ReactNode }) {
  const { can } = usePermissions()
  return can(code) ? children : null
}
export function pagePermission(path: string): string | null {
  if (!path.startsWith('/admin') || path === '/admin/perfil') return null
  if (path.startsWith('/admin/configuracion/usuarios')) return 'usuarios.ver'
  if (path.startsWith('/admin/configuracion/permisos')) return 'permisos.ver'
  if (path.startsWith('/admin/configuracion')) return 'configuracion.ver'
  if (path.startsWith('/admin/inteligencia-inventario')) return 'permisos.editar'
  if (path.startsWith('/admin/caja/reportes')) return 'reportes.ver_operativos'
  if (path.startsWith('/admin/caja/venta-directa')) return 'ventas.crear'
  if (path.startsWith('/admin/caja/ordenes-finalizadas') || path.startsWith('/admin/caja/facturar-orden/')) return 'ventas.confirmar'
  if (path.startsWith('/admin/caja/cobros')) return 'pagos.ver'
  if (path.startsWith('/admin/caja/cuentas-por-cobrar')) return 'cuentas.ver'
  if (path.startsWith('/admin/caja/ventas/') && path.endsWith('/cobrar')) return 'pagos.registrar'
  if (path.startsWith('/admin/caja/ventas/')) return 'ventas.ver'
  if (path.startsWith('/admin/caja'))
    return path.endsWith('/apertura')
      ? 'caja.abrir'
      : path.endsWith('/arqueo')
        ? 'caja.arqueo'
        : path.endsWith('/cierre')
          ? 'caja.cerrar'
          : path.endsWith('/egresos')
            ? 'caja.registrar_egreso'
            : 'caja.ver'
  if (path.startsWith('/admin/ventas/cuentas-por-cobrar')) return 'cuentas.ver'
  if (path.startsWith('/admin/ventas/pagos')) return 'pagos.ver'
  if (path.startsWith('/admin/ventas'))
    return path.endsWith('/nueva')
      ? 'ventas.crear'
      : path.endsWith('/cobrar')
        ? 'pagos.registrar'
        : path.includes('/facturar-orden/')
          ? 'ventas.confirmar'
          : 'ventas.ver'
  if (path.startsWith('/admin/inventario/categorias')) return 'inventario.editar'
  if (path.startsWith('/admin/inventario')) return 'inventario.ver'
  if (path.startsWith('/admin/ordenes'))
    return path.endsWith('/nueva') ? 'ordenes.crear' : 'ordenes.ver'
  return 'citas.ver'
}
export function PermissionGuard({ children }: { children: ReactNode }) {
  const location = useLocation()
  return location.pathname.startsWith('/admin') ? (
    <PrivatePermissionGuard>{children}</PrivatePermissionGuard>
  ) : (
    children
  )
}
function PrivatePermissionGuard({ children }: { children: ReactNode }) {
  const { session, loading, employeeLoading, employee } = useAuth(),
    location = useLocation(),
    { can } = usePermissions()
  if (loading || employeeLoading)
    return (
      <main className="p-8" role="status">
        Verificando acceso…
      </main>
    )
  if (!session) return <Navigate to="/login" replace state={{ from: location }} />
  const code = pagePermission(location.pathname)
  if (!employee || (code && !can(code)))
    return (
      <main className="p-8" role="alert">
        <h1 className="text-2xl font-bold">Acceso denegado</h1>
        <p>Tu cuenta no tiene permiso para esta pantalla.</p>
        <a className="text-blue-700 underline" href="/admin/perfil">
          Ir a mi perfil
        </a>
      </main>
    )
  return children
}
