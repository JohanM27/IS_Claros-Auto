import { Link } from 'react-router-dom'
import { AppointmentForm } from '../components/AppointmentForm'
import { PageMetadata } from '../components/PageMetadata'

export function AppointmentsPage() {
  return (
    <div className="appointment-page">
      <PageMetadata
        title="Solicitar una cita"
        description="Agenda una visita a Claros Auto en Puerto Cortés. Cuéntanos sobre tu vehículo y revisaremos la disponibilidad."
        indexable={false}
      />
      <div className="mx-auto grid max-w-7xl gap-9 px-5 py-10 sm:px-8 sm:py-14 lg:grid-cols-[.72fr_1.28fr] lg:gap-14">
        <aside className="appointment-aside">
          <h1 className="mt-4 text-4xl font-black leading-tight tracking-tight text-slate-950 sm:text-5xl">
            Hablemos de tu <span className="text-red-600">vehículo.</span>
          </h1>
          <p className="mt-5 max-w-lg text-lg leading-8 text-slate-600">
            Déjanos tus datos y dinos qué servicio buscas. El taller revisará tu solicitud y te
            confirmará la cita.
          </p>
          <div className="appointment-steps mt-9">
            <div>
              <span>1</span>
              <p>
                <b>Cuéntanos quién eres</b>
                <small>Nombre y teléfono para contactarte.</small>
              </p>
            </div>
            <div>
              <span>2</span>
              <p>
                <b>Descríbenos tu auto</b>
                <small>Marca, modelo y servicio que necesitas.</small>
              </p>
            </div>
            <div>
              <span>3</span>
              <p>
                <b>Elige cuándo venir</b>
                <small>Selecciona entre los horarios disponibles.</small>
              </p>
            </div>
          </div>
          <div className="appointment-contact mt-8">
            <span className="appointment-contact__icon" aria-hidden="true">
              CA
            </span>
            <p>
              <b>¿Primero quieres ver los servicios?</b>
              <Link to="/servicios">
                Explorar catálogo <span aria-hidden="true">→</span>
              </Link>
            </p>
          </div>
          <p className="mt-7 text-sm text-slate-500">Claros Auto · El Centro, Puerto Cortés</p>
        </aside>
        <section className="appointment-form-panel" aria-labelledby="appointment-form-title">
          <header className="appointment-form-panel__header">
            <div>
              <h2 id="appointment-form-title">Datos para tu cita</h2>
            </div>
            <span className="required-note">
              <span aria-hidden="true">*</span> Obligatorio
            </span>
          </header>
          <AppointmentForm />
        </section>
      </div>
    </div>
  )
}
