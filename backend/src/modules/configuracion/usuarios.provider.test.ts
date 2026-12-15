import { describe, expect, it } from 'vitest'
import {
  canRetryStaffInvitation,
  checkAuthError,
  staffInvitationReady,
  validateStaffAuthRedirect,
} from './usuarios.provider.js'
import { HttpError } from '../../utils/httpError.js'

describe('redirección de activación del personal', () => {
  it('indica si el envío tiene la configuración mínima sin exponer credenciales', () => {
    const config = {
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'private-test-value',
      STAFF_AUTH_REDIRECT_URL: 'https://example.test/acceso-personal',
    }
    expect(staffInvitationReady(config, 'production')).toBe(true)
    expect(staffInvitationReady({ ...config, SUPABASE_SERVICE_ROLE_KEY: '' }, 'production')).toBe(false)
    expect(staffInvitationReady({ ...config, STAFF_AUTH_REDIRECT_URL: 'http://example.test/acceso-personal' }, 'production')).toBe(false)
  })
  it.each([
    'http://localhost:5173/acceso-personal',
    'http://127.0.0.1:5173/acceso-personal',
    'http://[::1]:5173/acceso-personal',
  ])('permite loopback únicamente en desarrollo: %s', (url) => {
    expect(() => validateStaffAuthRedirect(url, 'development')).not.toThrow()
    expect(() => validateStaffAuthRedirect(url, 'production')).toThrow()
    expect(() => validateStaffAuthRedirect(url, undefined)).toThrow()
  })
  it('acepta HTTPS para un sitio hospedado', () => {
    expect(() =>
      validateStaffAuthRedirect('https://example.test/acceso-personal', 'production'),
    ).not.toThrow()
  })
  it.each([
    'http://example.test/acceso-personal',
    'javascript:alert(1)',
    'file:///activacion',
    'invalida',
    'https://user:password@example.test/acceso-personal',
  ])('rechaza protocolos y credenciales no admitidos: %s', (url) => {
    expect(() => validateStaffAuthRedirect(url, 'development')).toThrow()
  })
})

describe('errores de administración de cuentas', () => {
  it('permite reintentar rechazos explícitos sin repetir fallos de resultado incierto', () => {
    expect(canRetryStaffInvitation(new HttpError(429, 'STAFF_AUTH_RATE_LIMIT', 'límite'))).toBe(
      true,
    )
    expect(canRetryStaffInvitation(new HttpError(502, 'STAFF_AUTH_ERROR', 'desconocido'))).toBe(
      false,
    )
    expect(
      canRetryStaffInvitation(new HttpError(409, 'STAFF_AUTH_ACCOUNT_EXISTS', 'existente')),
    ).toBe(false)
    expect(canRetryStaffInvitation(new Error('network failure'))).toBe(false)
  })
  it.each([
    ['over_email_send_rate_limit', 429, 'STAFF_AUTH_RATE_LIMIT'],
    ['over_request_rate_limit', 429, 'STAFF_AUTH_RATE_LIMIT'],
    ['email_address_not_authorized', 503, 'STAFF_AUTH_EMAIL_NOT_AUTHORIZED'],
    ['email_exists', 409, 'STAFF_AUTH_ACCOUNT_EXISTS'],
    ['user_already_exists', 409, 'STAFF_AUTH_ACCOUNT_EXISTS'],
    ['not_admin', 503, 'STAFF_AUTH_ADMIN_KEY_INVALID'],
    ['email_provider_disabled', 503, 'STAFF_AUTH_EMAIL_DISABLED'],
    ['email_address_invalid', 400, 'STAFF_AUTH_INVALID_INPUT'],
  ])('traduce %s sin exponer mensajes privados', (code, status, expectedCode) => {
    let caught: unknown
    try {
      checkAuthError({ code, message: 'mensaje privado del proveedor' })
    } catch (error) {
      caught = error
    }
    expect(caught).toMatchObject({ status, code: expectedCode })
    expect((caught as Error).message).not.toContain('mensaje privado')
  })
  it('identifica límites por estado HTTP aunque no llegue código', () => {
    expect(() => checkAuthError({ status: 429 })).toThrow('límite de envíos')
  })
  it('no lanza un error cuando el proveedor completó la operación', () => {
    expect(() => checkAuthError(null)).not.toThrow()
  })
  it('mantiene diagnósticos desconocidos sin incluir secretos ni mensajes crudos', () => {
    let caught: unknown
    try {
      checkAuthError({ code: 'token=secret', message: 'secret' })
    } catch (error) {
      caught = error
    }
    expect(caught).toMatchObject({ code: 'STAFF_AUTH_ERROR', details: { providerCode: 'unknown' } })
    expect((caught as Error).message).not.toContain('secret')
  })
})
