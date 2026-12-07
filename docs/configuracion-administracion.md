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
