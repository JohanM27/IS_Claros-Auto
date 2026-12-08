# Caja unificada

Un único enlace **Caja** en la navegación administrativa agrupa todas las operaciones. Las secciones comparten cabecera y navegación, con direcciones propias para conservar recarga, enlaces directos y navegación del navegador.

| Sección            | Funciones                                                                          |
| ------------------ | ---------------------------------------------------------------------------------- |
| Resumen            | Estado, saldo, sesiones recientes y acciones de apertura, egreso, arqueo y cierre. |
| Vender y cobrar    | Venta de productos, órdenes finalizadas, detalle de venta y cobro.                 |
| Cuentas pendientes | Cartera, cuentas por cliente, abonos y vencimientos.                               |
| Historial          | Ventas, cobros, sesiones, movimientos, arqueos, diferencias y reportes.            |

## Uso diario por una sola persona

La pantalla principal ya no presenta pestañas. Si está cerrada pregunta **¿Con cuánto efectivo abres la caja?** y registra la apertura con el usuario autenticado y la hora del servidor. No pide seleccionar responsable ni turno.

Con la caja abierta muestra **Con cuánto abriste**, **Cobros en efectivo**, **Salidas de efectivo** y **Debería haber**. Las acciones principales son **Vender productos**, **Cobrar una orden** y **Cerrar caja**. Egresos y arqueo se encuentran en **Más opciones**. Cuentas pendientes e historial son enlaces secundarios.

El cierre ocurre en la misma pantalla: se consulta la versión actual de movimientos, se ingresa el efectivo contado y se informa **Caja cuadrada**, **Faltan** o **Sobran**. Se requiere una confirmación final antes de enviar el cierre. Las diferencias requieren motivo y autorización del administrador, como en el flujo anterior. Los importes se comparan en centavos enteros.

Las claves de idempotencia se conservan al reintentar la misma solicitud. Una vez confirmada la operación y actualizado su estado, se renuevan para la siguiente apertura o cierre. Las respuestas de cierre muestran el importe original y el contado; las últimas sesiones muestran con cuánto se abrió y cerró realmente. Un fallo al consultar el historial no impide consultar el estado actual.

Los pagos por tarjeta y transferencia no forman parte del efectivo esperado en el cajón. Se consultan en el historial de cobros.

Mientras el estado sea desconocido por carga o error no se anuncia la caja como cerrada ni se ofrecen operaciones que modifiquen sus saldos. Las páginas anteriores con conteo por denominaciones siguen disponibles por sus rutas originales.

Se mantienen los permisos existentes por operación y las rutas anteriores. La nueva consulta `/admin/caja/historial/ventas` exige `ventas.ver`. Las secciones y accesos internos se filtran por permiso; el enlace principal dirige a la primera sección autorizada.

No se alteran importes, inventario ni reglas del backend. Las aperturas y cierres simples usan los endpoints existentes con modo DIRECTO, conservando permisos, idempotencia, versión de movimientos y autorización de diferencias.

Pruebas: clasificación de rutas, navegación secundaria, permisos revocados, apertura con importe, reintentos, confirmación explícita del cierre, diferencias autorizadas y cambios en la versión de movimientos. La revisión visual utiliza datos ficticios en un servidor aislado, nunca registros de una base real.
