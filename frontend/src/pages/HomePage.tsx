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
        title="Tu taller de confianza en Puerto Cortés"
        description="Mecánica, refrigeración, pintura al horno, TPMS, repuestos y más. Visita Claros Auto en Puerto Cortés o solicita tu cita."
      />
      <section className="home-hero" aria-labelledby="home-title">
        <div className="home-hero__inner mx-auto grid max-w-7xl items-center gap-12 px-5 py-16 sm:px-8 sm:py-20 lg:grid-cols-[1.2fr_.8fr] lg:gap-20 lg:py-24">
          <div className="max-w-3xl">
            <h1 id="home-title">Tu taller de confianza.</h1>
            <p>
              Atención automotriz en Puerto Cortés para el cuidado y la reparación de tu vehículo:
              mecánica, electricidad, refrigeración, pintura y repuestos.
            </p>
            <div className="home-hero__actions">
              <Link to="/citas" className="button button--primary button--large">
                Solicitar una cita
              </Link>
              <Link to="/servicios" className="home-hero__text-link">
                Consultar servicios
              </Link>
            </div>
          </div>
          <aside className="home-hero__details" aria-label="Información del taller">
            <div>
              <h2>Claros Auto</h2>
              <p>Taller automotriz</p>
            </div>
            <dl>
              <div>
                <dt>Dirección</dt>
                <dd>El Centro, Puerto Cortés, Honduras</dd>
              </div>
              <div>
                <dt>Ubicación</dt>
                <dd>1.ª y 2.ª avenida, 5.ª calle</dd>
              </div>
              <div>
                <dt>Contacto</dt>
                <dd>
                  <a href="mailto:inversionesayg@clarosauto.com">Escríbenos por correo</a>
                </dd>
              </div>
            </dl>
          </aside>
        </div>
      </section>

      <section className="bg-white py-20 sm:py-24" aria-labelledby="services-title">
        <div className="mx-auto max-w-7xl px-5 sm:px-8">
          <div className="section-intro">
            <h2 id="services-title" className="section-title">
              Servicios para cada etapa de tu vehículo.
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
            <h2
              id="location-title"
              className="mt-4 max-w-xl text-4xl font-black tracking-tight text-white sm:text-5xl"
            >
              Encuentra el taller en Puerto Cortés.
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
