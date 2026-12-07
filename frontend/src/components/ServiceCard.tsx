import { Link } from 'react-router-dom'
import type { Service } from '../types/service'

type ServiceCardProps = {
  service: Service
}

export function ServiceCard({ service }: ServiceCardProps) {
  const appointmentUrl = `/citas?servicio=${encodeURIComponent(service.slug)}`

  return (
    <article className="service-card flex h-full flex-col rounded-xl border border-slate-200 bg-white p-6 sm:p-7">
      <h2 className="text-xl font-bold text-slate-950">{service.name}</h2>
      <p className="mt-3 flex-1 leading-7 text-slate-600">{service.description}</p>
      <Link
        to={appointmentUrl}
        className="mt-6 inline-flex w-fit items-center gap-2 font-bold text-red-800 underline decoration-red-300 underline-offset-4 hover:text-red-950"
      >
        Solicitar este servicio <span aria-hidden="true">→</span>
      </Link>
    </article>
  )
}
