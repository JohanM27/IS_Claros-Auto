# Comprobantes comerciales y reimpresión

El módulo de ventas emite comprobantes internos de ventas confirmadas, comprobantes por operación de cobro y estados de cuenta de cliente. El PDF admite papel carta y rollo térmico de 80 mm. Los comprobantes identifican explícitamente que no son documentos fiscales.

La emisión copia los datos comerciales, cliente, detalle, cantidades, importes y fecha en `DocumentoComercial`. Los comprobantes de venta y cobro son únicos por registro fuente; reabrirlos vuelve a usar la misma copia y no registra otro movimiento financiero. Cada estado de cuenta conserva la fecha y el historial consultados cuando se generó. El cambio de configuración solo se aplica a documentos posteriores.

`ConfiguracionComercial` usa una fila identificada como `TALLER`. El administrador puede registrar el nombre comercial, RTN, dirección, teléfono, correo y mensaje de pie. Antes de configurarla, solo se muestra el nombre genérico `Claros Auto`; no se inventan datos legales o de contacto.

## Permisos

- Administrador y recepcionista: emitir y consultar comprobantes y estados de cuenta.
- Solo administrador: consultar o actualizar los datos comerciales del taller.
- Los datos de costo, margen y ganancia no forman parte del contenido del documento.
- Las referencias de pago con doce o más dígitos se reducen a sus últimos cuatro dígitos.

La migración `20261212100000_documentos_comerciales` es aditiva. Debe aplicarse primero en una base de pruebas aislada y revisarse antes de cualquier despliegue de producción.
