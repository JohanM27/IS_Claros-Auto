# Arquitectura de Claros Auto

La aplicación separa la interfaz React del backend Express y la persistencia PostgreSQL. El navegador solo comunica con `/api`; las credenciales de PostgreSQL y el cliente Prisma permanecen en el backend.

## Diagrama C4

### Contexto del sistema

```mermaid
C4Context
  title Contexto de Claros Auto
  Person(cliente, "Cliente", "Consulta servicios y solicita citas")
  Person(empleado, "Empleado del taller", "Accede al panel según su rol")
  System(claros, "Claros Auto", "Sitio público y sistema administrativo del taller")
  System_Ext(supabase, "Supabase", "Auth y PostgreSQL administrado")
  Rel(cliente, claros, "Consulta servicios y solicita una cita", "HTTPS")
  Rel(empleado, claros, "Inicia sesión y gestiona citas", "HTTPS")
  Rel(claros, supabase, "Verifica sesiones y persiste información", "HTTPS / PostgreSQL TLS")
```

### Contenedores principales

```mermaid
C4Container
  title Contenedores de Claros Auto
  Person(cliente, "Cliente", "Navegador")
  Person(empleado, "Empleado", "Navegador autenticado")
  System_Boundary(claros, "Claros Auto") {
    Container(web, "Frontend", "React, TypeScript, Vite", "Sitio público, autenticación y panel")
    Container(api, "API", "Node.js, Express, Prisma", "Validación, autorización, citas y órdenes")
  }
  System_Ext(auth, "Supabase Auth", "Identidad y sesiones de empleados")
  System_Ext(db, "Supabase PostgreSQL", "Datos del taller y perfiles de empleados")
  System_Ext(realtime, "Supabase Realtime", "Avisos privados de cambios en citas")
  Rel(cliente, web, "Usa", "HTTPS")
  Rel(empleado, web, "Usa", "HTTPS")
  Rel(web, api, "Solicitudes REST y bearer token", "HTTPS / JSON")
  Rel(web, auth, "Login y gestión de sesión", "HTTPS")
  Rel(api, auth, "Verifica tokens", "HTTPS")
  Rel(api, db, "Consulta y persiste", "PostgreSQL TLS")
  Rel(web, realtime, "Recibe avisos privados y vuelve a cargar por API", "WebSocket")
  Rel(db, realtime, "Emite solo el identificador de la cita", "Broadcast con RLS")
```

## Organización técnica

- `frontend/src/components`: formulario de cita, tarjetas de servicio y componentes compartidos.
- `frontend/src/pages`: vistas de inicio, catálogo y citas.
- `frontend/src/pages/WorkOrdersPage.tsx`: listado, búsqueda de cliente y formulario de registro de órdenes de trabajo.
- `frontend/src/services/api.ts`: cliente HTTP que transforma la entrada del formulario al contrato REST.
- `backend/src/config/database.ts`: `pg.Pool`, adaptador Prisma y cliente singleton.
- `backend/src/config/api.ts`: orígenes CORS permitidos.
- `backend/src/modules/servicios`: consulta de servicios activos.
- `backend/src/modules/citas`: validación Zod, rutas, controladores, lógica de token y persistencia.
- `frontend/src/pages/AdminPage.tsx`: carga las citas en paralelo con la verificación de perfil y actualiza la lista con avisos privados de Realtime.
- `backend/src/modules/ordenesTrabajo`: consulta administrativa de órdenes protegida por rol.
- `backend/src/modules/inventario`: resumen y administración protegida de categorías de repuestos.
- `backend/src/modules/ventas`: consultas protegidas de ventas, resumen real y detalle con snapshots históricos.
- `frontend/src/pages/InventoryCategoriesPage.tsx`: consulta y gestión administrativa de categorías de inventario.
- `frontend/src/pages/SalesPage.tsx`: resumen e historial inicial de ventas, sin acciones comerciales habilitadas.
- `backend/src/middleware/errorHandler.ts`: formato común de errores sin detalles internos.
- `backend/prisma/schema.prisma`: esquema relacional fuente.
- `backend/prisma/migrations`: migraciones versionadas.
- `backend/prisma/seed.ts`: catálogo inicial repetible de servicios.

Express limita el cuerpo JSON a 16 KB. El registro de citas acepta hasta 10 solicitudes por ventana de 15 minutos. CORS permite solo los orígenes declarados en `CORS_ORIGIN` (por defecto, el servidor Vite local). Las rutas de API están organizadas para inyectar dependencias en pruebas HTTP.

Los avisos Realtime del panel llevan únicamente el ID de la cita; los datos completos se vuelven a solicitar al endpoint protegido. Una política RLS verifica que la sesión tenga el rol de administrador o recepcionista. La actualización en vivo requiere aplicar la migración `20261120160000_realtime_citas`.

## Modelo relacional

```mermaid
erDiagram
  Customer ||--o{ Vehicle : posee
  Customer ||--o{ Appointment : solicita
  Vehicle ||--o{ Appointment : corresponde
  Service ||--o{ Appointment : seleccionada
  Customer ||--o{ WorkOrder : solicita
  Vehicle ||--o{ WorkOrder : corresponde
  Appointment ||--o| WorkOrder : origina

  Customer {
    uuid id PK
    varchar name
    varchar phone
    varchar email "opcional"
    timestamptz createdAt
  }
  Vehicle {
    uuid id PK
    uuid customerId FK
    varchar make
    varchar model
    smallint year
    varchar plate "opcional"
    timestamptz createdAt
  }
  Service {
    string id PK
    varchar slug UK
    varchar name
    varchar description
    boolean isActive
    timestamptz createdAt
  }
  Appointment {
    uuid id PK
    uuid customerId FK
    uuid vehicleId FK
    string serviceId FK
    timestamptz requestedAt
    varchar notes "opcional"
    AppointmentStatus status
    char lookupTokenHash
    timestamptz createdAt
  }
  WorkOrder {
    uuid id PK
    varchar numeroOrden UK
    uuid clienteId FK
    uuid vehiculoId FK
    uuid citaId FK "opcional y unico"
    varchar descripcionProblema
    varchar observaciones "opcional"
    varchar mecanicoResponsable "opcional, texto sin Auth"
    int kilometraje "opcional"
    uuid idempotencyKey UK
    char requestHash
    WorkOrderStatus estado
    timestamptz fechaIngreso
    timestamptz fechaCreacion
    timestamptz fechaActualizacion
  }
```

`AppointmentStatus` tiene los valores `PENDIENTE`, `CONFIRMADA`, `CANCELADA` y `COMPLETADA`; las citas nuevas siempre comienzan como `PENDIENTE`. Las claves foráneas restringen la eliminación de registros referenciados. Hay índices para teléfonos, relaciones, estado y fecha. El token de consulta sin procesar nunca se guarda; solo su hash SHA-256.

`WorkOrderStatus` contiene `ABIERTA`, `EN_DIAGNOSTICO`, `EN_PROCESO`, `FINALIZADA` y `CANCELADA`. Una orden puede crearse sin cita; si se vincula una cita, la relación es única y opcional. `mecanicoResponsable` es texto descriptivo, sin clave foránea a `auth.users` ni a `StaffProfile`. El módulo ofrece endpoints protegidos para búsqueda de clientes, citas compatibles, listado y registro. La secuencia de PostgreSQL asigna el número y una clave de idempotencia evita crear una segunda orden tras reintentos. La migración se versiona en el repositorio y debe aplicarse durante un despliegue controlado; no se ejecuta automáticamente contra Supabase desde el avance.

El módulo inicial de ventas se documenta en [ventas-facturacion.md](ventas-facturacion.md). Sus modelos y relaciones están preparados, junto con consultas autenticadas y vistas de lectura. La numeración interna `VEN-…` usa una secuencia PostgreSQL única; no es numeración fiscal. Las órdenes pueden relacionarse de forma única con una venta, y sus precios/consumos existentes no se vuelven a aplicar al inventario. Los importes se almacenan como `Decimal` en HNL. Cobros, saldos y facturación fiscal siguen pendientes y se muestran como no disponibles.

El archivo [modelo-datos.json](modelo-datos.json) representa los mismos modelos, campos, tipos, valores enum y relaciones que `schema.prisma`.

## Endpoints

| Método y ruta                                       | Función                                                      | Respuesta principal                                |
| --------------------------------------------------- | ------------------------------------------------------------ | -------------------------------------------------- |
| `GET /api/health`                                   | Verifica que la API está activa. No consulta PostgreSQL.     | `200 { status: "ok", service: "claros-auto-api" }` |
| `GET /api/servicios`                                | Devuelve servicios activos, sin datos privados.              | `200 { data: [...] }`                              |
| `POST /api/citas`                                   | Valida y guarda una solicitud con estado `PENDIENTE`.        | `201 { data: { id, status, lookupToken, ... } }`   |
| `GET /api/citas/:id`                                | Devuelve estado, fechas y servicio de una cita.              | `200 { data: ... }`                                |
| `GET /api/auth/me`                                  | Verifica sesión e identidad de empleado.                     | `200 { data: ... }`                                |
| `GET /api/admin/citas`                              | Lista citas para recepción y administración.                 | `200 { data: [...] }`                              |
| `PATCH /api/admin/citas/:id/estado`                 | Confirma o cancela una cita pendiente.                       | `200 { data: ... }`                                |
| `GET /api/admin/ordenes`                            | Lista órdenes para administración y recepción.               | `200 { data: [...] }`                              |
| `GET /api/admin/inventario/categorias`              | Lista categorías activas o todas, con búsqueda y paginación. | `200 { data: [...], pagination }`                  |
| `GET /api/admin/inventario/categorias/:id`          | Consulta una categoría y su cantidad de repuestos.           | `200 { data: {...} }`                              |
| `POST /api/admin/inventario/categorias`             | Crea una categoría activa (solo administración).             | `201 { data: {...} }`                              |
| `PATCH /api/admin/inventario/categorias/:id`        | Actualiza nombre o descripción (solo administración).        | `200 { data: {...} }`                              |
| `PATCH /api/admin/inventario/categorias/:id/estado` | Desactiva o reactiva (solo administración).                  | `200 { data: {...} }`                              |

`GET /api/citas/:id` requiere `Authorization: Bearer <lookupToken>`. Un token faltante o mal formado responde `401`; un token no coincidente devuelve `404` para no confirmar si existe la cita. Ningún endpoint ofrece un listado público de citas. Las respuestas de consulta usan `Cache-Control: no-store`.

La gestión de categorías, sus permisos y la regla transaccional de desactivación están descritos en [inventario.md](inventario.md). El módulo consulta el conteo de repuestos con `_count` de Prisma sin descargar el catálogo completo.

## Migraciones y configuración

Define `DATABASE_URL` en `backend/.env` con el URL PostgreSQL proporcionado por la instalación local o el proveedor administrado. No coloques esa variable en el frontend ni en el repositorio. `CORS_ORIGIN` admite una lista separada por comas, y `PORT` controla el puerto del backend.

Para aplicar migraciones versionadas y cargar el catálogo:

```bash
npm --prefix backend run db:migrate:deploy
npm --prefix backend run db:seed
```

Para cambios de esquema durante desarrollo, ejecuta `npm --prefix backend run db:migrate:dev -- --name descripcion`. Antes de producción, revisa el SQL de cada migración y verifica el estado con `db:migrate:status`.

## Autenticación y arquitectura de seguridad

Supabase Auth administra credenciales, login y sesiones. React usa `@supabase/supabase-js` con PKCE y `sessionStorage`; no hay registro público de empleados ni contraseñas en código. La clave anon/publishable identifica el proyecto, pero no concede permisos por sí misma.

El cliente envía el access token en `Authorization: Bearer ...`. Express valida el token con Supabase y consulta `StaffProfile` con el UUID verificado. La autorización de roles ocurre en el backend. Si Supabase no está configurado o no responde, la API falla de forma cerrada (`503`); un token ausente/inválido devuelve `401`; un empleado sin perfil o sin permisos devuelve `403`. No se aceptan roles en solicitudes ni metadatos editables.

`StaffProfile` enlaza el UUID de `auth.users` con `ADMINISTRADOR`, `RECEPCIONISTA` o el valor heredado `MECANICO`. Solo administración y recepción pueden iniciar una sesión de la aplicación. El middleware de Express rechaza el perfil `MECANICO` antes de crear la identidad de empleado, y el frontend cierra la sesión si el API no autoriza la cuenta. La migración activa RLS y revoca privilegios SQL de `anon` y `authenticated`; el backend conserva su conexión PostgreSQL. Las cuentas autorizadas se crean mediante el Dashboard y su rol se asigna administrativamente. No existe endpoint para asignar roles.

El enum `MECANICO` se conserva temporalmente para no alterar datos existentes. No se consultaron ni modificaron perfiles de Supabase. Para retirar de forma segura perfiles heredados, inspecciona primero los registros y confirma con el administrador qué cuentas corresponden a mecánicos:

```sql
SELECT "userId", "displayName", role
FROM public."StaffProfile"
WHERE role = 'MECANICO';
```

Tras validar cada UUID y aprobar la revocación, se puede retirar únicamente la asignación de rol (esto no elimina la cuenta `auth.users`):

```sql
DELETE FROM public."StaffProfile"
WHERE "userId" = 'UUID_VERIFICADO'
  AND role = 'MECANICO';
```

Si la cuenta de Supabase Auth también se debe deshabilitar o eliminar, hazlo por separado en el Dashboard tras revisar su uso y retención. No conviertas automáticamente un perfil de mecánico a recepción/administración ni elimines cuentas o historial. El enum puede retirarse en otra migración solo después de verificar que ya no hay filas `MECANICO` y evaluar los datos existentes.

| Acción                                | ADMINISTRADOR | RECEPCIONISTA | MECANICO |
| ------------------------------------- | ------------- | ------------- | -------- |
| Iniciar sesión en la aplicación       | Sí            | Sí            | No       |
| Consultar citas privadas              | Sí            | Sí            | No       |
| Confirmar/cancelar citas pendientes   | Sí            | Sí            | No       |
| Consultar órdenes de trabajo          | Sí            | Sí            | No       |
| Reabrir una cita confirmada/cancelada | No            | No            | No       |

El estado se actualiza con una operación condicional en PostgreSQL que solo cambia filas `PENDIENTE`. Las respuestas administrativas usan `Cache-Control: no-store` porque contienen datos personales.

Configura `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` en `frontend/.env`, y `SUPABASE_URL` y `SUPABASE_ANON_KEY` en `backend/.env`. La clave `service_role` no se utiliza. Mantén todos los `.env` fuera de Git. La decisión de autenticación y almacenamiento de roles está registrada en [ADR-002](adr/ADR-002-autenticacion.md).

## Verificación y limitaciones

`npm test` ejercita rutas públicas, autenticación, permisos y cambios administrativos con servicios inyectados, sin escribir en una base compartida. `npm --prefix backend run db:validate` valida el esquema y `db:check` verifica conexión, tablas y migraciones registradas. La suite contra PostgreSQL debe apuntar a una base de pruebas aislada; no se ejecutan escrituras de prueba en producción.

No se implementan disponibilidad/calendario ni confirmación automática; el taller confirma cada solicitud desde el panel. La consulta pública sigue requiriendo el token de cita que se muestra una vez al registrarla. Las órdenes de trabajo en este avance son solo modelo, consulta y pantalla inicial; no incluyen creación, edición, transición de estado, repuestos ni facturación. Administración de empleados, inventario y facturación quedan pendientes.
