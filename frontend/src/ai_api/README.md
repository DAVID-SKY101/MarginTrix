# MarginTrix Python AI API

This service provides MarginTrix's own records-grounded decision engine. It does
not call ChatGPT, OpenAI, or another external generative AI provider.

## Run locally

```powershell
cd src\ai_api
python -m venv .venv
.\\.venv\\Scripts\\python -m pip install -r requirements.txt
.\\.venv\\Scripts\\python app.py
```

The API listens on `http://localhost:8000`. The frontend Vite server proxies
`/api/ai` to it automatically.

The service reads `SUPABASE_URL` and `SUPABASE_ANON_KEY` from its environment.
For local development it also reads the existing `frontend/.env` values.
