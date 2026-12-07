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

ProvisionCuenta conserva solicitudes idempotentes y su estado, sin enlaces ni secretos. Si ocurre un fallo después de crear Auth, la invitación queda pendiente: la tabla permite reconciliar con el identificador verificado en Supabase y valida igualdad del correo. No se borran cuentas preexistentes. Si no se conoce el resultado de la llamada externa, se exige revisión en lugar de repetir una creación a ciegas. Cambiar correo utiliza la API de Supabase y actualiza el perfil interno; si falla la actualización interna se intenta compensar el correo anterior y se informa cualquier fallo de reconciliación.

Todos los cambios de rol/estado se serializan con un bloqueo PostgreSQL antes de contar administradores activos. Se bloquea desactivar la cuenta propia, quitar al último administrador y desactivar responsables con caja abierta. El estado interno se aplica en cada solicitud protegida aun con JWT vigente. La sincronización de bloqueo con Auth informa advertencia si falla; el backend mantiene el bloqueo local. No existe borrado de usuarios ni de sus relaciones históricas.

Endpoints: `GET/POST /api/usuarios`, `GET/PATCH /api/usuarios/:id`, `PATCH /api/usuarios/:id/{estado,rol,correo}`, `POST /api/usuarios/:id/{invitacion,recuperar-contrasena}`, `POST /api/usuarios/provisiones/:id/reconciliar` y `GET/PATCH /api/usuarios/me`. Administración requiere rol en backend; el perfil propio rechaza campos de rol o estado.

Migración preparada: `20261220100000_cuentas_personal`. No aplicada a base remota. No se crearon, desactivaron ni enviaron correos a cuentas reales. Pruebas ejecutadas: 320 aprobadas, 21 omitidas. Incluyen roles y correos inválidos, escalamiento por HTTP, bloqueo con sesión vigente y reglas del último administrador/caja abierta. La concurrencia sobre PostgreSQL y el envío/compensación real con Supabase requieren cuentas y base aisladas y permanecen pendientes.
Verificaciones del commit 83: ESLint, typecheck mediante builds de frontend/backend, validación de Prisma y git diff --check correctos.
