"""Read and write lead sheets (xlsx + csv). The raw sheet is the contract between scraping and cleaning."""

from __future__ import annotations

import csv
from pathlib import Path
from typing import Iterable

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font
from openpyxl.utils import get_column_letter

RAW_COLUMNS = [
    "source", "query", "name", "category", "address", "phone", "website", "email", "email_source", "phone_site",
    "owner_name", "rating", "reviews", "source_url", "sponsored", "enrich_status", "industry", "search_city", "scraped_at",
]


def _cell(value: object) -> object:
    """Spreadsheet-safe value: lists joined, None empty, formulas neutralised (a cell starting with = + - @)."""
    if value is None:
        return ""
    if isinstance(value, (list, tuple, set)):
        value = "; ".join(str(v) for v in value)
    if isinstance(value, str) and value[:1] in ("=", "+", "-", "@") and not value[1:2].isdigit():
        return "'" + value
    return value


def _fit(ws) -> None:
    for i, col in enumerate(ws.iter_cols(min_row=1, max_row=min(ws.max_row, 200)), start=1):
        width = max((len(str(c.value)) for c in col if c.value is not None), default=8)
        ws.column_dimensions[get_column_letter(i)].width = min(max(width + 2, 8), 60)


def _write_rows(ws, columns: list[str], rows: Iterable[dict]) -> None:
    ws.append(columns)
    for c in ws[1]:
        c.font = Font(bold=True)
    for r in rows:
        ws.append([_cell(r.get(col)) for col in columns])
    ws.freeze_panes = "A2"
    _fit(ws)


def write_raw(rows: list[dict], xlsx_path: Path, columns: list[str] | None = None) -> tuple[Path, Path]:
    """Write leads_raw.xlsx and the matching .csv; returns both paths."""
    cols = columns or RAW_COLUMNS
    xlsx_path.parent.mkdir(parents=True, exist_ok=True)
    wb = Workbook()
    ws = wb.active
    ws.title = "Leads"
    _write_rows(ws, cols, rows)
    wb.save(xlsx_path)
    csv_path = xlsx_path.with_suffix(".csv")
    with csv_path.open("w", newline="", encoding="utf-8-sig") as fh:
        w = csv.writer(fh)
        w.writerow(cols)
        for r in rows:
            w.writerow([_cell(r.get(c)) for c in cols])
    return xlsx_path, csv_path


def write_workbook(path: Path, sheets: dict[str, tuple[list[str], list[dict]]]) -> Path:
    """Write several named sheets (e.g. Leads, Duplicates merged, Rejected) into one xlsx."""
    path.parent.mkdir(parents=True, exist_ok=True)
    wb = Workbook()
    wb.remove(wb.active)
    for title, (cols, rows) in sheets.items():
        _write_rows(wb.create_sheet(title[:31]), cols, rows)
    wb.save(path)
    return path


def _unguard(text: str) -> str:
    """Undo the formula guard added on write ("'=..." -> "=...")."""
    return text[1:] if text.startswith("'") and text[1:2] in ("=", "+", "-", "@") else text


def read_sheet(path: Path) -> list[dict[str, str]]:
    """Rows of the first sheet (xlsx) or the csv as {header: text}. Empty rows are skipped."""
    path = Path(path)
    if path.suffix.lower() == ".csv":
        with path.open(newline="", encoding="utf-8-sig") as fh:
            return [
                {(k or "").strip(): _unguard((v or "").strip()) for k, v in row.items() if k}
                for row in csv.DictReader(fh)
                if any((v or "").strip() for v in row.values())
            ]
    wb = load_workbook(path, read_only=True, data_only=True)
    ws = wb.worksheets[0]
    it = ws.iter_rows(values_only=True)
    header = [str(h).strip() if h is not None else "" for h in next(it, [])]
    rows: list[dict[str, str]] = []
    for values in it:
        if not values or all(v is None or str(v).strip() == "" for v in values):
            continue
        row = {}
        for h, v in zip(header, values):
            if not h:
                continue
            row[h] = _unguard("" if v is None else str(v).strip())
        rows.append(row)
    wb.close()
    return rows
