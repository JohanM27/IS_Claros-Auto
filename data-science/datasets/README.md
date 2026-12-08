# Dataset académico

El análisis lee el CSV original ubicado en la raíz del repositorio. En este checkout su nombre es `claros auto data limpia.csv`; el ejecutor también busca `inventario_limpio.csv` y `data-science/datasets/inventario_limpio.csv` para facilitar su uso en otros equipos.

No se vuelve a guardar, sobrescribir ni transformar ese archivo. La columna opcional `Fecha Mensual` se valida contra el mes de `fecha`, pero el periodo se deriva de `fecha`.
