import { useState, type ReactNode } from 'react'
import { Permission, usePermissions } from '../auth/PermissionGuard'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { CashWorkspaceNavigation } from './CashWorkspaceNavigation'
import { cashSections, isCashWorkspace } from './cashNavigation'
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
  const { pathname } = useLocation()
  const inCashWorkspace = isCashWorkspace(pathname)
  const cashLanding = cashSections(can)[0]?.to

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
          {cashLanding && (
            <NavLink
              to={cashLanding}
              className={() => linkClassName({ isActive: inCashWorkspace })}
              aria-current={inCashWorkspace ? 'page' : undefined}
            >
              Caja
            </NavLink>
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
        <div>
          <h1>{inCashWorkspace ? 'Caja' : title}</h1>
          {inCashWorkspace && title !== 'Caja' && <p className="cash-workspace-context">{title}</p>}
        </div>
        <Link to="/admin/perfil" className="admin-page-heading__account">
          {employee?.displayName ?? 'Mi cuenta'}
        </Link>
      </div>
      {inCashWorkspace && <CashWorkspaceNavigation />}
    </>
  )
}
