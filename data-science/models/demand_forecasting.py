"""Small-sample demand forecasting for the Claros Auto academic module."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Callable

import numpy as np
import pandas as pd
import statsmodels.api as sm
from statsmodels.tsa.holtwinters import SimpleExpSmoothing

EXPECTED_COLUMNS = {"id_movimiento", "fecha", "sku", "producto", "categoria", "cantidad"}
MODEL_NAMES = ("Ingenuo", "Promedio móvil", "Suavizado exponencial simple", "Regresión lineal")
MIN_TRAIN_MONTHS = 6
MOVING_AVERAGE_WINDOW = 3


class DatasetError(ValueError):
    """Raised when the supplied source file cannot be safely analyzed."""


@dataclass(frozen=True)
class DatasetValidation:
    path: str
    encoding: str
    delimiter: str
    rows: int
    total_units: int
    products: int
    categories: int
    months: int
    first_month: str
    last_month: str


def _read_source(path: Path) -> tuple[pd.DataFrame, str]:
    errors: list[str] = []
    for encoding in ("utf-8-sig", "cp1252"):
        try:
            return pd.read_csv(path, sep=";", encoding=encoding), encoding
        except UnicodeDecodeError as error:
            errors.append(str(error))
    raise DatasetError("No fue posible leer el CSV como UTF-8 o Windows-1252: " + "; ".join(errors))


def load_dataset(path: str | Path) -> tuple[pd.DataFrame, DatasetValidation]:
    """Read, type and validate the original semicolon-delimited Power BI export."""
    source = Path(path)
    if not source.is_file():
        raise DatasetError(f"No se encontró el dataset: {source}")

    frame, encoding = _read_source(source)
    missing = EXPECTED_COLUMNS.difference(frame.columns)
    if missing:
        raise DatasetError("Faltan columnas obligatorias: " + ", ".join(sorted(missing)))
    if frame.empty:
        raise DatasetError("El dataset no contiene movimientos.")

    frame = frame.copy()
    frame["id_movimiento"] = pd.to_numeric(frame["id_movimiento"], errors="coerce")
    frame["cantidad"] = pd.to_numeric(frame["cantidad"], errors="coerce")
    spanish_months = {
        "ene": "Jan", "feb": "Feb", "mar": "Mar", "abr": "Apr", "may": "May",
        "jun": "Jun", "jul": "Jul", "ago": "Aug", "sep": "Sep", "set": "Sep",
        "oct": "Oct", "nov": "Nov", "dic": "Dec",
    }
    normalized_dates = frame["fecha"].astype(str).str.lower()
    normalized_dates = normalized_dates.str.replace(
        r"-(ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)-",
        lambda match: f"-{spanish_months[match.group(1)]}-",
        regex=True,
    )
    frame["fecha"] = pd.to_datetime(normalized_dates, errors="coerce", dayfirst=True, format="mixed")
    required_values = ["id_movimiento", "fecha", "sku", "producto", "categoria", "cantidad"]
    if frame[required_values].isna().any().any():
        raise DatasetError("Hay valores vacíos o con formato inválido en las columnas obligatorias.")
    if frame["id_movimiento"].duplicated().any():
        raise DatasetError("id_movimiento contiene identificadores duplicados.")
    if not np.isfinite(frame["id_movimiento"]).all() or not np.equal(
        frame["id_movimiento"], np.floor(frame["id_movimiento"])
    ).all():
        raise DatasetError("id_movimiento debe contener enteros válidos.")
    if (frame["cantidad"] <= 0).any():
        raise DatasetError("cantidad debe contener unidades positivas.")
    if not np.isfinite(frame["cantidad"]).all() or not np.equal(
        frame["cantidad"], np.floor(frame["cantidad"])
    ).all():
        raise DatasetError("cantidad debe contener unidades enteras válidas.")
    for column in ("sku", "producto", "categoria"):
        if frame[column].astype(str).str.strip().eq("").any():
            raise DatasetError(f"{column} contiene valores vacíos.")
    product_identity_counts = frame.groupby("sku")[["producto", "categoria"]].nunique()
    if (product_identity_counts > 1).any().any():
        raise DatasetError("Un SKU está asociado a más de un producto o categoría.")

    if "Fecha Mensual" in frame.columns:
        monthly_date = pd.to_datetime(frame["Fecha Mensual"], errors="coerce", dayfirst=True, format="mixed")
        if monthly_date.isna().any() or not monthly_date.dt.to_period("M").equals(frame["fecha"].dt.to_period("M")):
            raise DatasetError("Fecha Mensual no coincide con el mes de fecha.")

    frame["mes"] = frame["fecha"].dt.to_period("M").dt.to_timestamp()
    months = pd.date_range(frame["mes"].min(), frame["mes"].max(), freq="MS")
    if len(months) != 12:
        raise DatasetError(f"Se esperaban 12 meses consecutivos; se encontraron {len(months)}.")

    validation = DatasetValidation(
        path=source.name,
        encoding=encoding,
        delimiter=";",
        rows=len(frame),
        total_units=int(frame["cantidad"].sum()),
        products=int(frame["sku"].nunique()),
        categories=int(frame["categoria"].nunique()),
        months=len(months),
        first_month=months[0].strftime("%Y-%m"),
        last_month=months[-1].strftime("%Y-%m"),
    )
    frame.attrs["validation"] = validation
    return frame, validation


def monthly_consumption(frame: pd.DataFrame) -> pd.DataFrame:
    """Aggregate units per SKU and fill every SKU/month gap with zero."""
    if frame.empty:
        raise DatasetError("No hay movimientos para agrupar.")
    periods = pd.date_range(frame["mes"].min(), frame["mes"].max(), freq="MS")
    metadata = frame.groupby("sku", as_index=False).agg(
        producto=("producto", "first"), categoria=("categoria", "first")
    )
    actuals = frame.groupby(["sku", "mes"], as_index=False).agg(cantidad_consumida=("cantidad", "sum"))
    grid = pd.MultiIndex.from_product(
        [metadata["sku"].tolist(), periods], names=["sku", "mes"]
    ).to_frame(index=False)
    result = grid.merge(actuals, on=["sku", "mes"], how="left")
    result["cantidad_consumida"] = result["cantidad_consumida"].fillna(0).astype(int)
    result = result.merge(metadata, on="sku", how="left")
    return result[["mes", "sku", "producto", "categoria", "cantidad_consumida"]].sort_values(
        ["sku", "mes"]
    ).reset_index(drop=True)


def _naive(history: np.ndarray) -> float:
    return float(history[-1])


def _moving_average(history: np.ndarray) -> float:
    return float(np.mean(history[-MOVING_AVERAGE_WINDOW:]))


def _simple_exponential_smoothing(history: np.ndarray) -> float:
    if np.allclose(history, history[0]):
        return float(history[0])
    return float(
        SimpleExpSmoothing(history, initialization_method="estimated")
        .fit(smoothing_level=0.3, optimized=False)
        .forecast(1)[0]
    )


def _linear_regression(history: np.ndarray) -> float:
    index = np.arange(len(history), dtype=float)
    model = sm.OLS(history, sm.add_constant(index)).fit()
    next_period = np.array([[1.0, float(len(history))]])
    return float(model.predict(next_period)[0])


FORECASTERS: dict[str, Callable[[np.ndarray], float]] = {
    MODEL_NAMES[0]: _naive,
    MODEL_NAMES[1]: _moving_average,
    MODEL_NAMES[2]: _simple_exponential_smoothing,
    MODEL_NAMES[3]: _linear_regression,
}


def expanding_window_evaluation(monthly: pd.DataFrame) -> pd.DataFrame:
    """Evaluate one month at a time; each SKU's forecast sees only earlier months."""
    evaluation: list[dict[str, object]] = []
    for sku, series in monthly.groupby("sku", sort=True):
        series = series.sort_values("mes").reset_index(drop=True)
        actuals = series["cantidad_consumida"].to_numpy(dtype=float)
        for target_index in range(MIN_TRAIN_MONTHS, len(series)):
            history = actuals[:target_index]
            actual = float(actuals[target_index])
            target_month = pd.Timestamp(series.loc[target_index, "mes"])
            for model_name, forecast in FORECASTERS.items():
                predicted = max(0.0, forecast(history))
                evaluation.append(
                    {
                        "sku": sku,
                        "mes_evaluado": target_month,
                        "meses_entrenamiento": target_index,
                        "modelo": model_name,
                        "real": actual,
                        "prediccion": predicted,
                        "error_absoluto": abs(actual - predicted),
                        "error_cuadratico": (actual - predicted) ** 2,
                        "mape_incluido": actual != 0,
                        "error_porcentual_absoluto": abs((actual - predicted) / actual) * 100
                        if actual != 0
                        else np.nan,
                    }
                )
    return pd.DataFrame(evaluation)


def model_metrics(evaluation: pd.DataFrame) -> pd.DataFrame:
    """Aggregate MAE, RMSE and zero-excluded MAPE by model."""
    rows: list[dict[str, object]] = []
    for model_name in MODEL_NAMES:
        subset = evaluation.loc[evaluation["modelo"] == model_name]
        valid_mape = subset.loc[subset["mape_incluido"], "error_porcentual_absoluto"]
        rows.append(
            {
                "modelo": model_name,
                "mae": float(subset["error_absoluto"].mean()),
                "rmse": float(np.sqrt(subset["error_cuadratico"].mean())),
                "mape_porcentaje": float(valid_mape.mean()) if not valid_mape.empty else np.nan,
                "casos_mape_excluidos": int((~subset["mape_incluido"]).sum()),
                "casos_evaluados": int(len(subset)),
                "casos_mape_incluidos": int(len(valid_mape)),
            }
        )
    return pd.DataFrame(rows).sort_values(["mae", "rmse", "modelo"], kind="stable").reset_index(drop=True)


def forecast_next_month(monthly: pd.DataFrame, selected_model: str) -> pd.DataFrame:
    if selected_model not in FORECASTERS:
        raise DatasetError(f"Modelo seleccionado desconocido: {selected_model}")
    next_month = pd.Timestamp(monthly["mes"].max()) + pd.offsets.MonthBegin(1)
    forecasts: list[dict[str, object]] = []
    for sku, series in monthly.groupby("sku", sort=True):
        series = series.sort_values("mes")
        history = series["cantidad_consumida"].to_numpy(dtype=float)
        last = series.iloc[-1]
        forecasts.append(
            {
                "sku": sku,
                "producto": last["producto"],
                "categoria": last["categoria"],
                "ultimo_mes": pd.Timestamp(last["mes"]),
                "consumo_ultimo_mes": int(last["cantidad_consumida"]),
                "mes_prediccion": next_month,
                "demanda_estimada": max(0.0, FORECASTERS[selected_model](history)),
                "modelo": selected_model,
            }
        )
    result = pd.DataFrame(forecasts)
    result["demanda_estimada"] = result["demanda_estimada"].round(2)
    result["variacion_porcentual"] = np.where(
        result["consumo_ultimo_mes"] != 0,
        (result["demanda_estimada"] - result["consumo_ultimo_mes"])
        / result["consumo_ultimo_mes"]
        * 100,
        np.nan,
    )
    return result


def build_result_tables(frame: pd.DataFrame) -> dict[str, pd.DataFrame | str]:
    monthly = monthly_consumption(frame)
    evaluation = expanding_window_evaluation(monthly)
    metrics = model_metrics(evaluation)
    selected_model = str(metrics.iloc[0]["modelo"])
    predictions = forecast_next_month(monthly, selected_model)
    return {
        "monthly": monthly,
        "evaluation": evaluation,
        "metrics": metrics,
        "predictions": predictions,
        "selected_model": selected_model,
    }
