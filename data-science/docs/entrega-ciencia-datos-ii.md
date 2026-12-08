# Ciencia de Datos II · entrega final

## 7. Modelos utilizados

Se compararon cuatro métodos para un pronóstico mensual de un paso por SKU. El historial de cada producto se completa con meses sin movimientos, cuyo consumo se representa como cero.

1. **Ingenuo:** repite el último valor mensual observado.
2. **Promedio móvil de tres meses:** promedia las últimas tres observaciones disponibles.
3. **Suavizado exponencial simple:** implementación de Statsmodels, nivel de inicio estimado y parámetro de suavizado fijo `alpha=0.3`. Fijar `alpha` reduce la estimación de parámetros en una serie de solo doce datos.
4. **Regresión lineal:** OLS de Statsmodels sobre el índice secuencial de meses.

La comparación usa validación cronológica con origen rodante y ventana expansiva: los seis primeros meses forman el entrenamiento inicial; luego se evalúan los seis meses restantes, uno a la vez. El corte de cada evaluación usa solo meses anteriores al objetivo. Para 8 SKU hay 48 predicciones de validación por modelo.

## 8. Resultados y métricas

La fuente localizada es `claros auto data limpia.csv` (el nombre difiere de `inventario_limpio.csv` en la descripción del proyecto). Está codificada en UTF-8 con BOM y delimitada por punto y coma. `Fecha Mensual` se conservó y validó contra `fecha`; el original no se modificó.

| Validación                    |                       Resultado medido |
| ----------------------------- | -------------------------------------: |
| Movimientos                   |                                  1,980 |
| Unidades consumidas           |                                  4,951 |
| SKU                           |                                      8 |
| Categorías                    |                                      4 |
| Meses                         | 12 (noviembre de 2025–octubre de 2026) |
| IDs de movimiento duplicados  |                 0 (la validación pasó) |
| Fechas mensuales discordantes |                 0 (la validación pasó) |

### Comparación en los seis meses fuera de muestra

| Modelo                       | MAE (unidades) | RMSE (unidades) |   MAPE | Reales cero excluidos del MAPE |
| ---------------------------- | -------------: | --------------: | -----: | -----------------------------: |
| Suavizado exponencial simple |          10.99 |           12.89 | 34.50% |                              0 |
| Promedio móvil               |          11.82 |           14.20 | 35.76% |                              0 |
| Ingenuo                      |          13.06 |           15.92 | 38.63% |                              0 |
| Regresión lineal             |          13.93 |           16.71 | 41.07% |                              0 |

Las métricas se calcularon realmente con 48 pares real/pronóstico por método. En este archivo no hubo observaciones reales iguales a cero dentro de los meses de validación; por eso MAPE no excluyó casos (48 incluidos por método). MAPE se interpreta como error porcentual medio de esta validación, no como exactitud o garantía futura.

**Método seleccionado:** Suavizado exponencial simple, por presentar el MAE menor entre los cuatro candidatos.

### Pronóstico de noviembre de 2026

| SKU     | Producto             | Categoría  | Consumo oct. 2026 | Demanda estimada | Variación frente a octubre |
| ------- | -------------------- | ---------- | ----------------: | ---------------: | -------------------------: |
| REP-001 | Filtro de aceite     | Filtros    |                81 |            93.46 |                    +15.38% |
| REP-002 | Pastillas de freno   | Frenos     |                89 |            73.63 |                    −17.27% |
| REP-003 | Bujía                | Motor      |                55 |            58.71 |                     +6.75% |
| REP-004 | Filtro de aire       | Filtros    |                44 |            45.49 |                     +3.39% |
| REP-005 | Filtro de cabina     | Filtros    |                42 |            36.91 |                    −12.12% |
| REP-006 | Correa de accesorios | Motor      |                30 |            30.79 |                     +2.63% |
| REP-007 | Disco de freno       | Frenos     |                32 |            27.08 |                    −15.38% |
| REP-008 | Amortiguador         | Suspensión |                25 |            19.40 |                    −22.40% |

La demanda estimada agregada suma **385.47 unidades** en los 8 SKU. El valor mayor es Filtro de aceite (REP-001), con 93.46 unidades estimadas. Se preservan más decimales en los CSV descargables que en esta tabla redondeada.

## 9. Decisiones que se pueden tomar

En un ejercicio académico se puede comparar el consumo reciente con el comportamiento de los SKU, identificar productos cuyo pronóstico sube o baja y discutir el error histórico de cada método. En una operación real, estas señales solo podrían iniciar una revisión humana de datos, disponibilidad y contexto; no constituyen una orden de compra ni una cantidad definitiva para reponer.

## 10. Valor agregado demostrado

- Se reproduce mediante Python el agregado mensual por SKU, con periodos vacíos explícitos.
- Se comparan cuatro métodos con los mismos cortes cronológicos, evitando medirlos con datos futuros.
- Se conserva el conjunto de evaluación fila por fila y se exportan tablas CSV compatibles con Power BI para ampliar el primer dashboard.
- Se separa el cálculo reproducible de la API y del panel administrativo, con ruta experimental aislada.

## 11. Limitaciones

- Los registros son simulados y no son evidencia de consumo real del taller.
- Hay solamente doce observaciones mensuales por SKU y seis meses de evaluación; métricas muestrales pequeñas pueden cambiar mucho con otro periodo.
- El patrón de un solo año no permite separar tendencia de estacionalidad anual fiable.
- El pronóstico es un valor puntual, sin intervalos ni explicación causal.
- No existen en el dataset stock, plazos de entrega, costos, órdenes abiertas ni sustitutos de producto. No es posible calcular punto de reorden o decidir compras.
- La selección por MAE favorece el menor error absoluto medio de esta evaluación concreta y no garantiza menor error futuro.

## 12. Futuras mejoras

Con autorización y datos operativos confiables: incorporar varios años de historial, existencias y tiempos de reposición; evaluar también horizontes de varios meses e intervalos de predicción; comparar contra pronósticos estacionales cuando haya ciclos suficientes; monitorear errores al observar nuevos meses; revisar resultados con recepción y mecánicos; y definir controles de acceso, retención y auditoría antes de cualquier integración operativa.

## 13. Bibliografía

1. Hyndman, R. J. y Athanasopoulos, G. _Forecasting: Principles and Practice_, 3.ª ed., sección 5.10, “Time series cross-validation”. Describe orígenes rodantes y entrenamiento restringido a observaciones anteriores. [https://otexts.com/fpp3/tscv.html](https://otexts.com/fpp3/tscv.html)
2. Hyndman, R. J. y Athanasopoulos, G. _Forecasting: Principles and Practice_, sección 8.1, “Simple exponential smoothing”. Describe el pronóstico de nivel constante y el suavizado de las observaciones. [https://otexts.com/fpp3/ses.html](https://otexts.com/fpp3/ses.html)
3. **Statsmodels**. Documentación API de `statsmodels.tsa.holtwinters.SimpleExpSmoothing`. [https://www.statsmodels.org/stable/generated/statsmodels.tsa.holtwinters.SimpleExpSmoothing.html](https://www.statsmodels.org/stable/generated/statsmodels.tsa.holtwinters.SimpleExpSmoothing.html)
4. **Statsmodels**. Documentación API de Ordinary Least Squares (`OLS`). [https://www.statsmodels.org/stable/generated/statsmodels.regression.linear_model.OLS.html](https://www.statsmodels.org/stable/generated/statsmodels.regression.linear_model.OLS.html)

## Reproducibilidad

Consulta [`../README.md`](../README.md) para crear el entorno, instalar dependencias, regenerar los resultados, correr pruebas y habilitar localmente la interfaz. Los valores de las tablas se obtuvieron del CSV indicado arriba con ese ejecutor.
