import { Link } from 'react-router-dom'
import { PageMetadata } from '../components/PageMetadata'

const services = [
  'Mecánica general',
  'Refrigeración automotriz',
  'Programación y TPMS',
  'Electricidad automotriz',
  'Pintura al horno',
  'Tratamiento cerámico',
  'Compra y venta de vehículos',
  'Importación de vehículos',
  'Aceites, lubricantes y baterías',
  'Venta de repuestos',
]

export function HomePage() {
  return (
    <>
      <PageMetadata
        title="Taller de confianza en Puerto Cortés"
        description="Mecánica, refrigeración, pintura al horno, TPMS, repuestos y más. Visita Claros Auto en Puerto Cortés o solicita tu cita."
      />
      <section className="home-hero">
        <div className="home-hero__glow" aria-hidden="true" />
        <div className="mx-auto grid min-h-[38rem] max-w-7xl items-center gap-8 px-5 py-16 sm:px-8 lg:grid-cols-[1.08fr_.92fr] lg:gap-12 lg:py-20">
          <div className="relative z-10 max-w-2xl">
            <p className="location-tag">
              <span className="status-dot" /> Puerto Cortés, Honduras
            </p>
            <h1 className="mt-6 text-5xl font-black leading-[.98] tracking-[-.045em] text-white sm:text-6xl lg:text-[4.5rem]">
              Tu taller de <span className="text-red-400">confianza.</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-8 text-slate-300 sm:text-xl">
              Desde mecánica y electricidad hasta pintura al horno. Encuentra en un solo lugar el
              cuidado que tu vehículo necesita.
            </p>
            <div className="mt-9 flex flex-col gap-3 sm:flex-row">
              <Link to="/citas" className="button button--primary button--large">
                Solicitar una cita <span aria-hidden="true">↗</span>
              </Link>
              <Link to="/servicios" className="button button--outline button--large">
                Explorar servicios
              </Link>
            </div>
            <div className="mt-11 flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-white/15 pt-6 text-sm text-slate-300">
              <span className="inline-flex items-center gap-2">
                <span className="status-dot" aria-hidden="true" /> Atención integral
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="status-dot" aria-hidden="true" /> Servicio local
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="status-dot" aria-hidden="true" /> Agenda en línea
              </span>
            </div>
          </div>
          <div className="relative mx-auto w-full max-w-[34rem]">
            <div className="logo-frame">
              <img
                src="/images/claros-auto-logo.jpg"
                alt="Claros Auto, tu taller de confianza"
                className="w-full rounded-xl"
              />
            </div>
            <div className="hero-note">
              <span className="hero-note__icon">CA</span>
              <span>
                <strong>Todo para tu vehículo</strong>
                <small>Diagnóstico, reparación y cuidado</small>
              </span>
            </div>
          </div>
        </div>
      </section>

      <section className="bg-white py-20 sm:py-24" aria-labelledby="services-title">
        <div className="mx-auto max-w-7xl px-5 sm:px-8">
          <div className="section-intro">
            <h2 id="services-title" className="section-title">
              Lo que tu auto necesita, <span className="text-red-600">aquí.</span>
            </h2>
            <p className="section-copy">
              Reunimos distintas especialidades automotrices para que recibas atención completa en
              un solo lugar.
            </p>
          </div>
          <div className="service-pills mt-10">
            {services.map((service, index) => (
              <div className="service-pill" key={service}>
                <span className="service-pill__number">{String(index + 1).padStart(2, '0')}</span>
                <span>{service}</span>
                <span className="service-pill__arrow" aria-hidden="true">
                  ↗
                </span>
              </div>
            ))}
          </div>
          <div className="mt-9">
            <Link to="/servicios" className="text-link">
              Ver catálogo y detalles <span aria-hidden="true">→</span>
            </Link>
          </div>
        </div>
      </section>

      <section className="location-section" aria-labelledby="location-title">
        <div className="mx-auto grid max-w-7xl gap-10 px-5 py-16 sm:px-8 sm:py-20 lg:grid-cols-[1fr_.9fr] lg:items-center">
          <div>
            <h2
              id="location-title"
              className="mt-4 max-w-xl text-4xl font-black tracking-tight text-white sm:text-5xl"
            >
              Ven a conocernos en <span className="text-red-400">Puerto Cortés.</span>
            </h2>
            <p className="mt-5 max-w-xl leading-7 text-slate-300">
              Nuestro equipo está listo para ayudarte con el mantenimiento, reparación y cuidado de
              tu vehículo.
            </p>
            <Link to="/citas" className="button button--primary mt-8">
              Coordinar visita <span aria-hidden="true">↗</span>
            </Link>
          </div>
          <div className="location-card">
            <div className="location-card__top">
              <span className="location-pin" aria-hidden="true">
                CA
              </span>
              <span className="text-xs font-bold uppercase tracking-[.12em] text-slate-300">
                Claros Auto · Taller automotriz
              </span>
            </div>
            <h3>El Centro, Puerto Cortés</h3>
            <p>
              1.ª y 2.ª avenida, 5.ª calle
              <br />
              Puerto Cortés, Honduras
            </p>
            <a className="location-card__email" href="mailto:inversionesayg@clarosauto.com">
              inversionesayg@clarosauto.com
            </a>
            <div className="location-card__services">
              Mecánica · Refrigeración · Pintura · Repuestos
            </div>
          </div>
        </div>
      </section>
    </>
  )
}
