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

## Límite del alojamiento estático

La ruta visual `/admin` no puede devolver `401` antes de servir el HTML mientras Render la aloje como sitio estático. Para proteger también esa respuesta inicial, el frontend tendría que pasar a un servidor o proxy que valide la sesión antes de entregar la aplicación. Las reglas de rewrite de un sitio estático no realizan esa validación.
