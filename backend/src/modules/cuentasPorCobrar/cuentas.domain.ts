function dayDistance(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

export function clasificarVencimiento(fecha: string | null, today: string, threshold = 7) {
  if (!fecha) return { estado: 'SIN_VENCIMIENTO' as const, diasVencidos: 0 }
  const difference = dayDistance(today, fecha)
  if (difference < 0) return { estado: 'VENCIDA' as const, diasVencidos: Math.abs(difference) }
  if (difference === 0) return { estado: 'VENCE_HOY' as const, diasVencidos: 0 }
  if (difference <= threshold) return { estado: 'POR_VENCER' as const, diasVencidos: 0 }
  return { estado: 'AL_DIA' as const, diasVencidos: 0 }
}
