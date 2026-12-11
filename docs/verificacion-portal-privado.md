# Verificación del acceso al portal privado

## Qué ocurre al abrir `/admin`

El frontend está desplegado como una SPA estática en Render. El CDN entrega el HTML público de arranque para `/admin`; después, React comprueba la sesión y redirige a `/login` si no existe. Ese HTML no contiene registros de clientes, citas, órdenes ni información de sesión. Aun así, la respuesta inicial es `200`, por lo que un verificador que marque cualquier HTML en esa ruta puede reportar una fuga.

Los datos se autorizan en el backend, no en el navegador: Express valida el token de Supabase y el perfil del empleado antes de atender operaciones administrativas.

## Comprobar una ruta protegida

Para una comprobación HTTP sin sesión, usa el endpoint de citas administrativas:

```text
https://is-claros-auto.onrender.com/api/admin/citas
```

Sin el header `Authorization: Bearer <access_token>` válido, el backend debe responder `401` y no devolver citas. Desde PowerShell se puede comprobar con:

```powershell
curl.exe -i https://is-claros-auto.onrender.com/api/admin/citas
```

La respuesta esperada incluye `HTTP/2 401` y el código `AUTHENTICATION_REQUIRED`.

## Proteger también la ruta visual

El frontend incluye `frontend/server.mjs` para ejecutarlo como Render Web Service. En ese modo, el login entrega al servidor un token de Supabase, que se guarda en una cookie `HttpOnly`, `Secure` y `SameSite=Lax`. Antes de servir `/admin` o una ruta hija, el servidor comprueba el token con `/api/auth/me`. Sin sesión válida responde `401` y muestra un enlace a `/login`; si el backend no está disponible responde `503`. No envía el HTML de la aplicación en esos casos.

Este control se activa solo cuando el sitio público se sirve desde el Web Service. El Render Static Site actual seguirá respondiendo con el shell público hasta que su tráfico se migre. Consulta [despliegue](despliegue.md) para la configuración necesaria.
