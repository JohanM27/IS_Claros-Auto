# Predicción experimental de demanda

Módulo local de Ciencia de Datos II. No lee la base de datos ni el inventario de Claros Auto. Python genera resultados a partir del CSV académico; Express solo lee esos resultados locales y ofrece consultas a administradores cuando se habilita explícitamente en desarrollo.

## Requisitos y ejecución

Se requiere Python 3.11+, Node.js 22+ y npm. Desde la raíz del proyecto, en PowerShell:

```powershell
py -3.11 -m venv data-science/.venv
./data-science/.venv/Scripts/python.exe -m pip install -r data-science/requirements.txt
./data-science/.venv/Scripts/python.exe data-science/scripts/run_forecast.py
```

El script conserva el CSV de entrada y escribe los resultados en `data-science/results/`. Para señalar otra ruta:

```powershell
./data-science/.venv/Scripts/python.exe data-science/scripts/run_forecast.py --dataset "C:/ruta/inventario_limpio.csv" --output-dir data-science/results
```

Las pruebas Python se ejecutan con:

```powershell
./data-science/.venv/Scripts/python.exe -m pytest data-science/tests
```

## Habilitar la vista experimental local

Genera primero `dashboard.json`, configura las variables del backend de desarrollo y ejecuta ambos servidores en terminales separadas:

```powershell
$env:NODE_ENV = "development"
$env:DATA_SCIENCE_EXPERIMENTAL_ENABLED = "true"
$env:DATA_SCIENCE_RESULTS_DIR = (Resolve-Path "data-science/results").Path
npm --prefix backend run dev
```

En otra terminal inicia Vite con la configuración local habitual del proyecto:

```powershell
npm --prefix frontend run dev
```

Inicia sesión con una cuenta del rol `ADMINISTRADOR` y abre `/admin/inteligencia-inventario`. La aplicación ya debe tener configuradas sus variables locales de Supabase y API. Si el archivo de resultados no existe, vuelve a ejecutar el pronóstico. En producción, el endpoint responde como no encontrado incluso si la bandera quedó configurada.

## API experimental de solo lectura

Prefijo: `/api/admin/inteligencia-inventario`. Todas las rutas exigen sesión válida, rol `ADMINISTRADOR`, `DATA_SCIENCE_EXPERIMENTAL_ENABLED=true` y un entorno distinto de producción.

| Ruta                | Contenido                                           |
| ------------------- | --------------------------------------------------- |
| `GET /`             | Indicadores resumen                                 |
| `GET /historial`    | Consumo por SKU y mes                               |
| `GET /predicciones` | Estimación por producto                             |
| `GET /categorias`   | Demanda agregada por categoría                      |
| `GET /metricas`     | MAE, RMSE, MAPE y cantidad de exclusiones           |
| `GET /evaluacion`   | Errores de cada SKU, modelo y periodo de validación |
| `GET /modelo`       | Método elegido por MAE                              |

Los endpoints leen `dashboard.json` con el directorio configurado en `DATA_SCIENCE_RESULTS_DIR`; no consultan Prisma, Supabase ni servicios externos. Devuelven `Cache-Control: no-store`.

## Modelos y evaluación

El historial contiene 12 meses. Para cada SKU se reservan los primeros 6 meses como mínimo de entrenamiento y se pronostica cada uno de los siguientes 6 periodos en orden. La ventana se amplía un mes en cada corte y nunca incorpora el valor del mes que se evalúa. Son 48 pronósticos de evaluación por método (6 periodos × 8 SKU).

- **Ingenuo:** último consumo conocido.
- **Promedio móvil:** promedio de hasta los tres consumos más recientes.
- **Suavizado exponencial simple:** Statsmodels con nivel inicial estimado y `alpha=0.3` fijo, sin optimizar parámetros con una serie corta.
- **Regresión lineal:** mínimos cuadrados de Statsmodels sobre el índice cronológico mensual.

Se comparan MAE, RMSE y MAPE. MAPE ignora reales iguales a cero y reporta su cuenta; el método se selecciona por el MAE menor (RMSE y nombre se usan para desempates). El pronóstico final usa todo el historial, produce el mes siguiente al último periodo, se calcula por SKU y limita resultados a cero como mínimo. La variación porcentual no se informa si el consumo del último mes fue cero.

## Archivos de salida para Power BI

Los cuatro CSV usan UTF-8 con BOM, encabezados y coma como delimitador. Se pueden importar en Power BI desde **Obtener datos → Texto/CSV**:

- `predicciones_demanda.csv`: SKU, producto, categoría, último consumo, periodo y demanda estimada, variación y modelo.
- `metricas_modelos.csv`: métricas agregadas de comparación.
- `consumo_mensual.csv`: panel completo por SKU y mes, incluidos ceros.
- `evaluacion_modelos.csv`: cada pronóstico fuera de muestra y sus errores.

`dashboard.json` es la fuente de los endpoints y contiene los mismos resultados junto al resumen para la interfaz.

## Restricciones de interpretación

El aviso de la interfaz identifica permanentemente estos datos como simulados. El conjunto no incluye existencias actuales, tiempos de reposición, costos ni incertidumbre del pronóstico: por eso no se recomiendan compras definitivas, no se generan órdenes de compra y no se modifican existencias. Doce observaciones mensuales por SKU tampoco permiten modelar estacionalidad anual de forma fiable ni demostrar generalización a otros periodos.

Para resultados realmente operativos se necesitarían movimientos históricos reales, stock y reposición, control de calidad de los datos, más ciclos anuales, intervalos de predicción y validación con el personal del taller. La especificación académica y los valores medidos están en [`docs/entrega-ciencia-datos-ii.md`](docs/entrega-ciencia-datos-ii.md).
