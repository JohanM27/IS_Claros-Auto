import { Component, type ErrorInfo, type ReactNode } from 'react'

type Props = { children: ReactNode }
type State = { failed: boolean }

export class AppErrorBoundary extends Component<Props, State> {
  state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    void _error
    void _info
    // La pantalla de recuperación evita exponer datos de la sesión en registros del navegador.
  }

  render() {
    if (!this.state.failed) return this.props.children

    return (
      <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-5 px-5 text-slate-950">
        <h1 className="text-3xl font-bold">No se pudo mostrar esta página</h1>
        <p>Guarda cualquier información que tengas en otra pestaña antes de continuar.</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="min-h-11 self-start rounded-md bg-blue-700 px-5 font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
        >
          Recargar página
        </button>
      </main>
    )
  }
}
