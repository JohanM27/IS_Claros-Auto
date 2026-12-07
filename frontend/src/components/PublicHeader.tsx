import { useState } from 'react'
import { Link, NavLink } from 'react-router-dom'

const navigation = [
  { to: '/', label: 'Inicio', end: true },
  { to: '/servicios', label: 'Servicios', end: false },
]

const linkClassName = ({ isActive }: { isActive: boolean }) =>
  `public-nav-link ${isActive ? 'public-nav-link--active' : ''}`

export function PublicHeader() {
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const closeMenu = () => setIsMenuOpen(false)

  return (
    <header className="public-header">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-3 sm:px-8">
        <Link to="/" className="brand-lockup" onClick={closeMenu}>
          <img src="/images/claros-auto-logo.jpg" alt="" className="brand-lockup__mark" />
          <span>
            Claros <b>Auto</b>
            <small>Tu taller de confianza</small>
          </span>
        </Link>

        <nav aria-label="Navegación principal" className="hidden items-center gap-2 md:flex">
          {navigation.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className={linkClassName}>
              {item.label}
            </NavLink>
          ))}
          <NavLink to="/citas" className="button button--primary ml-3">
            Solicitar cita
          </NavLink>
        </nav>

        <button
          type="button"
          aria-expanded={isMenuOpen}
          aria-controls="mobile-navigation"
          aria-label={isMenuOpen ? 'Cerrar menú' : 'Abrir menú'}
          onClick={() => setIsMenuOpen((open) => !open)}
          className="button button--menu md:hidden"
        >
          {isMenuOpen ? 'Cerrar' : 'Menú'}
        </button>
      </div>

      <nav
        id="mobile-navigation"
        aria-label="Navegación móvil"
        hidden={!isMenuOpen}
        className="mobile-nav flex flex-col gap-1 px-5 py-3 md:hidden"
      >
        {navigation.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={linkClassName}
            onClick={closeMenu}
          >
            {item.label}
          </NavLink>
        ))}
        <NavLink to="/citas" className="button button--primary mt-2" onClick={closeMenu}>
          Solicitar cita
        </NavLink>
      </nav>
    </header>
  )
}
