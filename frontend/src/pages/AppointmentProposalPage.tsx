import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { acceptAppointmentProposal, getAppointmentProposal, type PublicAppointmentStatus } from '../services/api'
import { PageMetadata } from '../components/PageMetadata'

export function AppointmentProposalPage() {
  const [params] = useSearchParams()
  const id = params.get('id') ?? ''
  const token = params.get('token') ?? ''
  const [proposal, setProposal] = useState<PublicAppointmentStatus | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const linkError = !id || !token ? 'El enlace está incompleto.' : ''

  useEffect(() => {
    if (!id || !token) return
    let active = true
    void getAppointmentProposal(id, token)
      .then((result) => { if (active) setProposal(result) })
      .catch(() => { if (active) setError('Este enlace no es válido o el horario cambió. Contacta al taller.') })
    return () => { active = false }
  }, [id, token])

  async function accept() {
    setBusy(true)
    setError('')
    try { setProposal(await acceptAppointmentProposal(id, token)) }
    catch { setError('No se pudo confirmar este horario. Es posible que haya cambiado; contacta al taller.') }
    finally { setBusy(false) }
  }

  return <main className="mx-auto max-w-xl px-5 py-16 text-slate-950">
    <PageMetadata title="Confirmar nueva fecha" description="Confirma el horario propuesto para tu cita en Claros Auto." indexable={false} />
    <h1 className="text-3xl font-bold">Confirma tu nueva cita</h1>
    {!proposal && !error && <p role="status" className="mt-5">Cargando propuesta…</p>}
    {(error || linkError) && <p role="alert" className="mt-5 text-red-700">{error || linkError}</p>}
    {proposal && <div className="mt-6 rounded-xl border border-slate-200 bg-white p-6">
      <p className="font-semibold">{proposal.service.name}</p>
      <p className="mt-2">{new Intl.DateTimeFormat('es-HN', { timeZone: 'America/Tegucigalpa', dateStyle: 'long', timeStyle: 'short' }).format(new Date(proposal.requestedAt))} · hora de Honduras</p>
      {proposal.status === 'PENDIENTE_CLIENTE' ? <>
        <p className="mt-4 text-slate-600">El taller reservó este horario para ti. Confírmalo si puedes asistir.</p>
        <button type="button" disabled={busy} onClick={() => void accept()} className="mt-5 rounded-md bg-slate-900 px-5 py-3 font-semibold text-white disabled:opacity-60">{busy ? 'Confirmando…' : 'Aceptar nueva fecha'}</button>
      </> : <p role="status" className="mt-4 font-semibold">{proposal.status === 'CONFIRMADA' ? 'Tu cita está confirmada. El taller ya recibió tu respuesta.' : 'Esta propuesta ya no está disponible. Contacta al taller.'}</p>}
    </div>}
  </main>
}
