from pathlib import Path
import sys

import numpy as np
import pandas as pd
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from models.demand_forecasting import (  # noqa: E402
    DatasetError,
    expanding_window_evaluation,
    forecast_next_month,
    load_dataset,
    model_metrics,
    monthly_consumption,
)


def movements() -> pd.DataFrame:
    rows = []
    for sku, values in {"SKU-A": [5, 4, 0, 6, 8, 5, 3, 0, 7, 6, 4, 9], "SKU-B": [0] * 12}.items():
        for month_index, quantity in enumerate(values):
            month = pd.Timestamp("2025-11-01") + pd.offsets.MonthBegin(month_index)
            rows.append(
                {
                    "sku": sku,
                    "producto": f"Producto {sku}",
                    "categoria": "Filtros",
                    "mes": month,
                    "cantidad": quantity,
                }
            )
    return pd.DataFrame(rows)


def test_dataset_source_matches_expected_dimensions_without_editing_it():
    source = Path(__file__).resolve().parents[2] / "claros auto data limpia.csv"
    if not source.exists():
        pytest.skip("El archivo original no está disponible en este checkout.")
    frame, validation = load_dataset(source)
    assert validation.rows == 1980
    assert validation.total_units == 4951
    assert validation.products == 8
    assert validation.categories == 4
    assert (validation.first_month, validation.last_month) == ("2025-11", "2026-10")
    assert frame["fecha"].dtype.kind == "M"
    assert frame["cantidad"].dtype.kind in "if"


def test_monthly_aggregation_fills_missing_periods_with_zero():
    frame = movements().drop(index=[2])
    monthly = monthly_consumption(frame)
    product = monthly.loc[monthly["sku"] == "SKU-A"].sort_values("mes")
    assert len(product) == 12
    assert product.loc[product["mes"] == pd.Timestamp("2026-01-01"), "cantidad_consumida"].item() == 0


def test_expanding_evaluation_uses_only_observations_before_the_target_month():
    monthly = monthly_consumption(movements())
    evaluation = expanding_window_evaluation(monthly)
    first_fold = evaluation.loc[
        (evaluation["sku"] == "SKU-A")
        & (evaluation["mes_evaluado"] == pd.Timestamp("2026-05-01"))
    ]
    assert set(first_fold["meses_entrenamiento"]) == {6}
    assert len(first_fold) == 4
    naive = first_fold.loc[first_fold["modelo"] == "Ingenuo", "prediccion"].item()
    assert naive == 5


def test_metrics_exclude_real_zero_values_from_mape_and_report_count():
    monthly = monthly_consumption(movements())
    metrics = model_metrics(expanding_window_evaluation(monthly))
    assert set(metrics["casos_mape_excluidos"]) == {7}
    assert metrics["mape_porcentaje"].notna().all()


def test_forecast_is_per_sku_non_negative_and_follows_last_month():
    monthly = monthly_consumption(movements())
    predictions = forecast_next_month(monthly, "Regresión lineal")
    assert set(predictions["sku"]) == {"SKU-A", "SKU-B"}
    assert (predictions["demanda_estimada"] >= 0).all()
    assert set(predictions["mes_prediccion"]) == {pd.Timestamp("2026-11-01")}
    assert pd.isna(predictions.loc[predictions["sku"] == "SKU-B", "variacion_porcentual"].item())


def test_dataset_validation_rejects_missing_required_columns(tmp_path: Path):
    source = tmp_path / "invalid.csv"
    source.write_text("sku;cantidad\nSKU-A;2\n", encoding="utf-8")
    with pytest.raises(DatasetError, match="Faltan columnas"):
        load_dataset(source)
