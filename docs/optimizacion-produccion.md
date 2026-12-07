# Optimización integral: verificación local

Rama: `mejora/optimizacion-produccion`. Esta verificación usa un PostgreSQL 18 aislado en `127.0.0.1:5434`, con usuarios y datos ficticios. No usa producción ni ejecuta cambios en Render o Railway.

## Resultados reproducibles

| Comprobación | Resultado local |
| --- | --- |
| Migraciones existentes | 30 aplicadas sin error sobre base de pruebas nueva. No se creó una migración en estos commits. |
| Suite completa con `RUN_INVENTORY_PG_TESTS=1` | 62 archivos, 373 pruebas aprobadas, 0 fallidas; última ejecución 88,14 s después de reinstalar desde el lockfile. |
| Typecheck de integraciones PostgreSQL | Aprobado con el mismo comando de CI. |
| Lint | `npm run lint` aprobado. |
| Bundle JavaScript de entrada | 388,00 kB antes; 68,43 kB tras los cambios medidos en build local. Es una reducción del archivo de entrada, no del conjunto completo de JavaScript. React y Supabase siguen en chunks compartidos. |
| Build de frontend y backend | Aprobado. |
| Prisma | Esquema validado; índices de ventas y pagos ya existían en la migración `20261213100000_reportes_indices` y ahora coinciden con el esquema Prisma. |
| Dependencias de producción | `npm audit --omit=dev` reportó 0 avisos en frontend y backend después de fijar `effect` 3.22.6 en el backend. Antes había 3 avisos altos en la cadena transitiva de Prisma. |
| Plan SQL local | `EXPLAIN (ANALYZE, BUFFERS)` para sumar ventas confirmadas desde 2026-01-01 usó `Venta_estado_fechaConfirmacion_idx`; 4 filas de prueba, 0,713 ms de ejecución. El conjunto es demasiado pequeño para estimar la latencia de producción. |

## Matriz de cobertura

| Área | Evidencia automatizada | Límite |
| --- | --- | --- |
| Autenticación, roles y permisos | Pruebas de API, contexto de autenticación, rutas protegidas y permisos. | No se verificó el proveedor externo de correo o recuperación de contraseña en vivo. |
| Configuración y citas | Pruebas de agenda, API de citas y formulario público. | No se ejecutó un recorrido real de navegador con reserva desde la página desplegada. |
| Clientes, vehículos y órdenes | Pruebas de API, repositorios, estados, registros y repuestos. | El recorrido de 21 pasos no está automatizado en un solo caso extremo a extremo. |
| Inventario | Integración PostgreSQL: entrada, consumo, devolución, Kardex, exportación y concurrencia. | No se probó un lector físico de códigos. |
| Ventas y facturación | Integración PostgreSQL: venta directa, orden, historial, documentos y doble confirmación. | No se imprimió un comprobante en hardware real. |
| Pagos y cuentas por cobrar | Integración PostgreSQL: abonos, idempotencia, cobros concurrentes y conciliación L 500 efectivo + L 930 transferencia sobre venta L 1.430. Se comprueba que solo L 500 llega a caja. | La prueba financiera no cubre apertura, arqueo y cierre de una sesión nueva con fondo L 2.000 en un mismo recorrido. |
| Caja | Pruebas de endpoints, autorización, validación de apertura, arqueo y cierre. | Falta integración PostgreSQL integral de caja con sesiones y movimientos concurrentes. |
| Frontend | Pruebas de navegación, formularios, permisos, responsive básico y recuperación de fallos de render. | Sin auditoría WCAG ni verificación de todos los tamaños y dispositivos físicos. |
| PWA, SEO | Build y revisión de manifiesto, service worker, metadatos y rutas indexables. | Sin prueba real de instalación, actualización sin conexión, Lighthouse o indexación de buscadores. |
| Seguridad | Pruebas de autorización y CORS existentes; telemetría verifica que no registre consultas ni tokens. `npm audit --omit=dev` local quedó sin avisos. | Sin pentest ni escaneo de producción. El `override` de `effect` debe revisarse al actualizar Prisma. |

La suite completa emitió una advertencia de deprecación de `pg`: `client.query()` sobre un cliente que ya ejecuta una consulta. Las pruebas pasaron, pero conviene localizarla antes de actualizar a `pg@9`.

## Alcance operativo

No se hizo push, merge, PR, migración de producción ni despliegue. GitHub Actions, SonarQube y Lighthouse requieren una ejecución posterior para obtener resultados verificables. La cobertura porcentual no se midió; no se presenta un valor estimado.
