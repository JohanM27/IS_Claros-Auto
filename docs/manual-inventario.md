# Manual de inventario — Claros Auto

Este manual describe las pantallas actuales del panel administrativo. Inicia sesión con una cuenta autorizada y abre **Inventario** desde el menú. El stock cambia mediante movimientos confirmados o consumos y devoluciones autorizados desde órdenes; no se edita directamente en el catálogo.

## Permisos por rol

| Acción | Administrador | Recepcionista |
| --- | --- | --- |
| Consultar productos activos, disponibilidad y precio de venta | Sí | Sí |
| Crear, editar, activar/desactivar categorías y repuestos | Sí | No |
| Ver costos de compra e indicadores financieros | Sí | No |
| Configurar mínimos y registrar entradas, salidas o ajustes manuales | Sí | No |
| Ver alertas operativas e historial/Kardex de productos activos | Sí | Sí |
| Exportar XLSX y ejecutar verificación de integridad | Sí | No |
| Agregar/confirmar repuestos en órdenes y registrar devoluciones normales | Según permisos de la orden | Según permisos de la orden |

Los mecánicos son responsables de trabajo y no tienen cuenta de acceso al sistema.

## Categorías y catálogo

1. En **Inventario → Categorías**, crea la categoría con su nombre. El nombre no puede duplicarse. Un administrador puede editarla y cambiar su estado; la desactivación se restringe si hay productos activos asociados.
2. En **Inventario → Repuestos**, registra nombre, categoría, unidad, precios y stock mínimo. SKU se asigna en el servidor. Puedes capturar código de barras, número de parte y marca cuando existan.
3. El producto empieza con stock cero. Registra una entrada para incorporar existencias. Los códigos de barras se almacenan como texto para conservar ceros iniciales.
4. Busca por nombre, SKU, código, número de parte o marca. Usa filtros y paginación para encontrar productos.
5. Para actualizar el umbral de alerta, edita el mínimo del producto. Esto no suma ni resta stock.
6. Para retirar temporalmente un producto, desactívalo; no se elimina el historial ni se reutiliza el SKU.

## Entradas, salidas y alertas

1. Abre **Inventario → Movimientos** y elige registrar entrada o salida.
2. Selecciona producto, cantidad y motivo. Para ajustes o motivo “Otro”, escribe la observación solicitada.
3. Revisa los datos y confirma. El backend valida stock y unidad, registra el usuario y guarda el movimiento con el cambio de existencias como una sola operación.
4. Una salida que excede stock se rechaza. No se pueden editar ni borrar movimientos confirmados; registra un movimiento correctivo autorizado con referencia al original.
5. Consulta **Alertas** para ver productos agotados o bajo el mínimo. El estado se calcula a partir de stock y mínimo vigentes.

Las unidades fraccionables admiten hasta tres decimales; piezas, juegos, pares, cajas y botellas requieren cantidades enteras.

## Repuestos en órdenes

1. En la orden abierta, busca y agrega el repuesto con cantidad. La disponibilidad es una consulta; el stock puede cambiar antes de la confirmación.
2. El sistema conserva el precio de venta histórico de la línea y vuelve a validar las existencias al confirmar.
3. Confirma los repuestos pendientes. La operación descuenta stock y genera movimientos de consumo dentro de una transacción. Si falta stock, no se confirma parcialmente.
4. Si una pieza no se utilizó y físicamente se recuperó, registra la devolución desde la línea de la orden con cantidad y motivo. No devuelvas materiales consumidos.
5. La cancelación de una orden no devuelve automáticamente los productos. Registra solamente las devoluciones físicas autorizadas.
6. Las órdenes finalizadas o canceladas quedan en modo de solo lectura. Para finalizar, resuelve las líneas pendientes.

## Historial, Kardex y reportes

- En **Movimientos → Historial general**, filtra por producto, tipo, motivo, fechas, categoría, marca, responsable o referencia. La recepcionista ve información operativa sin costos.
- En **Movimientos → Kardex**, busca un producto y revisa saldos, entradas, salidas y evolución por período. Si el historial no tiene inventario inicial confiable, el sistema indica que no puede verificar el saldo histórico completo.
- El administrador puede descargar el historial filtrado o el Kardex en Excel, con un límite de 5,000 movimientos por archivo. Una exportación no altera existencias.
- **Verificar integridad** es una consulta de solo lectura para el administrador. Atiende las inconsistencias con revisión autorizada; no crea movimientos para reparar saldos.

Los valores financieros son estimaciones operativas en lempiras, no ganancias realizadas ni una valoración contable.
