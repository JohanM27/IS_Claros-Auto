# Configuración y administración

## Horarios y citas (81)

En Configuración general, administración define los siete días de atención, intervalos separados para descansos, capacidades por intervalo, duración general o por servicio, anticipación, límite diario, fechas especiales y bloqueos por instantes en Honduras. Un día sin intervalos está cerrado. No hay feriados ni horarios sembrados automáticamente. Sin configuración persistida, las reservas se rechazan con 503 hasta que el administrador guarde su horario real.

La configuración completa se lee en `GET /api/configuracion/general` y se guarda de forma atómica mediante `PUT` con `datos`, `revision` y confirmación de conflictos. La revisión evita perder ediciones concurrentes. Los cambios que afectan reservas futuras devuelven 409 con referencias, fechas y motivos; el administrador puede confirmar conservando las reservas.

`GET /api/citas/disponibilidad?fecha=AAAA-MM-DD&serviceId=...` devuelve solo horarios, duración y motivos operativos, sin clientes. La pantalla pública usa esos horarios y la zona America/Tegucigalpa. El registro valida de nuevo dentro de transacción. Pendientes y confirmadas ocupan capacidad durante toda la duración guardada. Canceladas y completadas no reservan. Se usa un bloqueo transaccional PostgreSQL común a reservas, reprogramación y configuración. La clave UUID del navegador identifica reintentos del mismo formulario; una carga diferente con la misma clave se rechaza.

Recepción consulta configuración y disponibilidad mediante `/api/configuracion/disponibilidad`. `POST /api/configuracion/citas` permite reservas administrativas aun con citas en línea deshabilitadas. `PATCH /api/configuracion/citas/:id/reprogramar` libera y reasigna el intervalo atómicamente. No hay excepción administrativa a horarios o cupos.

La moneda permanece HNL y la zona permanece America/Tegucigalpa para conservar las reglas históricas. Las preferencias se guardan con el taller. El cliente público conserva el token seguro de consulta existente. Cancelación y reprogramación públicas no están habilitadas por este avance; no se permite actuar con solo un identificador.

Migración preparada: `20261219100000_configuracion_taller`. Las citas existentes reciben duración conservadora de 60 minutos; no existía duración histórica disponible. Deben revisarse antes de activar reservas. No se ejecutó ninguna migración remota ni se modificaron datos de clientes.

Pruebas unitarias: horarios, descansos, excepciones, bloqueos, duración, capacidad con intervalos disjuntos y superpuestos, límite diario, anticipación, cierre en línea y esquema. PostgreSQL real, reservas simultáneas y navegación completa requieren entorno aislado y permanecen pendientes. Los resultados de herramientas se registran al cerrar el commit.
`npm run lint`, builds de frontend/backend (incluyen typecheck), `db:validate` y `git diff --check` finalizaron correctamente. Suite: 316 aprobadas, 21 omitidas; después del panel administrativo se repitieron 15 pruebas relevantes, todas aprobadas.

## Cuentas del personal (83)

`/admin/configuracion/usuarios` permite buscar, filtrar, paginar, invitar, editar datos, cambiar rol o estado e iniciar recuperación. `/admin/perfil` permite editar datos personales y cambiar contraseña después de verificar la actual con Supabase. `/acceso-personal` permite establecer contraseña desde una sesión creada por un enlace de invitación o recuperación válido. Nunca se guardan contraseñas ni tokens internos.

Reutiliza StaffProfile (userId corresponde a Supabase Auth). Sus campos nuevos son opcionales para conservar perfiles históricos; las nuevas cuentas exigen nombre, apellido y correo válido. Las cuentas de mecánicos heredadas permanecen históricas, pero no pueden acceder ni crearse nuevas desde la administración. Los únicos roles operativos son ADMINISTRADOR y RECEPCIONISTA.

Configura exclusivamente en backend `SUPABASE_SERVICE_ROLE_KEY` y `STAFF_AUTH_REDIRECT_URL=https://<tu-dominio>/acceso-personal`. Autoriza esa URL en Supabase Auth y configura el transporte de correo del proveedor. Sin configuración se devuelve 503. Un envío aceptado no prueba recepción del correo. Supabase puede rechazar un reenvío a una cuenta ya activada; utiliza entonces recuperación. Los perfiles anteriores sin correo requieren asociarlo con la cuenta verificada desde edición administrativa; no se inventan correos ni últimos accesos.

En Render, agrega ambas variables al servicio **web backend** `IS_Claros-Auto`, no al sitio estático. La clave privada debe coincidir con el proyecto de `SUPABASE_URL` y nunca debe ir al repositorio ni al frontend. Guarda y despliega el servicio; luego recarga la lista de usuarios. La pantalla indica si falta la configuración mínima y solo ofrece «Enviar enlace de acceso» en perfiles activos con correo. Para crear una cuenta nueva se usa «Enviar invitación»; para una cuenta que ya existe en Supabase se envía recuperación. Si Supabase acepta el envío pero el destinatario no lo recibe, revisa Authentication Logs, la lista de URL permitidas y SMTP; la aplicación no puede confirmar la entrega del correo.

ProvisionCuenta conserva solicitudes idempotentes y su estado, sin enlaces ni secretos. Si ocurre un fallo después de crear Auth, la invitación queda pendiente: la tabla permite reconciliar con el identificador verificado en Supabase y valida igualdad del correo. No se borran cuentas preexistentes. Si no se conoce el resultado de la llamada externa, se exige revisión en lugar de repetir una creación a ciegas. Cambiar correo utiliza la API de Supabase y actualiza el perfil interno; si falla la actualización interna se intenta compensar el correo anterior y se informa cualquier fallo de reconciliación.

Todos los cambios de rol/estado se serializan con un bloqueo PostgreSQL antes de contar administradores activos. Se bloquea desactivar la cuenta propia, quitar al último administrador y desactivar responsables con caja abierta. El estado interno se aplica en cada solicitud protegida aun con JWT vigente. La sincronización de bloqueo con Auth informa advertencia si falla; el backend mantiene el bloqueo local. No existe borrado de usuarios ni de sus relaciones históricas.

Endpoints: `GET/POST /api/usuarios`, `GET/PATCH /api/usuarios/:id`, `PATCH /api/usuarios/:id/{estado,rol,correo}`, `POST /api/usuarios/:id/{invitacion,recuperar-contrasena}`, `POST /api/usuarios/provisiones/:id/reconciliar` y `GET/PATCH /api/usuarios/me`. Administración requiere rol en backend; el perfil propio rechaza campos de rol o estado.

Migración preparada: `20261220100000_cuentas_personal`. No aplicada a base remota. No se crearon, desactivaron ni enviaron correos a cuentas reales. Pruebas ejecutadas: 320 aprobadas, 21 omitidas. Incluyen roles y correos inválidos, escalamiento por HTTP, bloqueo con sesión vigente y reglas del último administrador/caja abierta. La concurrencia sobre PostgreSQL y el envío/compensación real con Supabase requieren cuentas y base aisladas y permanecen pendientes.
Verificaciones del commit 83: ESLint, typecheck mediante builds de frontend/backend, validación de Prisma y git diff --check correctos.

## Roles y permisos (84)

La pantalla `/admin/configuracion/permisos` muestra la matriz por módulos con búsqueda, permisos concedidos/denegados y protecciones. Antes de guardar o restaurar muestra permisos agregados/eliminados y cantidad de recepcionistas activos afectados, y exige confirmación. La revisión de configuración evita sobrescribir cambios simultáneos. La configuración guarda responsable y fecha. La [matriz completa](roles-permisos.md) documenta el catálogo real; no se crean permisos para módulos CRUD inexistentes.

El middleware autentica el token, consulta el perfil interno activo y carga permisos actuales en cada solicitud. El catálogo central mapea método/ruta a permisos, también para búsquedas, comprobantes y exportaciones. Las rutas nuevas no catalogadas requieren privilegio administrativo. No se confía en roles del cuerpo, JWT antiguo ni localStorage. Las restricciones de cada módulo sobre datos y propiedad se mantienen. El permiso de abonos se verifica además dentro del registro del cobro para diferenciarlo de un cobro completo.

La guardia de rutas muestra acceso denegado y protege acceso directo. El menú filtra módulos y acciones de caja, citas y ventas con los permisos actuales. La identidad se actualiza al enfocar la ventana o recibir 403; el backend aplica la revocación desde la siguiente solicitud. No hay permisos individuales ni manera de conceder capacidades sensibles a recepción.

Endpoints: `GET /api/roles`, `GET /api/permisos`, `GET/PUT /api/roles/:rol/permisos`, `POST /api/roles/:rol/permisos/restaurar`, `GET /api/usuarios/me/permisos`, `GET /api/auth/permisos`. El administrador no puede modificar sus permisos esenciales desde esas rutas. La migración `20261221100000_permisos_roles` crea únicamente almacenamiento de revocaciones y no siembra ni sobrescribe configuraciones.

Pruebas: matriz sensible, mapeo por método/ruta, política de recursos desconocidos, revocación con token vigente, manipulación del rol, permisos protegidos/códigos desconocidos, ruta directa y ocultamiento de acciones. No se desactivaron pruebas. Las pruebas de proveedor real, concurrencia de PostgreSQL y navegación integral con cuentas aisladas siguen pendientes; no se usaron usuarios de producción.

## Activación y pendientes operativos

Las tres migraciones están preparadas y ninguna fue aplicada a la base remota durante esta implementación. Antes de habilitar el módulo, aplicar las migraciones en una base autorizada, configurar la API administrativa de Supabase y su URL de retorno, revisar las duraciones de citas anteriores y guardar los horarios reales. Las preferencias generales se conservan en configuración; las pantallas anteriores conservan su presentación de calendario y paginación cuando no consumen una preferencia específica. La cancelación/reprogramación pública continúa sin habilitarse; el procedimiento administrativo sí está conectado. No se incorporaron logotipos, RTN, nuevos roles, auditoría independiente ni otras funcionalidades excluidas.

La creación de cuentas y los cambios de correo cruzan servicios y no tienen una transacción distribuida. ProvisionCuenta ofrece reconciliación de creación; para fallos de sincronización del correo se debe revisar Auth y el perfil interno conforme al error devuelto. El último acceso no se presenta sin una fuente confiable. Los estados de invitación describen solicitudes aceptadas por Supabase y no recepción de correo.

## Resultado de verificación final

Commit 81: d33f2d5. Commit 83: d82d842. El hash del commit 84 se informa al finalizar la ejecución mediante git log.

El cierre del commit 84 pasó ESLint, typecheck mediante builds de frontend/backend, validación Prisma y git diff --check. Suite final: 51 archivos aprobados, 5 omitidos; 336 pruebas aprobadas, 21 omitidas, 0 fallidas. Se corrigieron durante el desarrollo el montaje de la prueba HTTP de usuarios, la sincronía del JSON de modelos y la guardia de rutas públicas. La clave administrativa de Supabase no aparece en frontend/src. No se aplicaron migraciones remotas ni se ejecutaron pruebas destructivas o correos reales.

## Inventario de archivos del avance

A = creado, M = modificado respecto de main actualizado (a11967a).

```text
A	backend/prisma/migrations/20261219100000_configuracion_taller/migration.sql
A	backend/prisma/migrations/20261220100000_cuentas_personal/migration.sql
A	backend/prisma/migrations/20261221100000_permisos_roles/migration.sql
M	backend/prisma/schema.prisma
M	backend/src/app.ts
M	backend/src/modules/auth/auth.middleware.ts
M	backend/src/modules/auth/auth.routes.ts
M	backend/src/modules/auth/auth.types.ts
A	backend/src/modules/auth/permissions.catalog.ts
A	backend/src/modules/auth/permissions.repository.ts
A	backend/src/modules/auth/permissions.routes.ts
A	backend/src/modules/auth/permissions.test.ts
M	backend/src/modules/citas/cita.repository.ts
M	backend/src/modules/citas/cita.routes.ts
M	backend/src/modules/citas/cita.schema.ts
M	backend/src/modules/citas/cita.service.ts
M	backend/src/modules/citas/cita.types.ts
A	backend/src/modules/configuracion/agenda.test.ts
A	backend/src/modules/configuracion/agenda.ts
A	backend/src/modules/configuracion/configuracion.repository.ts
A	backend/src/modules/configuracion/configuracion.routes.ts
A	backend/src/modules/configuracion/usuarios.provider.ts
A	backend/src/modules/configuracion/usuarios.routes.ts
A	backend/src/modules/configuracion/usuarios.test.ts
A	backend/src/modules/configuracion/usuarios.validation.ts
M	backend/src/modules/ventas/pagos.repository.ts
A	docs/configuracion-administracion.md
M	docs/modelo-datos.json
A	docs/pr-configuracion-administracion.md
A	docs/roles-permisos.md
M	frontend/src/App.tsx
M	frontend/src/auth/AuthContext.tsx
A	frontend/src/auth/PermissionGuard.test.tsx
A	frontend/src/auth/PermissionGuard.tsx
A	frontend/src/components/AdminAvailability.tsx
M	frontend/src/components/AdminNavigation.tsx
M	frontend/src/components/AppointmentForm.test.tsx
M	frontend/src/components/AppointmentForm.tsx
M	frontend/src/pages/AdminPage.tsx
M	frontend/src/pages/CashDeskPage.tsx
A	frontend/src/pages/RolePermissionsPage.tsx
M	frontend/src/pages/SalesPage.tsx
A	frontend/src/pages/SettingsGeneralPage.tsx
A	frontend/src/pages/StaffAccessPage.tsx
A	frontend/src/pages/StaffUsersPage.tsx
M	frontend/src/services/api.ts
M	frontend/src/types/appointment.ts
```
