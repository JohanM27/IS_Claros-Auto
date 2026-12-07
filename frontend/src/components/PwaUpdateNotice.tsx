import { useEffect, useRef, useState } from 'react'

export function PwaUpdateNotice() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null)
  const [dismissed, setDismissed] = useState(false)
  const refreshRequested = useRef(false)

  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
    let active = true
    let registration: ServiceWorkerRegistration | undefined
    const onControllerChange = () => {
      if (refreshRequested.current) window.location.reload()
    }
    const showWaiting = () => {
      if (active && registration?.waiting && navigator.serviceWorker.controller) {
        setWaiting(registration.waiting)
        setDismissed(false)
      }
    }
    const onUpdateFound = () => {
      registration?.installing?.addEventListener('statechange', showWaiting)
    }
    const register = async () => {
      try {
        const result = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
        if (!active) return
        registration = result
        showWaiting()
        registration.addEventListener('updatefound', onUpdateFound)
      } catch {
        // La aplicación continúa en línea si el navegador no admite la instalación.
      }
    }
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange)
    if (document.readyState === 'complete') void register()
    else window.addEventListener('load', register)
    return () => {
      active = false
      window.removeEventListener('load', register)
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange)
      registration?.removeEventListener('updatefound', onUpdateFound)
    }
  }, [])

  if (!waiting || dismissed) return null
  return (
    <aside
      role="status"
      className="fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-xl flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-300 bg-white p-4 text-slate-950 shadow-xl"
    >
      <p className="text-sm">
        Hay una actualización disponible. Guarda cualquier venta, cobro u operación abierta antes de
        recargar.
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="min-h-11 rounded-md border px-4 font-semibold focus-visible:outline-2 focus-visible:outline-blue-700"
        >
          Después
        </button>
        <button
          type="button"
          onClick={() => {
            refreshRequested.current = true
            waiting.postMessage({ type: 'SKIP_WAITING' })
          }}
          className="min-h-11 rounded-md bg-blue-700 px-4 font-semibold text-white focus-visible:outline-2 focus-visible:outline-blue-700"
        >
          Actualizar ahora
        </button>
      </div>
    </aside>
  )
}
