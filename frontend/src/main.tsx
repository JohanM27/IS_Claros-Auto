import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { AuthProvider } from './auth/AuthContext'
import { App } from './App'
import { PwaUpdateNotice } from './components/PwaUpdateNotice'
import { AppErrorBoundary } from './components/AppErrorBoundary'
import './styles.css'
import './workspace.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <AppErrorBoundary>
          <App />
        </AppErrorBoundary>
        <PwaUpdateNotice />
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>,
)
