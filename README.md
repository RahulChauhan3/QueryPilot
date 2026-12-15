# QueryPilot — SQL Analytics Dashboard

A beginner-friendly full-stack SQL analytics application built with Python, FastAPI, SQLite, HTML, CSS and JavaScript.

## Features

- Sales analytics dashboard with revenue, orders, customers and average order value.
- Sample sales database created automatically on first startup.
- SQL editor with sample questions.
- Read-only SQL execution with a query timeout and maximum result-row limit.
- Results table and CSV export.
- Query history stored in the browser.
- Schema explorer and table previews.
- FastAPI interactive API documentation at `/docs`.
- One-service deployment configuration for Render.

## Requirements

- Python 3.10 or newer
- Internet connection for installing Python packages

No Docker, PostgreSQL server, API key, or Node.js installation is required.

## Run locally on Windows

Open PowerShell in the project folder.

### 1. Create a virtual environment

```powershell
py -m venv .venv
.venv\Scripts\Activate.ps1
```

If PowerShell blocks activation, run:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.venv\Scripts\Activate.ps1
```

### 2. Install dependencies

```powershell
pip install -r requirements.txt
```

### 3. Start the application

```powershell
uvicorn app.main:app --reload
```

### 4. Open it

Visit:

- App: http://127.0.0.1:8000
- API documentation: http://127.0.0.1:8000/docs
- Health check: http://127.0.0.1:8000/api/health

The sample database is generated automatically in `data/sales.db`.

## Try these questions

The application includes ready-to-use SQL examples:

- Show the 10 highest-value orders.
- Show revenue by month.
- Find the top 5 customers by spending.
- Show sales by product category.
- Find orders placed in the last 30 days.

These are example prompts that insert editable SQL into the editor. They do not call an AI model.

## Deployment

The repository includes `render.yaml` for a straightforward Render web-service deployment.

1. Create a GitHub repository and upload the contents of this folder.
2. Sign in to Render and choose **New → Blueprint**.
3. Connect the GitHub repository.
4. Render detects `render.yaml`; review and create the service.
5. When deployment finishes, open the Render URL.

The demo database is recreated from seed data when the service starts. Query history is kept in the browser's local storage. This keeps the demo simple and avoids relying on persistent server storage.

For a production application with user-created data, add persistent database storage and authentication before using it with real business data.

## Project structure

```text
QueryPilot_Simple/
├── app/
│   ├── __init__.py
│   ├── main.py
│   └── static/
│       ├── index.html
│       ├── styles.css
│       └── app.js
├── data/
├── requirements.txt
├── render.yaml
└── README.md
```

## Important security note

This is an educational portfolio demo. SQL execution is restricted to read-only SELECT/WITH queries, runs against a query-only SQLite connection, has a progress-handler timeout, and caps returned rows. Do not expose it as a general-purpose SQL execution service for untrusted users or connect it to production databases.
