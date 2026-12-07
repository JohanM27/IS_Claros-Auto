import { Link } from 'react-router-dom'

export function PublicFooter() {
  return (
    <footer className="public-footer">
      <div className="mx-auto grid max-w-7xl gap-9 px-5 py-10 sm:px-8 md:grid-cols-[1fr_auto] md:items-end">
        <div className="flex items-center gap-4">
          <img src="/images/claros-auto-logo.jpg" alt="" className="public-footer__logo" />
          <div>
            <p className="font-bold text-white">Claros Auto</p>
            <p className="mt-1 text-sm text-slate-400">Tu taller de confianza · Puerto Cortés</p>
          </div>
        </div>
        <div className="grid gap-2 text-sm sm:grid-cols-2 sm:gap-x-8">
          <span className="text-slate-300">El Centro, 1.ª y 2.ª avenida, 5.ª calle</span>
          <a
            className="text-slate-300 hover:text-white"
            href="mailto:inversionesayg@clarosauto.com"
          >
            inversionesayg@clarosauto.com
          </a>
          <Link
            to="/citas"
            className="font-semibold text-white underline decoration-red-500 underline-offset-4"
          >
            Solicitar una cita
          </Link>
          <Link to="/login" className="text-slate-400 hover:text-white">
            Acceso para empleados
          </Link>
        </div>
      </div>
      <div className="border-t border-white/10 py-4 text-center text-xs text-slate-500">
        © {new Date().getFullYear()} Claros Auto · Puerto Cortés, Honduras
      </div>
    </footer>
  )
}
