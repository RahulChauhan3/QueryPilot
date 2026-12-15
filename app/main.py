from __future__ import annotations

import csv
import io
import sqlite3
import re
import time
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
DB_PATH = DATA_DIR / "sales.db"
STATIC_DIR = Path(__file__).resolve().parent / "static"

app = FastAPI(
    title="QueryPilot API",
    description="A simple SQL analytics dashboard for a sample sales database.",
    version="1.0.0",
)

# Allow the separately hosted Vercel frontend to call this API.
# The regex also permits Vercel-generated preview deployments.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "https://querypilot-static.vercel.app",
    ],
    allow_origin_regex=r"https://[a-zA-Z0-9-]+(?:-[a-zA-Z0-9-]+)*\.vercel\.app",
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type"],
)

MAX_ROWS = 500
QUERY_TIMEOUT_SECONDS = 3


def get_connection(query_only: bool = True) -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, timeout=2)
    conn.row_factory = sqlite3.Row
    if query_only:
        conn.execute("PRAGMA query_only = ON")
    return conn


def seed_database() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    cur = conn.cursor()
    cur.executescript("""
        CREATE TABLE IF NOT EXISTS customers (
            id INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            city TEXT NOT NULL,
            segment TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS products (
            id INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            category TEXT NOT NULL,
            unit_price REAL NOT NULL
        );
        CREATE TABLE IF NOT EXISTS orders (
            id INTEGER PRIMARY KEY,
            customer_id INTEGER NOT NULL,
            product_id INTEGER NOT NULL,
            order_date TEXT NOT NULL,
            quantity INTEGER NOT NULL,
            amount REAL NOT NULL,
            status TEXT NOT NULL,
            FOREIGN KEY(customer_id) REFERENCES customers(id),
            FOREIGN KEY(product_id) REFERENCES products(id)
        );
    """)
    customer_count = cur.execute("SELECT COUNT(*) FROM customers").fetchone()[0]
    if customer_count == 0:
        customers = [
            (1, "Aarav Sharma", "Chandigarh", "Consumer"),
            (2, "Diya Kapoor", "Mohali", "Corporate"),
            (3, "Arjun Mehta", "Delhi", "Consumer"),
            (4, "Ananya Singh", "Pune", "Small Business"),
            (5, "Kabir Verma", "Bengaluru", "Corporate"),
            (6, "Ishita Gupta", "Mumbai", "Consumer"),
            (7, "Reyansh Patel", "Ahmedabad", "Small Business"),
            (8, "Saanvi Rao", "Hyderabad", "Consumer"),
            (9, "Vivaan Das", "Kolkata", "Corporate"),
            (10, "Myra Jain", "Jaipur", "Small Business"),
            (11, "Advik Nair", "Chennai", "Consumer"),
            (12, "Aditi Khanna", "Lucknow", "Corporate"),
        ]
        products = [
            (1, "Wireless Mouse", "Accessories", 799.0),
            (2, "Mechanical Keyboard", "Accessories", 2499.0),
            (3, "27-inch Monitor", "Electronics", 14999.0),
            (4, "Laptop Stand", "Accessories", 1299.0),
            (5, "USB-C Hub", "Electronics", 2199.0),
            (6, "Office Chair", "Furniture", 8999.0),
            (7, "Desk Lamp", "Furniture", 1599.0),
            (8, "Webcam HD", "Electronics", 3299.0),
        ]
        cur.executemany("INSERT INTO customers VALUES (?, ?, ?, ?)", customers)
        cur.executemany("INSERT INTO products VALUES (?, ?, ?, ?)", products)
        import random
        from datetime import date, timedelta
        random.seed(17)
        statuses = ["Delivered", "Delivered", "Delivered", "Processing", "Cancelled"]
        orders = []
        today = date.today()
        for order_id in range(1, 241):
            customer_id = random.randint(1, len(customers))
            product_id = random.randint(1, len(products))
            quantity = random.randint(1, 4)
            price = products[product_id - 1][3]
            order_day = today - timedelta(days=random.randint(0, 364))
            orders.append((
                order_id, customer_id, product_id, order_day.isoformat(),
                quantity, round(price * quantity, 2), random.choice(statuses)
            ))
        cur.executemany("INSERT INTO orders VALUES (?, ?, ?, ?, ?, ?, ?)", orders)
    conn.commit()
    conn.close()


@app.on_event("startup")
def startup() -> None:
    seed_database()


class QueryRequest(BaseModel):
    sql: str = Field(min_length=1, max_length=10000)


def validate_select(sql: str) -> str:
    sql = sql.strip()
    if not sql:
        raise HTTPException(status_code=400, detail="Enter a SQL query.")
    # SQLite's execute() rejects multiple statements. Remove comments before
    # checking the first keyword; PRAGMA/ATTACH/DDL are not accepted here.
    without_comments = re.sub(r"/\\*[\\s\\S]*?\\*/|--[^\\n]*", " ", sql).strip()
    first_word = re.match(r"([A-Za-z]+)", without_comments)
    if not first_word or first_word.group(1).upper() not in {"SELECT", "WITH"}:
        raise HTTPException(status_code=403, detail="Only read-only SELECT queries are allowed.")
    if "\\x00" in sql:
        raise HTTPException(status_code=400, detail="The SQL query contains an invalid character.")
    return sql.rstrip(";").strip()


@app.get("/", response_class=HTMLResponse)
def home() -> HTMLResponse:
    return HTMLResponse((STATIC_DIR / "index.html").read_text(encoding="utf-8"))


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "QueryPilot"}


@app.get("/api/summary")
def summary() -> dict[str, Any]:
    conn = get_connection()
    try:
        row = conn.execute("""
            SELECT
                ROUND(COALESCE(SUM(CASE WHEN status != 'Cancelled' THEN amount END), 0), 2) AS revenue,
                COUNT(CASE WHEN status != 'Cancelled' THEN 1 END) AS orders,
                COUNT(DISTINCT CASE WHEN status != 'Cancelled' THEN customer_id END) AS customers,
                ROUND(AVG(CASE WHEN status != 'Cancelled' THEN amount END), 2) AS average_order
            FROM orders
        """).fetchone()
        monthly = conn.execute("""
            SELECT strftime('%Y-%m', order_date) AS month,
                   ROUND(SUM(amount), 2) AS revenue
            FROM orders
            WHERE status != 'Cancelled'
            GROUP BY month ORDER BY month
        """).fetchall()
        categories = conn.execute("""
            SELECT p.category, ROUND(SUM(o.amount), 2) AS revenue
            FROM orders o JOIN products p ON p.id = o.product_id
            WHERE o.status != 'Cancelled'
            GROUP BY p.category ORDER BY revenue DESC
        """).fetchall()
        return {
            "revenue": row["revenue"] or 0,
            "orders": row["orders"] or 0,
            "customers": row["customers"] or 0,
            "average_order": row["average_order"] or 0,
            "monthly": [dict(r) for r in monthly],
            "categories": [dict(r) for r in categories],
        }
    finally:
        conn.close()


@app.get("/api/schema")
def schema() -> dict[str, Any]:
    conn = get_connection()
    try:
        tables = conn.execute("""
            SELECT name FROM sqlite_master
            WHERE type='table' AND name NOT LIKE 'sqlite_%'
            ORDER BY name
        """).fetchall()
        result = []
        for table in tables:
            name = table["name"]
            columns = conn.execute(f'PRAGMA table_info("{name}")').fetchall()
            count = conn.execute(f'SELECT COUNT(*) FROM "{name}"').fetchone()[0]
            result.append({
                "name": name,
                "rows": count,
                "columns": [
                    {"name": c["name"], "type": c["type"], "primary_key": bool(c["pk"])}
                    for c in columns
                ]
            })
        return {"tables": result}
    finally:
        conn.close()


@app.get("/api/tables/{table_name}")
def table_preview(table_name: str) -> dict[str, Any]:
    allowed = {"customers", "products", "orders"}
    if table_name not in allowed:
        raise HTTPException(status_code=404, detail="Table not found.")
    conn = get_connection()
    try:
        rows = conn.execute(f'SELECT * FROM "{table_name}" LIMIT 20').fetchall()
        return {"columns": list(rows[0].keys()) if rows else [], "rows": [dict(r) for r in rows]}
    finally:
        conn.close()


@app.post("/api/query")
def run_query(request: QueryRequest) -> dict[str, Any]:
    sql = validate_select(request.sql)
    conn = get_connection()
    deadline = time.monotonic() + QUERY_TIMEOUT_SECONDS

    def progress() -> int:
        return 1 if time.monotonic() > deadline else 0

    conn.set_progress_handler(progress, 1000)
    try:
        cursor = conn.execute(sql)
        if cursor.description is None:
            raise HTTPException(status_code=400, detail="The query did not return a result set.")
        columns = [d[0] for d in cursor.description]
        rows = cursor.fetchmany(MAX_ROWS + 1)
        truncated = len(rows) > MAX_ROWS
        rows = rows[:MAX_ROWS]
        clean_rows = []
        for row in rows:
            clean_rows.append({
                key: (value.isoformat() if hasattr(value, "isoformat") else value)
                for key, value in dict(zip(columns, row)).items()
            })
        return {
            "columns": columns,
            "rows": clean_rows,
            "row_count": len(clean_rows),
            "truncated": truncated,
            "message": f"Showing first {MAX_ROWS} rows." if truncated else None,
        }
    except sqlite3.OperationalError as exc:
        message = str(exc).lower()
        if "interrupted" in message:
            raise HTTPException(status_code=408, detail="Query exceeded the execution time limit.")
        raise HTTPException(status_code=400, detail="SQL execution failed. Check table and column names.")
    finally:
        conn.set_progress_handler(None, 0)
        conn.close()


@app.post("/api/export")
def export_csv(request: QueryRequest) -> StreamingResponse:
    result = run_query(request)
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(result["columns"])
    for row in result["rows"]:
        safe = []
        for value in row.values():
            text = "" if value is None else str(value)
            if text.startswith(("=", "+", "-", "@", "\t", "\r")):
                text = "'" + text
            safe.append(text)
        writer.writerow(safe)
    output.seek(0)
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="querypilot-results.csv"'},
    )


app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")
