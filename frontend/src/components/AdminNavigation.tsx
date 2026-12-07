import { Permission } from '../auth/PermissionGuard'
import { Link, NavLink } from 'react-router-dom'
import type { EmployeeIdentity } from '../services/api'

type AdminNavigationProps = {
  title: string
  employee: EmployeeIdentity | null
  onSignOut: () => void
}

const linkClassName = ({ isActive }: { isActive: boolean }) =>
  `rounded-md px-3 py-2 text-sm font-semibold ${
    isActive ? 'bg-blue-700 text-white' : 'text-slate-700 hover:bg-slate-100'
  }`

export function AdminNavigation({ title, employee, onSignOut }: AdminNavigationProps) {
  return (
    <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
      <div>
        <p className="text-sm font-bold uppercase tracking-widest text-blue-700">Claros Auto</p>
        <h1 className="mt-1 text-3xl font-black">{title}</h1>
        {employee && (
          <p className="mt-1 text-slate-600">
            {employee.displayName ?? employee.email} · {employee.role}
          </p>
        )}
      </div>
      <nav aria-label="Navegación administrativa" className="flex flex-wrap items-center gap-1">
        <Permission code="citas.ver"><NavLink to="/admin" end className={linkClassName}>
          Citas
        </NavLink></Permission>
        <Permission code="ordenes.ver"><NavLink to="/admin/ordenes" className={linkClassName}>
          Órdenes de trabajo
        </NavLink></Permission>
        <Permission code="inventario.ver"><NavLink to="/admin/inventario" end className={linkClassName}>
          Inventario
        </NavLink></Permission>
        <Permission code="ventas.ver"><NavLink to="/admin/ventas" className={linkClassName}>
          Ventas y facturación
        </NavLink></Permission>
        <Permission code="pagos.ver"><NavLink to="/admin/ventas/pagos" className={linkClassName}>
          Cobros
        </NavLink></Permission>
        <Permission code="cuentas.ver"><NavLink to="/admin/ventas/cuentas-por-cobrar" className={linkClassName}>
          Cuentas por cobrar
        </NavLink></Permission>
        <Permission code="caja.ver"><NavLink to="/admin/caja" className={linkClassName}>
          Caja
        </NavLink></Permission>
        <Permission code="inventario.editar"><NavLink to="/admin/inventario/categorias" className={linkClassName}>
          Categorías
        </NavLink></Permission>
        <NavLink to="/admin/perfil" className={linkClassName}>Mi perfil</NavLink>
        <Permission code="configuracion.ver"><details className="relative rounded-md border px-3 py-2"><summary className="cursor-pointer text-sm font-semibold">Configuración</summary><div className="absolute right-0 z-20 mt-3 flex min-w-56 flex-col gap-2 rounded border bg-white p-3 shadow-lg"><NavLink to="/admin/configuracion/general" className={linkClassName}>Configuración general</NavLink><Permission code="usuarios.ver"><NavLink to="/admin/configuracion/usuarios" className={linkClassName}>Usuarios</NavLink></Permission><Permission code="permisos.ver"><NavLink to="/admin/configuracion/permisos" className={linkClassName}>Roles y permisos</NavLink></Permission></div></details></Permission>
        <Link className="ml-2 rounded-md border border-slate-300 px-4 py-2 font-semibold" to="/">
          Ver sitio
        </Link>
        <button
          className="rounded-md bg-slate-900 px-4 py-2 font-semibold text-white"
          onClick={onSignOut}
        >
          Cerrar sesión
        </button>
      </nav>
    </header>
  )
}
