import { useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { usePermissions } from '../auth/PermissionGuard'
import {
  closeCashSession,
  getCashClosePreview,
  openCashSession,
  type CashArqueoPreview,
  type CashClosure,
  type CashSession,
} from '../services/api'

const currency = new Intl.NumberFormat('es-HN', { style: 'currency', currency: 'HNL' })
const money = (value: string) => currency.format(Number(value))
function cents(value: string): bigint | null {
  if (!/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/.test(value)) return null
  const [whole, fraction = ''] = value.split('.')
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))
}
const differenceLabel = (value: bigint) =>
  value === 0n
    ? 'Caja cuadrada'
    : `${value < 0n ? 'Faltan' : 'Sobran'} ${currency.format(Number(value < 0n ? -value : value) / 100)}`
const signedCents = (value: string) => {
  const absolute = cents(value.replace(/^-/, ''))
  return absolute === null ? null : value.startsWith('-') ? -absolute : absolute
}

type Props = {
  token: string
  activeSession: CashSession | null
  administrator: boolean
  onChanged: () => Promise<void>
}

export function CashDailyActions({ token, activeSession, administrator, onChanged }: Props) {
  const { can } = usePermissions()
  const [opening, setOpening] = useState('')
  const [closing, setClosing] = useState(false)
  const [counted, setCounted] = useState('')
  const [preview, setPreview] = useState<CashArqueoPreview | null>(null)
  const [notes, setNotes] = useState('')
  const [authorized, setAuthorized] = useState(false)
  const [review, setReview] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [closed, setClosed] = useState<CashClosure | null>(null)
  const pending = useRef(false)
  const requestKey = useRef({ fingerprint: '', key: '' })
  function keyFor(payload: unknown) {
    const fingerprint = JSON.stringify(payload)
    if (requestKey.current.fingerprint !== fingerprint)
      requestKey.current = { fingerprint, key: crypto.randomUUID() }
    return requestKey.current.key
  }
  const countedCents = cents(counted)
  const expectedCents = preview ? cents(preview.saldoEsperado) : null
  const difference =
    countedCents !== null && expectedCents !== null ? countedCents - expectedCents : null

  async function open(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending.current || !can('caja.abrir')) return
    if (cents(opening) === null)
      return setError('Escribe un importe válido, con hasta dos decimales.')
    pending.current = true
    setBusy(true)
    setError('')
    try {
      const input = { modo: 'DIRECTO' as const, fondoInicial: opening }
      await openCashSession(token, { ...input, claveIdempotencia: keyFor(input) })
      setOpening('')
      await onChanged()
      requestKey.current = { fingerprint: '', key: '' }
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'No se pudo abrir la caja. Revisa su estado antes de reintentar.',
      )
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  async function prepareClose() {
    if (pending.current || !can('caja.cerrar')) return
    pending.current = true
    setBusy(true)
    setError('')
    setReview(false)
    setAuthorized(false)
    try {
      const latest = await getCashClosePreview(token)
      if (latest.sesionCajaId !== activeSession?.id)
        throw new Error('La caja cambió. Actualiza la pantalla antes de continuar.')
      setPreview(latest)
      setClosing(true)
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'No se pudo consultar el efectivo esperado.',
      )
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  function reviewClose(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    if (!preview || preview.sesionCajaId !== activeSession?.id)
      return setError('Actualiza el saldo antes de cerrar.')
    if (difference === null)
      return setError('Escribe cuánto efectivo contaste, con hasta dos decimales.')
    if (difference !== 0n && !administrator)
      return setError('La diferencia requiere autorización del administrador.')
    if (difference !== 0n && (!notes.trim() || !authorized))
      return setError('Explica la diferencia y confirma su autorización antes de cerrar.')
    setReview(true)
  }

  async function confirmClose() {
    if (pending.current || !review || !preview || !activeSession || !can('caja.cerrar')) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      const input = {
        modo: 'DIRECTO' as const,
        sesionCajaId: activeSession.id,
        versionMovimientos: preview.versionMovimientos,
        efectivoContado: counted,
        observaciones: notes.trim() || null,
        confirmarDiferencia: difference !== 0n && authorized,
      }
      const result = await closeCashSession(token, { ...input, claveIdempotencia: keyFor(input) })
      setClosed(result.data)
      setClosing(false)
      setReview(false)
      setCounted('')
      setNotes('')
      await onChanged()
      requestKey.current = { fingerprint: '', key: '' }
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'No se pudo confirmar el cierre. Actualiza el estado antes de reintentar.',
      )
      setReview(false)
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  return (
    <section className="cash-daily-actions" aria-label="Abrir y cerrar caja">
      {error && (
        <p role="alert" className="cash-action-error">
          {error}
        </p>
      )}
      {closed ? (
        <div className="cash-close-result" role="status">
          <h2>Caja cerrada</h2>
          <p>
            Abriste con <strong>{money(closed.fondoInicial)}</strong> y cerraste con{' '}
            <strong>{money(closed.efectivoContado)}</strong>.
          </p>
          <p className="font-semibold">
            {signedCents(closed.diferencia) === null
              ? 'Diferencia no disponible'
              : differenceLabel(signedCents(closed.diferencia)!)}
          </p>
          <p className="text-sm">El cierre y su hora quedaron guardados en el historial.</p>
          {!activeSession && (
            <button
              type="button"
              disabled={busy}
              className="cash-button-secondary"
              onClick={() => setClosed(null)}
            >
              Iniciar otra apertura
            </button>
          )}
        </div>
      ) : !activeSession ? (
        can('caja.abrir') ? (
          <form onSubmit={(event) => void open(event)} className="cash-simple-form">
            <h2>¿Con cuánto efectivo abres la caja?</h2>
            <p>
              Cuenta el dinero que hay en el cajón. Tu usuario y la hora se guardan automáticamente.
            </p>
            <label>
              Efectivo inicial (L)
              <input
                autoComplete="off"
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                required
                disabled={busy}
                value={opening}
                onChange={(event) => setOpening(event.target.value)}
                placeholder="0.00"
              />
            </label>
            <button type="submit" disabled={busy} className="cash-button-primary">
              {busy ? 'Abriendo…' : 'Abrir caja'}
            </button>
          </form>
        ) : (
          <p>Tu cuenta puede consultar la caja; la apertura requiere un permiso adicional.</p>
        )
      ) : closing ? (
        <form className="cash-simple-form" onSubmit={reviewClose}>
          <h2>¿Cuánto efectivo contaste al cerrar?</h2>
          <p>
            Debería haber <strong>{preview ? money(preview.saldoEsperado) : '—'}</strong> en el
            cajón.
          </p>
          <label>
            Efectivo contado (L)
            <input
              type="number"
              min="0"
              step="0.01"
              inputMode="decimal"
              required
              disabled={busy || review}
              value={counted}
              onChange={(event) => {
                setCounted(event.target.value)
                setAuthorized(false)
              }}
              placeholder="0.00"
            />
          </label>
          {difference !== null && (
            <p
              className={`cash-count-result ${difference === 0n ? 'cash-count-result--balanced' : ''}`}
              role="status"
            >
              {differenceLabel(difference)}
            </p>
          )}
          {difference !== null && difference !== 0n && (
            <div className="cash-difference-review">
              <label>
                ¿Por qué hay una diferencia?
                <textarea
                  required
                  maxLength={2000}
                  disabled={busy || review}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                />
              </label>
              {administrator ? (
                <label className="cash-checkbox">
                  <input
                    type="checkbox"
                    disabled={busy || review}
                    checked={authorized}
                    onChange={(event) => setAuthorized(event.target.checked)}
                  />
                  Revisé y autorizo registrar esta diferencia.
                </label>
              ) : (
                <p>Necesitas autorización del administrador para cerrar con diferencia.</p>
              )}
            </div>
          )}
          {review ? (
            <div className="cash-final-review">
              <p>
                Vas a cerrar con <strong>{money(counted)}</strong>. Después no podrás cambiar este
                cierre.
              </p>
              <div className="cash-action-row">
                <button
                  type="button"
                  disabled={busy}
                  className="cash-button-primary"
                  onClick={() => void confirmClose()}
                >
                  {busy ? 'Cerrando…' : 'Confirmar cierre'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setReview(false)}
                  className="cash-button-secondary"
                >
                  Corregir importe
                </button>
              </div>
            </div>
          ) : (
            <div className="cash-action-row">
              <button type="submit" disabled={busy || !preview} className="cash-button-primary">
                Revisar cierre
              </button>
              <button
                type="button"
                disabled={busy}
                className="cash-button-secondary"
                onClick={() => void prepareClose()}
              >
                Actualizar saldo
              </button>
              <button
                type="button"
                disabled={busy}
                className="cash-button-secondary"
                onClick={() => {
                  setClosing(false)
                  setError('')
                }}
              >
                Seguir trabajando
              </button>
            </div>
          )}
        </form>
      ) : (
        <>
          <div className="cash-main-actions" aria-label="Trabajo del día">
            {can('ventas.crear') && (
              <Link to="/admin/caja/venta-directa" className="cash-button-primary">
                Vender productos
              </Link>
            )}
            {can('ventas.confirmar') && (
              <Link to="/admin/caja/ordenes-finalizadas" className="cash-button-secondary">
                Cobrar una orden
              </Link>
            )}
            {can('caja.cerrar') && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void prepareClose()}
                className="cash-close-button"
              >
                {busy ? 'Consultando saldo…' : 'Cerrar caja'}
              </button>
            )}
          </div>
          {(can('caja.arqueo') || can('caja.registrar_egreso')) && (
            <details className="cash-more-actions">
              <summary>Más opciones</summary>
              <div className="cash-action-row">
                {can('caja.registrar_egreso') && (
                  <Link to="/admin/caja/egresos">Registrar salida de efectivo</Link>
                )}
                {can('caja.arqueo') && (
                  <Link to="/admin/caja/arqueo">Contar efectivo sin cerrar</Link>
                )}
              </div>
            </details>
          )}
        </>
      )}
    </section>
  )
}
