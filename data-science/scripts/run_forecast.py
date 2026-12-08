"""Run the academic demand forecast and export Power BI-friendly artifacts."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys

import numpy as np
import pandas as pd

PROJECT_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from models.demand_forecasting import build_result_tables, load_dataset  # noqa: E402


def default_dataset() -> Path:
    candidates = (
        PROJECT_ROOT / "inventario_limpio.csv",
        PROJECT_ROOT / "claros auto data limpia.csv",
        PROJECT_ROOT / "data-science" / "datasets" / "inventario_limpio.csv",
    )
    return next((path for path in candidates if path.is_file()), candidates[0])


def _records(frame: pd.DataFrame) -> list[dict[str, object]]:
    records = frame.to_dict(orient="records")
    clean_records: list[dict[str, object]] = []
    for row in records:
        clean: dict[str, object] = {}
        for key, value in row.items():
            if isinstance(value, (pd.Timestamp, np.datetime64)):
                clean[key] = pd.Timestamp(value).strftime("%Y-%m-%d")
            elif pd.isna(value):
                clean[key] = None
            elif isinstance(value, np.generic):
                clean[key] = value.item()
            else:
                clean[key] = value
        clean_records.append(clean)
    return clean_records


def run(dataset: Path, output_dir: Path) -> dict[str, object]:
    source, validation = load_dataset(dataset)
    tables = build_result_tables(source)
    monthly = tables["monthly"]
    evaluation = tables["evaluation"]
    metrics = tables["metrics"]
    predictions = tables["predictions"]
    assert isinstance(monthly, pd.DataFrame)
    assert isinstance(evaluation, pd.DataFrame)
    assert isinstance(metrics, pd.DataFrame)
    assert isinstance(predictions, pd.DataFrame)
    selected_model = str(tables["selected_model"])

    output_dir.mkdir(parents=True, exist_ok=True)
    monthly_export = monthly.copy()
    monthly_export["mes"] = monthly_export["mes"].dt.strftime("%Y-%m-%d")
    monthly_export.to_csv(output_dir / "consumo_mensual.csv", index=False, encoding="utf-8-sig")

    evaluation_export = evaluation.copy()
    evaluation_export["mes_evaluado"] = evaluation_export["mes_evaluado"].dt.strftime("%Y-%m-%d")
    evaluation_export.to_csv(output_dir / "evaluacion_modelos.csv", index=False, encoding="utf-8-sig")
    metrics.to_csv(output_dir / "metricas_modelos.csv", index=False, encoding="utf-8-sig")

    predictions_export = predictions.copy()
    for column in ("ultimo_mes", "mes_prediccion"):
        predictions_export[column] = predictions_export[column].dt.strftime("%Y-%m-%d")
    predictions_export.to_csv(output_dir / "predicciones_demanda.csv", index=False, encoding="utf-8-sig")

    category_forecasts = (
        predictions.groupby("categoria", as_index=False)
        .agg(productos=("sku", "nunique"), demanda_estimada=("demanda_estimada", "sum"))
        .sort_values("demanda_estimada", ascending=False)
    )
    best_product = predictions.sort_values("demanda_estimada", ascending=False).iloc[0]
    dashboard = {
        "summary": {
            "unidadesHistoricas": validation.total_units,
            "demandaProximoMes": round(float(predictions["demanda_estimada"].sum()), 2),
            "productosAnalizados": validation.products,
            "productoMayorDemanda": {
                "sku": str(best_product["sku"]),
                "producto": str(best_product["producto"]),
                "demandaEstimada": float(best_product["demanda_estimada"]),
            },
            "modeloSeleccionado": selected_model,
            "mesPrediccion": predictions.iloc[0]["mes_prediccion"].strftime("%Y-%m-%d"),
        },
        "history": _records(monthly),
        "predictions": _records(predictions),
        "categories": _records(category_forecasts),
        "metrics": _records(metrics),
        "evaluation": _records(evaluation),
        "validation": validation.__dict__,
    }
    with (output_dir / "dashboard.json").open("w", encoding="utf-8") as output:
        json.dump(dashboard, output, ensure_ascii=False, indent=2, allow_nan=False)
        output.write("\n")
    return dashboard


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", type=Path, default=default_dataset())
    parser.add_argument(
        "--output-dir", type=Path, default=PROJECT_ROOT / "data-science" / "results"
    )
    args = parser.parse_args()
    try:
        dashboard = run(args.dataset, args.output_dir)
    except (OSError, ValueError, pd.errors.ParserError) as error:
        parser.exit(2, f"Error: {error}\n")
    validation = dashboard["validation"]
    summary = dashboard["summary"]
    print(
        json.dumps(
            {
                "validacion": validation,
                "resumen": summary,
                "archivos": [
                    "predicciones_demanda.csv",
                    "metricas_modelos.csv",
                    "consumo_mensual.csv",
                    "evaluacion_modelos.csv",
                    "dashboard.json",
                ],
            },
            ensure_ascii=False,
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
