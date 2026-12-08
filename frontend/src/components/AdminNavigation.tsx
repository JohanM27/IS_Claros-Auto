import { useState, type ReactNode } from 'react'
import { Permission, usePermissions } from '../auth/PermissionGuard'
import { Link, NavLink, useLocation } from 'react-router-dom'
import type { EmployeeIdentity } from '../services/api'

type AdminNavigationProps = {
  title: string
  employee: EmployeeIdentity | null
  onSignOut: () => void
}

const linkClassName = ({ isActive }: { isActive: boolean }) =>
  `admin-nav__link${isActive ? ' admin-nav__link--active' : ''}`

function NavigationGroup({
  title,
  path,
  relatedPath,
  children,
}: {
  title: string
  path: string
  relatedPath?: string
  children: ReactNode
}) {
  const { pathname } = useLocation()
  const isActive =
    pathname.startsWith(path) || Boolean(relatedPath && pathname.startsWith(relatedPath))

  return (
    <details
      className={`admin-nav__group${isActive ? ' admin-nav__group--active' : ''}`}
      open={isActive}
    >
      <summary>{title}</summary>
      <div className="admin-nav__menu">{children}</div>
    </details>
  )
}

export function AdminNavigation({ title, employee, onSignOut }: AdminNavigationProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const { can } = usePermissions()

  return (
    <>
      <header className="admin-header">
        <div className="admin-header__top">
          <div className="min-w-0">
            <div className="admin-header__identity">
              <img src="/images/claros-auto-logo.jpg" alt="" className="admin-header__logo" />
              <div className="min-w-0">
                <p className="admin-header__title">Claros Auto</p>
                <p className="admin-header__brand">Administración del taller</p>
              </div>
            </div>
            {employee && (
              <p className="admin-header__employee">
                {employee.displayName ?? employee.email} ·{' '}
                {employee.role === 'ADMINISTRADOR' ? 'Administrador' : 'Recepcionista'}
              </p>
            )}
          </div>
          <button
            type="button"
            aria-controls="admin-navigation"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
            className="button button--menu admin-nav__toggle md:hidden"
          >
            {menuOpen ? 'Cerrar menú' : 'Menú'}
          </button>
        </div>

        <nav
          id="admin-navigation"
          aria-label="Navegación administrativa"
          onClick={(event) => {
            if ((event.target as HTMLElement).closest('a')) setMenuOpen(false)
          }}
          className={`admin-nav ${menuOpen ? 'flex' : 'hidden'} md:flex`}
        >
          <Permission code="citas.ver">
            <NavLink to="/admin" end className={linkClassName}>
              Citas
            </NavLink>
          </Permission>
          <Permission code="ordenes.ver">
            <NavLink to="/admin/ordenes" className={linkClassName}>
              Órdenes
            </NavLink>
          </Permission>
          {(can('inventario.ver') || can('inventario.editar')) && (
            <NavigationGroup title="Inventario" path="/admin/inventario">
              <Permission code="inventario.ver">
                <NavLink to="/admin/inventario" end className={linkClassName}>
                  Resumen de inventario
                </NavLink>
                <NavLink to="/admin/inventario/repuestos" className={linkClassName}>
                  Repuestos
                </NavLink>
                <NavLink to="/admin/inventario/movimientos" className={linkClassName}>
                  Movimientos
                </NavLink>
              </Permission>
              <Permission code="inventario.editar">
                <NavLink to="/admin/inventario/categorias" className={linkClassName}>
                  Categorías
                </NavLink>
              </Permission>
            </NavigationGroup>
          )}
          {(can('caja.ver') ||
            can('ventas.ver') ||
            can('caja.abrir') ||
            can('caja.arqueo') ||
            can('caja.cerrar') ||
            can('caja.registrar_egreso') ||
            can('ventas.crear') ||
            can('ventas.confirmar') ||
            can('pagos.ver') ||
            can('pagos.registrar') ||
            can('cuentas.ver') ||
            can('reportes.ver_operativos')) && (
            <NavigationGroup title="Caja" path="/admin/caja" relatedPath="/admin/ventas">
              <Permission code="ventas.ver">
                <NavLink to="/admin/ventas" end className={linkClassName}>
                  Historial de ventas
                </NavLink>
              </Permission>
              <Permission code="caja.ver">
                <NavLink to="/admin/caja" end className={linkClassName}>
                  Resumen de caja
                </NavLink>
              </Permission>
              <Permission code="ventas.crear">
                <NavLink to="/admin/caja/venta-directa" className={linkClassName}>
                  Venta de productos
                </NavLink>
              </Permission>
              <Permission code="ventas.confirmar">
                <NavLink to="/admin/caja/ordenes-finalizadas" className={linkClassName}>
                  Órdenes finalizadas
                </NavLink>
              </Permission>
              <Permission code="pagos.ver">
                <NavLink to="/admin/caja/cobros" className={linkClassName}>
                  Cobros registrados
                </NavLink>
              </Permission>
              <Permission code="cuentas.ver">
                <NavLink to="/admin/caja/cuentas-por-cobrar" className={linkClassName}>
                  Cuentas por cobrar
                </NavLink>
              </Permission>
              <Permission code="caja.abrir">
                <NavLink to="/admin/caja/apertura" className={linkClassName}>
                  Apertura
                </NavLink>
              </Permission>
              <Permission code="caja.registrar_egreso">
                <NavLink to="/admin/caja/egresos" className={linkClassName}>
                  Egresos
                </NavLink>
              </Permission>
              <Permission code="caja.arqueo">
                <NavLink to="/admin/caja/arqueo" className={linkClassName}>
                  Arqueo
                </NavLink>
              </Permission>
              <Permission code="caja.cerrar">
                <NavLink to="/admin/caja/cierre" className={linkClassName}>
                  Cierre
                </NavLink>
              </Permission>
              <Permission code="caja.ver">
                <NavLink to="/admin/caja/historial" className={linkClassName}>
                  Historial
                </NavLink>
              </Permission>
              <Permission code="reportes.ver_operativos">
                <NavLink to="/admin/caja/reportes" className={linkClassName}>
                  Reportes
                </NavLink>
              </Permission>
            </NavigationGroup>
          )}
          <NavLink to="/admin/perfil" className={linkClassName}>
            Mi perfil
          </NavLink>
          {['configuracion.ver', 'usuarios.ver', 'permisos.ver'].some(can) && (
            <NavigationGroup title="Configuración" path="/admin/configuracion">
              <Permission code="configuracion.ver">
                <NavLink to="/admin/configuracion/general" className={linkClassName}>
                  General
                </NavLink>
              </Permission>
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
            </NavigationGroup>
          )}
          <span className="admin-nav__spacer" aria-hidden="true" />
          <Link className="admin-nav__secondary" to="/">
            Ver sitio
          </Link>
          <button className="admin-nav__signout" onClick={onSignOut}>
            Cerrar sesión
          </button>
        </nav>
      </header>
      <div className="admin-page-heading">
        <h1>{title}</h1>
        <Link to="/admin/perfil" className="admin-page-heading__account">
          {employee?.displayName ?? 'Mi cuenta'}
        </Link>
      </div>
    </>
  )
}
