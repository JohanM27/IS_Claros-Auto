# Experiencia de uso y cierre de órdenes

## Flujo de trabajo

1. Recepción registra cliente, vehículo y problema reportado. Una orden abierta puede estar vacía durante el diagnóstico.
2. El personal registra y guarda la mano de obra y confirma los repuestos utilizados.
3. Antes de finalizar, el servidor verifica los movimientos de inventario y exige al menos un concepto con importe positivo: mano de obra o consumo neto de repuestos.
4. La orden finalizada se consulta en Caja → Órdenes finalizadas, donde se revisa la factura y se cobra.

## Reglas de cierre

- Las órdenes sin importe positivo reciben `409 WORK_ORDER_NOT_BILLABLE`. No se modifica el estado ni el historial.
- Los repuestos pendientes o con movimientos inconsistentes siguen bloqueando la finalización.
- Piezas retiradas o totalmente devueltas no cuentan como consumo cobrable. Una línea de precio cero no permite cerrar por sí sola.
- Una reparación que solo lleva mano de obra es válida; no se obliga a registrar piezas que no se usaron.
- La revisión se ejecuta dentro de la transacción de estado, bajo el bloqueo de la orden. La edición de trabajos ya usa ese mismo bloqueo.
- Facturación también rechaza totales no positivos. La cola de caja excluye órdenes históricas sin líneas positivas para que una orden vacía no interrumpa el listado.
- No se reabren ni modifican automáticamente órdenes históricas. No se requieren migraciones.

## Organización visual

Portada clara con especialidades agrupadas y datos reales de contacto. Administración con identidad estable en el menú, título de página en el área de trabajo y controles y tablas consistentes. La agenda solo muestra avisos de cartera si hay cuentas que requieren atención.

El detalle de la orden sigue cliente → vehículo → trabajo → repuestos → cambio de estado. Historial y cita relacionada se despliegan cuando hacen falta. El acceso a facturación se vuelve a consultar al cambiar el estado, para mostrarlo después de finalizar.

Los estilos de esta evolución están en `frontend/src/workspace.css`, cargados después de los estilos anteriores. Se aplican a las superficies compartidas de portada, catálogo, citas y administración, manteniendo permisos y funciones específicas.

## Verificación

Ejecutar `npm test`, `npm run lint` y `npm run build`. Las pruebas de repositorio incluyen orden vacía, mano de obra gratuita, mano de obra positiva, piezas cobrables, precio cero y devolución total. Las pruebas de facturación cubren total cero y filtros de la cola. Las pruebas PostgreSQL requieren una base aislada y se omiten si no está configurada.

Las capturas de portada y agenda se revisaron a 1440 × 1000 y 390 × 844. La agenda se capturó tanto vacía como con una fila de demostración, con una sesión ficticia en un visor de revisión aislado; no sustituye la revisión con datos reales. El visor y las capturas permanecen excluidos de Git bajo `.impeccable/review/`.

Resultado local: 357 pruebas aprobadas, 25 omitidas por configuración de integración; lint y compilación de frontend y backend aprobados. Las pruebas no escriben en la base de producción.
