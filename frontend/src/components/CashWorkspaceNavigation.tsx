import { Link, useLocation } from 'react-router-dom'
import { usePermissions } from '../auth/PermissionGuard'
import { cashHistory, cashOperations, cashSectionForPath, cashSections } from './cashNavigation'

export function CashWorkspaceNavigation() {
  const { pathname } = useLocation()
  const { can } = usePermissions()
  const active = cashSectionForPath(pathname)
  const links =
    active === 'operaciones' ? cashOperations : active === 'historial' ? cashHistory : []

  if (pathname === '/admin/caja') return null

  return (
    <div className="cash-workspace-navigation">
      <nav
        className="cash-workspace-tabs cash-workspace-tabs--compact"
        aria-label="Secciones de caja"
      >
        {cashSections(can).map((section) => (
          <Link
            key={section.id}
            to={section.to}
            aria-current={active === section.id ? 'page' : undefined}
          >
            {section.id === 'resumen' ? 'Volver a mi caja' : section.label}
          </Link>
        ))}
      </nav>
      {links.some((link) => can(link.permission)) && (
        <nav
          className="cash-workspace-subnav"
          aria-label={active === 'historial' ? 'Consultas de caja' : 'Operaciones de venta'}
        >
          {links
            .filter((link) => can(link.permission))
            .map((link) => (
              <Link
                key={link.to}
                to={link.to}
                aria-current={
                  pathname === link.to ||
                  (pathname === '/admin/ventas' && link.to.endsWith('/ventas'))
                    ? 'page'
                    : undefined
                }
              >
                {link.label}
              </Link>
            ))}
        </nav>
      )}
    </div>
  )
}
