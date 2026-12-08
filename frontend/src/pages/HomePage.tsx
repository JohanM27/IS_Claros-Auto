import { Link } from 'react-router-dom'
import { PageMetadata } from '../components/PageMetadata'

const serviceGroups = [
  {
    title: 'Mecánica y diagnóstico',
    description: 'Mantenimiento, diagnóstico y reparación para tu vehículo.',
    services: [
      'Mecánica general',
      'Refrigeración automotriz',
      'Programación y TPMS',
      'Electricidad automotriz',
    ],
  },
  {
    title: 'Cuidado y acabado',
    description: 'Atención para la carrocería y el acabado exterior.',
    services: ['Pintura al horno', 'Tratamiento cerámico'],
  },
  {
    title: 'Repuestos y vehículos',
    description: 'Productos y atención para las necesidades de tu auto.',
    services: [
      'Aceites, lubricantes y baterías',
      'Venta de repuestos',
      'Compra y venta de vehículos',
      'Importación de vehículos',
    ],
  },
]

export function HomePage() {
  return (
    <>
      <PageMetadata
        title="Atención automotriz en Puerto Cortés"
        description="Mecánica, refrigeración, pintura al horno, TPMS, repuestos y más. Visita Claros Auto en Puerto Cortés o solicita tu cita."
      />
      <section className="home-hero" aria-labelledby="home-title">
        <div className="home-hero__inner mx-auto max-w-7xl px-5 sm:px-8">
          <div className="home-hero__copy">
            <h1 id="home-title">
              Atención automotriz <span>en Puerto Cortés.</span>
            </h1>
            <p>
              Mecánica, electricidad, refrigeración, pintura y repuestos para el cuidado y la
              reparación de tu vehículo.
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
          <div className="home-visit" aria-label="Información del taller">
            <span>Visítanos en El Centro</span>
            <p>1.ª y 2.ª avenida, 5.ª calle · Puerto Cortés, Honduras</p>
            <a href="#location-title">
              Cómo encontrarnos <span aria-hidden="true">↗</span>
            </a>
          </div>
        </div>
      </section>

      <section className="home-services py-20 sm:py-24" aria-labelledby="services-title">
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
          <div className="home-specialties">
            {serviceGroups.map((group) => (
              <section key={group.title} className="home-specialty">
                <h3>{group.title}</h3>
                <p>{group.description}</p>
                <ul>
                  {group.services.map((service) => (
                    <li key={service}>{service}</li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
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
            <h2 id="location-title" className="location-title">
              Encuentra el taller en Puerto Cortés.
            </h2>
            <p className="location-description">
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
          </div>
        </div>
      </section>
    </>
  )
}
