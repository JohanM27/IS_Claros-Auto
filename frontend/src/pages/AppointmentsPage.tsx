import { Link } from 'react-router-dom'
import { useState } from 'react'
import { AppointmentForm } from '../components/AppointmentForm'
import { AppointmentStatusLookup } from '../components/AppointmentStatusLookup'
import { PageMetadata } from '../components/PageMetadata'
import type { AppointmentSubmission } from '../types/appointment'

export function AppointmentsPage() {
  const [submission, setSubmission] = useState<AppointmentSubmission | null>(null)
  return (
    <div className="appointment-page">
      <PageMetadata
        title="Solicitar una cita"
        description="Agenda una visita a Claros Auto en Puerto Cortés. Cuéntanos sobre tu vehículo y revisaremos la disponibilidad."
        indexable={false}
      />
      <div className="appointment-page__inner mx-auto max-w-7xl px-5 py-9 sm:px-8 sm:py-12">
        <header className="appointment-intro">
          <div>
            <h1>Cuéntanos qué necesita tu auto.</h1>
            <p>
              Déjanos los datos del vehículo y el servicio que buscas. La solicitud queda pendiente
              hasta que el taller confirme la disponibilidad.
            </p>
          </div>
          <div className="appointment-intro__details">
            <p>Claros Auto · El Centro, Puerto Cortés</p>
            <p>Las horas se muestran en horario de Honduras.</p>
            <Link to="/servicios">Ver servicios antes de solicitar</Link>
          </div>
        </header>
        <section className="appointment-form-panel" aria-labelledby="appointment-form-title">
          <header className="appointment-form-panel__header">
            <div>
              <h2 id="appointment-form-title">Solicitud de servicio</h2>
              <p>Completa tus datos, el vehículo y el horario que prefieres.</p>
            </div>
            <span className="required-note">
              <span aria-hidden="true">*</span> Obligatorio
            </span>
          </header>
          <AppointmentForm onSubmitted={setSubmission} />
        </section>
        <AppointmentStatusLookup key={submission?.id ?? 'consulta'} credentials={submission ?? undefined} />
      </div>
    </div>
  )
}
