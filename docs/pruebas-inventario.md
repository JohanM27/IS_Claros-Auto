# Informe de pruebas — módulo de inventario

Fecha del informe: 2026-12-05. Rama revisada: `funcionalidad/inventario-repuestos`. Este documento conserva resultados observados; las verificaciones remotas no se presentan como ejecutadas localmente.

## Matriz de escenarios

| ID | Módulo | Prueba | Datos de entrada | Resultado esperado | Resultado obtenido | Estado | Evidencia |
| --- | --- | --- | --- | --- | --- | --- | --- |
| INV-U01 | Reglas de stock | Estados disponible, bajo, agotado e inactivo | Stock y mínimos límite | Estado calculado sin mutar stock | Cubierto por `existencias.test.ts` | APROBADA | Suite local Vitest |
| INV-U02 | Movimientos | Validación de motivos, cantidades e idempotencia | Cargas válidas e inválidas | Rechazo de datos y duplicados no permitidos | Cubierto por `movimientos.validation.test.ts` y `inventario.validation.test.ts` | APROBADA | Suite local Vitest |
| INV-U03 | Exportación | XLSX válido y celdas de usuario como texto | Filas con valores y caracteres | Archivo ZIP/XLSX válido; datos no evaluados como fórmulas | Cubierto por `xlsx.test.ts` | APROBADA | Suite local Vitest |
| INV-I01 | PostgreSQL / Orden | Entrada → consumo → devolución → totales → Kardex → XLSX | Filtro 20, aceite 50 L, salida 1 y 4.5 L, devolución 0.5 L, mano de obra L 350 | Tras consumo: 19 y 45.5; totales L 1,180 + L 350 = L 1,530. Tras devolución: aceite 46 L, neto 4 L, repuestos L 1,080 y total L 1,430 | Implementada en integración PostgreSQL, no ejecutada en este checkout por falta de PostgreSQL local | PENDIENTE | CI ejecutará con PostgreSQL 16 al recibir push/PR |
| INV-I02 | Concurrencia | Órdenes de 7 y 6 con stock 10 | Confirmación simultánea | Una confirma; otra se rechaza; stock no negativo y un consumo | Implementada, ejecución PostgreSQL pendiente | PENDIENTE | Suite `inventario.postgres.integration.test.ts` |
| INV-I03 | Idempotencia | Confirmar la misma operación dos veces concurrentemente | Una línea por 4 unidades, misma clave | Un solo descuento y movimiento | Implementada, ejecución PostgreSQL pendiente | PENDIENTE | Suite `inventario.postgres.integration.test.ts` |
| INV-I04 | Concurrencia | Dos devoluciones de 3 para un consumo de 4 | Dos solicitudes simultáneas | Solo una devolución válida; no exceder original | Implementada, ejecución PostgreSQL pendiente | PENDIENTE | Suite `inventario.postgres.integration.test.ts` |
| INV-I05 | Transacciones | Fallo de FK al crear movimiento de entrada | UUID de usuario inexistente | Stock y conteo de movimientos sin cambios | Implementada, ejecución PostgreSQL pendiente | PENDIENTE | Suite `inventario.postgres.integration.test.ts` |
| INV-I06 | Concurrencia de estados | Confirmar repuesto mientras se finaliza orden | Línea pendiente y operaciones simultáneas | No queda orden finalizada con línea pendiente | Implementada, ejecución PostgreSQL pendiente | PENDIENTE | Suite `inventario.postgres.integration.test.ts` |
| INV-I07 | Orden cerrada | Añadir repuesto a orden finalizada | Solicitud de nueva línea | Rechazo `WORK_ORDER_CLOSED` | Implementada dentro de flujo integrado, ejecución PostgreSQL pendiente | PENDIENTE | Suite `inventario.postgres.integration.test.ts` |
| INV-S01 | Autorización | Permisos de inventario por rol | Administrador/recepcionista y endpoints | Costos, movimientos manuales, exportación e integridad solo según rol | Cubierto por tests de permisos/API existentes | APROBADA | `inventario.permissions.test.ts`, `inventario.api.test.ts`, `inventario.kardex.api.test.ts` |
| INV-S02 | Seguridad de endpoints | Token, autenticación y errores de API | Solicitudes autenticadas/no autorizadas | Rutas protegidas y errores normalizados | Tests de API existentes; falta una prueba PostgreSQL con identidad real de Supabase | PENDIENTE | `auth.api.test.ts` y tests de API; no hay sesión de Supabase aislada |
| INV-E01 | Interfaz | Catálogo, categorías, dashboard, movimientos y órdenes | DOM y eventos de interacción | Formularios, filtros y mensajes funcionales | Hay pruebas de componentes/páginas; no es una ejecución E2E real | PENDIENTE | Tests React existentes |
| INV-E02 | E2E/hardware | Lector físico y recorridos en navegador | Hardware y navegador reales | Lectura/Enter, sin envío accidental; flujos de usuario completos | No se ejecutó; Playwright/lector no configurados | NO EJECUTADA | Requiere entorno y hardware |
| INV-P01 | Rendimiento | Carga/concurrencia con volumen representativo | Datos de producción anonimizados y entorno medido | Latencias documentadas con volumen y límites explícitos | No se hizo benchmark; sin base de rendimiento | NO EJECUTADA | Pendiente de entorno aislado |

## Verificaciones ejecutadas localmente

- `npm test -- --reporter=dot`: 34 archivos y 234 pruebas aprobados en la corrida base. Las pruebas PostgreSQL nuevas están desactivadas sin `RUN_INVENTORY_PG_TESTS=1` y por eso no cuentan como aprobación de integración.
- `npm run lint`: aprobado en la corrida base.
- `npm run build`: frontend y backend aprobados en la corrida base.
- `npm --prefix backend run db:validate`: Prisma validado en la corrida base.
- Las pruebas PostgreSQL no pudieron ejecutarse localmente: Docker está instalado pero su daemon no está disponible y no se encontró un PostgreSQL local.
- E2E: no existe Playwright/Cypress configurado. Las pruebas de interfaz disponibles son Vitest/Testing Library.
- Cobertura: no se generó porcentaje; el repo no tiene instalado `@vitest/coverage-v8` ni otro provider. No se atribuye cobertura del 80% sin reporte.
- Auditoría de dependencias: `npm audit --omit=dev` en la raíz y frontend reportó 0 vulnerabilidades. El backend reportó inicialmente `cross-spawn` crítica y `effect` alta transitiva. Se actualizó `cross-spawn` de 7.0.6 a 7.1.2 con `npm audit fix` no forzado; la auditoría posterior dejó 3 alertas altas del árbol `effect` → `@prisma/config` → Prisma. npm propone bajar a Prisma 6 con `--force`; no se hizo porque sería un cambio mayor incompatible. Revisar actualización coordinada de Prisma antes del despliegue.
- Migraciones: no se ejecutó `migrate reset` ni se aplicó nada a producción en este cierre. El workflow de CI aplica migraciones solo a su PostgreSQL efímero.
- GitHub Actions y SonarCloud: resultado remoto pendiente; esta rama no se ha subido como parte de este trabajo.

## Observaciones y límites

- Reejecutar lint, pruebas, build y Prisma al cerrar el commit, pues son la verificación vigente de esta versión.
- La prueba de integración usa filas con IDs aleatorios y las limpia por escenario. Se debe ejecutarla solo contra una base exclusiva de pruebas.
- El Kardex declara límites de verificabilidad cuando no hay inventario inicial o cuando hay marcas de tiempo empatadas; no reconstruye eventos no registrados.
- Los permisos Supabase de base de datos no sustituyen la autorización de Express; las pruebas de roles existentes verifican esta última con middleware simulado.
- Un lector físico y un recorrido de navegador real siguen pendientes de hardware/ejecutor E2E.
