import { createClient } from '@supabase/supabase-js'
import { HttpError } from '../../utils/httpError.js'
export function staffInvitationReady(config: {
  SUPABASE_URL?: string
  SUPABASE_SERVICE_ROLE_KEY?: string
  STAFF_AUTH_REDIRECT_URL?: string
} = process.env, nodeEnv = process.env.NODE_ENV) {
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, STAFF_AUTH_REDIRECT_URL } = config
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !STAFF_AUTH_REDIRECT_URL) return false
  try {
    validateStaffAuthRedirect(STAFF_AUTH_REDIRECT_URL, nodeEnv)
    return true
  } catch {
    return false
  }
}
export function staffAuthProvider() {
  const url = process.env.SUPABASE_URL,
    key = process.env.SUPABASE_SERVICE_ROLE_KEY,
    redirect = process.env.STAFF_AUTH_REDIRECT_URL
  if (!url || !key || !redirect)
    throw new HttpError(
      503,
      'STAFF_AUTH_NOT_CONFIGURED',
      'Configura SUPABASE_SERVICE_ROLE_KEY y STAFF_AUTH_REDIRECT_URL en el backend para administrar cuentas.',
    )
  validateStaffAuthRedirect(redirect)
  return {
    client: createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    }),
    redirect,
  }
}
export function validateStaffAuthRedirect(redirect: string, nodeEnv = process.env.NODE_ENV) {
  let target: URL
  try {
    target = new URL(redirect)
  } catch {
    throw new HttpError(
      503,
      'INVALID_AUTH_REDIRECT',
      'La URL de activación del personal no es válida.',
    )
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(target.hostname)
  const localDevelopment =
    nodeEnv === 'development' && loopback && ['http:', 'https:'].includes(target.protocol)
  const hostedHttps = target.protocol === 'https:' && !loopback
  if ((!localDevelopment && !hostedHttps) || target.username || target.password)
    throw new HttpError(
      503,
      'INVALID_AUTH_REDIRECT',
      'Usa HTTPS para activar cuentas. En desarrollo se permite localhost; registra la URL en Supabase.',
    )
}
export function checkAuthError(error: unknown) {
  if (!error) return
  const provider =
    typeof error === 'object' && error !== null
      ? (error as { code?: unknown; status?: unknown })
      : {}
  const code = typeof provider.code === 'string' ? provider.code : ''
  if (
    ['over_email_send_rate_limit', 'over_request_rate_limit'].includes(code) ||
    provider.status === 429
  )
    throw new HttpError(
      429,
      'STAFF_AUTH_RATE_LIMIT',
      'Supabase alcanzó el límite de envíos. Espera antes de enviar otra invitación y revisa Authentication → Rate Limits. No vuelvas a crear las cuentas que ya aparecen en la lista.',
    )
  if (code === 'email_address_not_authorized')
    throw new HttpError(
      503,
      'STAFF_AUTH_EMAIL_NOT_AUTHORIZED',
      'El correo predeterminado de Supabase solo permite destinatarios autorizados del proyecto. Configura un proveedor SMTP propio en Supabase para invitar a este correo.',
    )
  if (['email_exists', 'user_already_exists', 'identity_already_exists'].includes(code))
    throw new HttpError(
      409,
      'STAFF_AUTH_ACCOUNT_EXISTS',
      'Ese correo ya tiene una cuenta en Supabase. Revisa la cuenta existente y usa Recuperación si necesita establecer su contraseña.',
    )
  if (['email_address_invalid', 'validation_failed'].includes(code))
    throw new HttpError(
      400,
      'STAFF_AUTH_INVALID_INPUT',
      'Supabase rechazó los datos. Revisa el correo electrónico antes de continuar.',
    )
  if (
    ['not_admin', 'bad_jwt', 'no_authorization'].includes(code) ||
    provider.status === 401 ||
    provider.status === 403
  )
    throw new HttpError(
      503,
      'STAFF_AUTH_ADMIN_KEY_INVALID',
      'Supabase rechazó la credencial administrativa. Revisa la clave privada y el proyecto configurados en el backend.',
    )
  if (code === 'email_provider_disabled')
    throw new HttpError(
      503,
      'STAFF_AUTH_EMAIL_DISABLED',
      'El acceso por correo está deshabilitado en Supabase. Revisa la configuración de Authentication.',
    )
  const safeCode = /^[a-z_]{1,80}$/.test(code) ? code : 'unknown'
  throw new HttpError(
    502,
    'STAFF_AUTH_ERROR',
    'Supabase no pudo completar la invitación o recuperación. Revisa Authentication → Logs y el proveedor de correo antes de reintentar.',
    { providerCode: safeCode },
  )
}

// Solo un rechazo explícito anterior al envío puede reintentarse con la misma solicitud.
// Los fallos ambiguos conservan REVISAR para evitar crear cuentas o enviar correos dos veces.
export function canRetryStaffInvitation(error: unknown) {
  return (
    error instanceof HttpError &&
    [
      'STAFF_AUTH_RATE_LIMIT',
      'STAFF_AUTH_EMAIL_NOT_AUTHORIZED',
      'STAFF_AUTH_ADMIN_KEY_INVALID',
      'STAFF_AUTH_EMAIL_DISABLED',
    ].includes(error.code)
  )
}
