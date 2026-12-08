import { useEffect, useState } from 'react'
import {
  createCustomerStatement,
  createPaymentReceipt,
  createSaleReceipt,
  getCommercialDocumentPdf,
  getCommercialSettings,
  saveCommercialSettings,
  type CommercialDocument,
  type CommercialSettings,
  type PaymentOperation,
  type SaleDetail,
} from '../services/api'

type Props = { accessToken: string; sale: SaleDetail; isAdmin: boolean }
const emptySettings: CommercialSettings = {
  nombre: 'Claros Auto',
  rtn: null,
  direccion: null,
  telefono: null,
  correo: null,
  mensajePie: null,
}

export function SalesDocumentsPanel({ accessToken, sale, isAdmin }: Props) {
  const [activeDocument, setActiveDocument] = useState<CommercialDocument | null>(null)
  const [format, setFormat] = useState<'CARTA' | 'TERMICO_80MM'>('CARTA')
  const [pdfUrl, setPdfUrl] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settings, setSettings] = useState<CommercialSettings>(emptySettings)
  const [settingsLoaded, setSettingsLoaded] = useState(false)

  useEffect(() => {
    if (!activeDocument) return
    let active = true
    let url = ''
    void getCommercialDocumentPdf(accessToken, activeDocument.id, format)
      .then((blob) => {
        if (!active) return
        url = URL.createObjectURL(blob)
        setPdfUrl(url)
      })
      .catch((reason: unknown) =>
        setError(reason instanceof Error ? reason.message : 'No se pudo cargar el PDF.'),
      )
    return () => {
      active = false
      if (url) URL.revokeObjectURL(url)
      setPdfUrl('')
    }
  }, [accessToken, activeDocument, format])

  async function run(action: () => Promise<CommercialDocument>, success: string) {
    setLoading(true)
    setError('')
    setNotice('')
    try {
      setActiveDocument(await action())
      setNotice(success)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No se pudo generar el documento.')
    } finally {
      setLoading(false)
    }
  }

  async function toggleSettings() {
    const next = !settingsOpen
    setSettingsOpen(next)
    setError('')
    if (next && !settingsLoaded) {
      try {
        setSettings({ ...emptySettings, ...((await getCommercialSettings(accessToken)) ?? {}) })
        setSettingsLoaded(true)
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : 'No se pudo cargar la configuración.')
      }
    }
  }

  async function saveSettings() {
    setLoading(true)
    setError('')
    setNotice('')
    try {
      setSettings({ ...emptySettings, ...(await saveCommercialSettings(accessToken, settings)) })
      setNotice(
        'Datos del taller guardados. Los documentos emitidos antes conservan sus datos originales.',
      )
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No se pudo guardar la configuración.')
    } finally {
      setLoading(false)
    }
  }

  const updateSetting = (key: keyof CommercialSettings, value: string) =>
    setSettings((current) => ({ ...current, [key]: value.trim() ? value : null }))

  return (
    <section
      className="mt-5 rounded-lg border border-slate-200 bg-white p-4"
      aria-labelledby="sales-documents-heading"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 id="sales-documents-heading" className="font-bold">
            Comprobantes y estado de cuenta
          </h3>
          <p className="text-sm text-slate-600">
            Los documentos emitidos se conservan para volver a imprimirlos sin alterar ventas ni
            cobros.
          </p>
        </div>
        {isAdmin && (
          <button
            type="button"
            className="rounded border px-3 py-2 text-sm font-semibold"
            onClick={() => void toggleSettings()}
          >
            {settingsOpen ? 'Ocultar datos del taller' : 'Configurar datos del taller'}
          </button>
        )}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={loading || sale.estado !== 'CONFIRMADA'}
          className="rounded bg-blue-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
          onClick={() =>
            void run(() => createSaleReceipt(accessToken, sale.id), 'Comprobante de venta listo.')
          }
        >
          Comprobante de venta
        </button>
        {sale.cliente && (
          <button
            type="button"
            disabled={loading}
            className="rounded border border-blue-700 px-3 py-2 text-sm font-semibold text-blue-800 disabled:opacity-50"
            onClick={() =>
              void run(
                () => createCustomerStatement(accessToken, sale.cliente!.id),
                'Estado de cuenta listo.',
              )
            }
          >
            Estado de cuenta del cliente
          </button>
        )}
      </div>
      {(sale.historialPagos?.length ?? 0) > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {sale.historialPagos.map((operation: PaymentOperation) => (
            <button
              key={operation.id}
              type="button"
              disabled={loading}
              className="rounded border px-3 py-2 text-sm disabled:opacity-50"
              onClick={() =>
                void run(
                  () => createPaymentReceipt(accessToken, operation.id),
                  `Comprobante ${operation.numeroCobro} listo.`,
                )
              }
            >
              Comprobante {operation.numeroCobro}
            </button>
          ))}
        </div>
      )}
      {settingsOpen && isAdmin && (
        <div className="mt-4 grid gap-3 rounded-lg bg-slate-50 p-4 sm:grid-cols-2">
          <p className="sm:col-span-2 text-sm text-slate-600">
            Agrega únicamente datos reales del negocio. La configuración afecta documentos nuevos;
            no reemplaza los datos guardados en comprobantes anteriores.
          </p>
          <label className="text-sm">
            Nombre comercial
            <input
              className="mt-1 w-full rounded border px-3 py-2"
              maxLength={150}
              value={settings.nombre}
              onChange={(event) => setSettings((old) => ({ ...old, nombre: event.target.value }))}
            />
          </label>
          <label className="text-sm">
            RTN
            <input
              className="mt-1 w-full rounded border px-3 py-2"
              maxLength={30}
              value={settings.rtn ?? ''}
              onChange={(event) => updateSetting('rtn', event.target.value)}
            />
          </label>
          <label className="text-sm">
            Teléfono
            <input
              className="mt-1 w-full rounded border px-3 py-2"
              maxLength={50}
              value={settings.telefono ?? ''}
              onChange={(event) => updateSetting('telefono', event.target.value)}
            />
          </label>
          <label className="text-sm">
            Correo
            <input
              className="mt-1 w-full rounded border px-3 py-2"
              type="email"
              maxLength={254}
              value={settings.correo ?? ''}
              onChange={(event) => updateSetting('correo', event.target.value)}
            />
          </label>
          <label className="text-sm sm:col-span-2">
            Dirección
            <textarea
              className="mt-1 w-full rounded border px-3 py-2"
              maxLength={500}
              value={settings.direccion ?? ''}
              onChange={(event) => updateSetting('direccion', event.target.value)}
            />
          </label>
          <label className="text-sm sm:col-span-2">
            Mensaje al pie
            <input
              className="mt-1 w-full rounded border px-3 py-2"
              maxLength={500}
              value={settings.mensajePie ?? ''}
              onChange={(event) => updateSetting('mensajePie', event.target.value)}
            />
          </label>
          <button
            type="button"
            disabled={loading || !settings.nombre.trim()}
            className="w-fit rounded bg-slate-900 px-4 py-2 font-semibold text-white disabled:opacity-50"
            onClick={() => void saveSettings()}
          >
            {loading ? 'Guardando…' : 'Guardar datos'}
          </button>
        </div>
      )}
      {error && (
        <p
          role="alert"
          className="mt-3 rounded border border-red-300 bg-red-50 p-3 text-sm text-red-900"
        >
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="mt-3 text-sm text-green-800">
          {notice}
        </p>
      )}
      {activeDocument && (
        <div className="mt-4 rounded border p-3">
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-sm font-semibold">
              Formato{' '}
              <select
                className="ml-2 rounded border px-2 py-2"
                value={format}
                onChange={(event) => setFormat(event.target.value as typeof format)}
              >
                <option value="CARTA">Carta</option>
                <option value="TERMICO_80MM">Térmico 80 mm</option>
              </select>
            </label>
            {pdfUrl && (
              <a
                className="rounded border px-3 py-2 text-sm font-semibold"
                href={pdfUrl}
                download={`${activeDocument.id}-${format.toLowerCase()}.pdf`}
              >
                Descargar PDF
              </a>
            )}
            {pdfUrl && (
              <button
                type="button"
                className="rounded bg-blue-700 px-3 py-2 text-sm font-semibold text-white"
                onClick={() =>
                  document.getElementById('commercial-document-preview') &&
                  (
                    document.getElementById('commercial-document-preview') as HTMLIFrameElement
                  ).contentWindow?.print()
                }
              >
                Imprimir
              </button>
            )}
          </div>
          {pdfUrl ? (
            <iframe
              id="commercial-document-preview"
              title="Vista previa del comprobante PDF"
              src={pdfUrl}
              className="mt-3 h-[70vh] w-full rounded border"
            />
          ) : (
            <p role="status" className="mt-3">
              Preparando vista previa…
            </p>
          )}
        </div>
      )}
    </section>
  )
}
