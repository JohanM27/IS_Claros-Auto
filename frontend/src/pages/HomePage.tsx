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
        <div className="home-hero__inner mx-auto grid min-h-[38rem] max-w-7xl items-center gap-10 px-5 py-16 sm:px-8 lg:grid-cols-[1.12fr_.88fr] lg:gap-16 lg:py-20">
          <div className="relative z-10 max-w-2xl">
            <p className="home-eyebrow">Servicio automotriz · Puerto Cortés</p>
            <h1 className="mt-0 text-5xl font-black leading-[.98] tracking-[-.045em] text-white sm:text-6xl lg:text-[4.5rem]">
              Cuidamos tu auto. <span className="text-red-400">Punto.</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-8 text-slate-300 sm:text-xl">
              Mecánica, electricidad, refrigeración y más, atendidas por un equipo local que conoce
              tu vehículo y te explica cada paso.
            </p>
            <div className="mt-9 flex flex-col gap-3 sm:flex-row">
              <Link to="/citas" className="button button--primary button--large">
                Solicitar una cita
              </Link>
              <Link to="/servicios" className="button button--outline button--large">
                Explorar servicios
              </Link>
            </div>
            <div className="home-proof mt-11 border-t border-white/15 pt-6 text-sm text-slate-300">
              <span>
                <b>01</b> Atención en el taller
              </span>
              <span>
                <b>02</b> Citas en línea
              </span>
              <span>
                <b>03</b> Puerto Cortés, Honduras
              </span>
            </div>
          </div>
          <div className="home-hero__brand relative mx-auto w-full max-w-[30rem]">
            <span className="home-hero__brand-caption">
              Claros Auto <i /> Desde Puerto Cortés
            </span>
            <div className="logo-frame">
              <img
                src="/images/claros-auto-logo.jpg"
                alt="Claros Auto, tu taller de confianza"
                className="w-full"
              />
            </div>
          </div>
        </div>
      </section>

      <section className="bg-white py-20 sm:py-24" aria-labelledby="services-title">
        <div className="mx-auto max-w-7xl px-5 sm:px-8">
          <div className="section-intro">
            <p className="section-eyebrow">Especialidades</p>
            <h2 id="services-title" className="section-title">
              Lo que tu auto necesita, <span className="text-red-600">aquí.</span>
            </h2>
            <p className="section-copy">
              Reunimos distintas especialidades automotrices para que recibas atención completa en
              un solo lugar.
            </p>
          </div>
          <ul className="service-pills mt-10">
            {services.map((service) => (
              <li className="service-pill" key={service}>
                {service}
              </li>
            ))}
          </ul>
          <div className="mt-9">
            <Link to="/servicios" className="text-link">
              Ver catálogo y detalles
            </Link>
          </div>
        </div>
      </section>

      <section className="location-section" aria-labelledby="location-title">
        <div className="mx-auto grid max-w-7xl gap-10 px-5 py-16 sm:px-8 sm:py-20 lg:grid-cols-[1fr_.9fr] lg:items-center">
          <div>
            <p className="home-eyebrow">Estamos cerca</p>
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
              Coordinar visita
            </Link>
          </div>
          <div className="location-card">
            <div className="location-card__top">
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
