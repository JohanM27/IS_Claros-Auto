# Funcionalidad: módulo integral de inventario de repuestos

## Objetivo

Cerrar la documentación y ampliar la verificación del inventario y su integración con órdenes, con pruebas PostgreSQL reales aisladas en CI.

## Funcionalidades cubiertas por el módulo

- Catálogo de categorías y repuestos con SKU asignado por backend, unidades, códigos de barras y restricciones de stock.
- Entradas, salidas y ajustes mediante movimientos inmutables, cantidades decimales, costos Decimal e idempotencia.
- Alertas, resumen financiero restringido, historial paginado, Kardex y exportación XLSX.
- Consumo y devoluciones de repuestos desde órdenes, con transacciones, locks, claves idempotentes e historial.
- Protección de órdenes cerradas y verificación de integridad de inventario para administradores.

## Cambios de este commit

- Agrega pruebas de integración PostgreSQL para el flujo numérico de taller, concurrencia, idempotencia, rollback y finalización concurrente.
- Actualiza GitHub Actions para iniciar PostgreSQL efímero y aplicar migraciones solo en esa base antes de ejecutar pruebas.
- Añade el manual de usuario, matriz real de pruebas e instrucciones de entorno aislado; amplía la documentación del módulo.

## Base de datos y despliegue

No se añade ni modifica una migración. CI usa PostgreSQL 16 desechable y `prisma migrate deploy`; la base de producción no participa. No se ejecutó migración de producción. Confirmar que las migraciones ya aplicadas en el entorno destino están al día antes de desplegar una nueva versión.

## Seguridad y permisos

El módulo mantiene autorización de backend por roles y ocultamiento de costos para recepción. Las pruebas existentes de autorización/API están cubiertas por Vitest con middleware controlado; no se presenta esto como un test de integración de Supabase Auth real. No se incorporan credenciales.

## Pruebas y calidad

- Vitest: última corrida base local, 34 archivos / 234 pruebas aprobadas. La nueva suite PostgreSQL no fue ejecutada localmente.
- PostgreSQL/concurrencia: configurado para CI; resultado remoto pendiente hasta push/PR.
- Lint, build y `prisma validate`: corrida base aprobada. Reejecutar para el commit final.
- Auditoría: cero hallazgos raíz/frontend; el backend mantiene 3 alertas altas transitivas del paquete `effect` exigido por Prisma 7.10.1. Se corrigió la alerta crítica de `cross-spawn` con actualización compatible; no se aplicó un downgrade mayor de Prisma.
- Cobertura: sin provider instalado; sin porcentaje medido.
- E2E y benchmark: no configurados/ejecutados.

## Dependencias, riesgos y limitaciones

No se agregan dependencias. El principal riesgo de verificación es que los escenarios nuevos requieren que GitHub Actions pueda descargar y levantar PostgreSQL 16. No afirmar listo para producción hasta que la integración PostgreSQL pase en CI y se revise el resultado del PR. Ver [`pruebas-inventario.md`](pruebas-inventario.md) para evidencia y pendientes.

## Instrucciones de verificación

```powershell
npm run lint
npm test
npm --prefix backend run db:validate
npm run build
```

La integración PostgreSQL se activa desde el workflow CI. En local, usa una base desechable y sigue los comandos de [`inventario.md`](inventario.md).

## Checklist de revisión

- [ ] CI PostgreSQL, suite unitaria, lint y build aprobados.
- [ ] Migraciones revisadas para el entorno elegido; nunca ejecutar reset en una base existente.
- [ ] Revisar permisos y costos en los endpoints del inventario.
- [ ] Revisar el comportamiento de concurrencia y el rollback en PostgreSQL.
- [ ] Confirmar que ninguna variable real ni credencial se añadió al repositorio.
- [ ] Validar manualmente el catálogo, movimientos, órdenes, Kardex y exportación en un entorno de pruebas.
