export type AgendaInterval = {
  inicio: string
  fin: string
  capacidad: number
}

export type Agenda = {
  zonaHoraria: 'America/Tegucigalpa'
  moneda: 'HNL'
  citasEnLineaActivas: boolean
  duracionPredeterminadaCita: number
  anticipacionMinimaMinutos: number
  anticipacionMaximaDias: number
  limiteCitasDiarias: number
  confirmacionAutomaticaCitas: boolean
  cancelacionClientePermitida: boolean
  anticipacionMinimaCancelacion: number
  reprogramacionClientePermitida: boolean
  mensajeCitasDeshabilitadas: string
  formatoHora: '12' | '24'
  vistaCalendario: 'dia' | 'semana' | 'mes'
  registrosPorPagina: 10 | 25 | 50
  primerDiaSemana: 0 | 1
  semana: AgendaInterval[][]
  especiales: Array<{ fecha: string; intervalos: AgendaInterval[] }>
  bloqueos: Array<{
    id: string
    inicio: string
    fin: string
    motivo: string
    activo: boolean
  }>
  duracionesServicio: Record<string, number>
}
