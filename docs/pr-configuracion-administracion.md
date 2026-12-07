# Propuesta de PR

Origen: `funcionalidad/configuracion-administracion`

Destino: `main`

Título: Implementación de configuración general, usuarios y roles de Claros Auto

## Resumen

Las citas públicas consultan disponibilidad del servidor y validan horarios, descansos, duración, capacidad completa, bloqueos y anticipación antes de reservar. Administración puede configurar horarios semanales y especiales sin desplegar código, revisar reservas afectadas y reprogramar mediante las mismas reglas. Se conservan las citas históricas.

Se reutiliza StaffProfile para gestionar personal con Supabase Auth: invitación idempotente, reconciliación de fallos parciales, edición, rol, estado, recuperación y perfil propio. Se protege el último administrador y se impide desactivar cuentas con caja abierta.

La matriz de permisos central permite revocar operaciones de recepción y restaurarlas después de confirmar cambios. Se aplican permisos actuales en backend y guardias/navegación del frontend. Los permisos administrativos sensibles están protegidos.

## Migraciones y despliegue

- `20261219100000_configuracion_taller`: configuración y duración/idempotencia de citas.
- `20261220100000_cuentas_personal`: campos de personal y reconciliación de invitaciones.
- `20261221100000_permisos_roles`: revocaciones operativas por rol.

No se aplicaron a la base remota. Requieren revisión y ejecución autorizada antes de desplegar el código. Supabase administrativo exige SUPABASE_SERVICE_ROLE_KEY y STAFF_AUTH_REDIRECT_URL solo en backend. La URL de retorno HTTPS debe autorizarse en Auth. No se envían credenciales al frontend.

## Verificación y límites

Los resultados finales se registran en [configuración y administración](configuracion-administracion.md), junto con los pendientes de validación real. Las pruebas unitarias/HTTP usan identidades y respuestas aisladas. Correo real, fallos del proveedor y concurrencia de PostgreSQL necesitan entorno aislado. No se crearon usuarios reales ni se alteraron datos financieros. Las preferencias generales están persistidas; algunas pantallas anteriores mantienen su presentación actual. No se habilitan acciones públicas de cancelación o reprogramación.

Consultar la [matriz de permisos](roles-permisos.md). No se realizó push, merge, creación de PR ni despliegue automático.
