import type { InventoryPart } from '../services/api'

const styles: Record<InventoryPart['estadoDisponibilidad'], string> = {
  DISPONIBLE: 'border-green-200 bg-green-50 text-green-800',
  STOCK_BAJO: 'border-amber-200 bg-amber-50 text-amber-900',
  AGOTADO: 'border-red-200 bg-red-50 text-red-800',
  INACTIVO: 'border-slate-300 bg-slate-100 text-slate-700',
}

const labels: Record<InventoryPart['estadoDisponibilidad'], string> = {
  DISPONIBLE: 'Disponible',
  STOCK_BAJO: 'Stock bajo',
  AGOTADO: 'Agotado',
  INACTIVO: 'Inactivo',
}

export function InventoryAvailabilityBadge({
  status,
}: {
  status: InventoryPart['estadoDisponibilidad']
}) {
  return (
    <span
      className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${styles[status]}`}
    >
      {labels[status]}
    </span>
  )
}
