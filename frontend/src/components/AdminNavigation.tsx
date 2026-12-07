import { useState } from 'react'
import { Permission } from '../auth/PermissionGuard'
import { Link, NavLink } from 'react-router-dom'
import type { EmployeeIdentity } from '../services/api'

type AdminNavigationProps = {
  title: string
  employee: EmployeeIdentity | null
  onSignOut: () => void
}

const linkClassName = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-11 items-center rounded-md px-3 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${
    isActive ? 'bg-blue-700 text-white' : 'text-slate-700 hover:bg-slate-100'
  }`

export function AdminNavigation({ title, employee, onSignOut }: AdminNavigationProps) {
  const [menuOpen, setMenuOpen] = useState(false)

  return (
    <header className="admin-header mb-8 flex flex-wrap items-center justify-between gap-4">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-3">
          <img src="/images/claros-auto-logo.jpg" alt="" className="admin-header__logo" />
          <div>
            <p className="text-xs font-bold uppercase tracking-[.15em] text-red-700">
              Claros Auto · Taller
            </p>
            <h1 className="mt-1 text-2xl font-black tracking-tight sm:text-3xl">{title}</h1>
          </div>
        </div>
        {employee && (
          <p className="mt-1 break-words text-slate-600">
            {employee.displayName ?? employee.email} · {employee.role}
          </p>
        )}
      </div>
      <button
        type="button"
        aria-controls="admin-navigation"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((open) => !open)}
        className="button button--menu md:hidden"
      >
        {menuOpen ? 'Cerrar menú' : 'Menú'}
      </button>
      <nav
        id="admin-navigation"
        aria-label="Navegación administrativa"
        onClick={(event) => {
          if ((event.target as HTMLElement).closest('a')) setMenuOpen(false)
        }}
        className={`admin-nav ${menuOpen ? 'flex' : 'hidden'} w-full flex-col gap-1 md:flex md:w-auto md:flex-row md:flex-wrap md:items-center`}
      >
        <Permission code="citas.ver">
          <NavLink to="/admin" end className={linkClassName}>
            Citas
          </NavLink>
        </Permission>
        <Permission code="ordenes.ver">
          <NavLink to="/admin/ordenes" className={linkClassName}>
            Órdenes de trabajo
          </NavLink>
        </Permission>
        <Permission code="inventario.ver">
          <NavLink to="/admin/inventario" end className={linkClassName}>
            Inventario
          </NavLink>
        </Permission>
        <Permission code="ventas.ver">
          <NavLink to="/admin/ventas" className={linkClassName}>
            Ventas y facturación
          </NavLink>
        </Permission>
        <Permission code="pagos.ver">
          <NavLink to="/admin/ventas/pagos" className={linkClassName}>
            Cobros
          </NavLink>
        </Permission>
        <Permission code="cuentas.ver">
          <NavLink to="/admin/ventas/cuentas-por-cobrar" className={linkClassName}>
            Cuentas por cobrar
          </NavLink>
        </Permission>
        <Permission code="caja.ver">
          <NavLink to="/admin/caja" className={linkClassName}>
            Caja
          </NavLink>
        </Permission>
        <Permission code="inventario.editar">
          <NavLink to="/admin/inventario/categorias" className={linkClassName}>
            Categorías
          </NavLink>
        </Permission>
        <NavLink to="/admin/perfil" className={linkClassName}>
          Mi perfil
        </NavLink>
        <Permission code="configuracion.ver">
          <details className="relative rounded-md border px-3 py-2">
            <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">
              Configuración
            </summary>
            <div className="z-20 mt-3 flex min-w-0 flex-col gap-2 rounded border bg-white p-3 shadow-lg md:absolute md:right-0 md:min-w-56">
              <NavLink to="/admin/configuracion/general" className={linkClassName}>
                Configuración general
              </NavLink>
              <Permission code="usuarios.ver">
                <NavLink to="/admin/configuracion/usuarios" className={linkClassName}>
                  Usuarios
                </NavLink>
              </Permission>
              <Permission code="permisos.ver">
                <NavLink to="/admin/configuracion/permisos" className={linkClassName}>
                  Roles y permisos
                </NavLink>
              </Permission>
            </div>
          </details>
        </Permission>
        <Link
          className="flex min-h-11 items-center rounded-md border border-slate-300 px-4 py-2 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
          to="/"
        >
          Ver sitio
        </Link>
        <button
          className="min-h-11 rounded-md bg-slate-900 px-4 py-2 font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
          onClick={onSignOut}
        >
          Cerrar sesión
        </button>
      </nav>
    </header>
  )
}
