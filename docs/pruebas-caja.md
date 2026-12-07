# Matriz de verificación de caja

La matriz registra verificaciones ejecutadas en este entorno. Las pruebas que requieren una base aislada, conexiones de hardware o un flujo completo con datos no disponibles permanecen pendientes.

| ID | Módulo | Descripción | Datos | Resultado esperado | Resultado obtenido | Estado | Evidencia / observaciones |
| --- | --- | --- | --- | --- | --- | --- | --- |
| CAJ-API-01 | API | Permisos, reportes y consultas de caja | ADMINISTRADOR, RECEPCIONISTA, MECANICO | Roles autorizados responden; mecánico bloqueado | 11 pruebas HTTP del archivo API pasaron, incluye validación de reportes y permisos | APROBADA | `backend/src/modules/caja/caja.api.test.ts` |
| CAJ-API-02 | Historial | Fechas, orden, filtros y página | ISO, egreso, retiro, page 2 / 50 | Filtros validados y delegados al repositorio | Comprobado por prueba HTTP | APROBADA | Pruebas API |
| CAJ-API-03 | Exportación | Descarga XLSX y PDF | Historial vacío de prueba | XLSX con MIME correcto y firma ZIP `PK`; PDF con MIME y encabezado PDF | Comprobado en HTTP | APROBADA | Pruebas API |
| CAJ-API-04 | Auditoría | Restricción por rol | Recepción y mecánico | Solo administración accede | Comprobado por prueba HTTP | APROBADA | Pruebas API |
| CAJ-STATIC-01 | Calidad | ESLint | Código del frontend y backend | Sin errores | `npm run lint` pasó | APROBADA | 6 dic 2026 |
| CAJ-STATIC-02 | Build | Frontend y backend | Build de producción local | Typecheck y build completan | `npm run build` pasó | APROBADA | 6 dic 2026 |
| CAJ-SUITE-01 | Suite automatizada | Pruebas del repositorio | Vitest | Sin fallas en pruebas ejecutadas | 47 archivos aprobaron, 5 omitidos; 310 pasaron y 21 omitidas | APROBADA | 6 dic 2026 |
| CAJ-DB-VALID-01 | Esquema | Validación Prisma | `backend/prisma/schema.prisma` | Esquema válido | `npm --prefix backend run db:validate` pasó | APROBADA | No se conecta ni modifica una base de datos |
| CAJ-DB-01 | PostgreSQL | Jornada integral, saldo 5,400 | Base de datos aislada | Cobros, movimientos, arqueo y cierre coherentes | No ejecutada: no hay base aislada configurada | PENDIENTE | No se simularon resultados |
| CAJ-DB-02 | Concurrencia | Apertura, retiros, cobro y cierre simultáneos | PostgreSQL aislado | Sin sesiones o saldos inconsistentes | No ejecutada | PENDIENTE | Requiere entorno aislado |
| CAJ-DB-03 | Transacciones | Rollback e idempotencia | Fallos inyectados / solicitudes repetidas | Sin registros parciales ni duplicados | No ejecutada integralmente contra PostgreSQL | PENDIENTE | Requiere pruebas de integración de datos |
| CAJ-UI-01 | Interfaz | Responsive, teclado e impresión real | Navegador y hardware | Interfaz accesible e impresión verificada | No ejecutada en navegador automatizado ni impresora física | PENDIENTE | Revisar manualmente antes de producción |
| CAJ-MIG-01 | Migración | Cierre e invariantes SQL | Base remota | Migración aplicada y triggers presentes | No aplicada a la base compartida | BLOQUEADA | La aprobación automática rechazó mutar la base posiblemente productiva |
