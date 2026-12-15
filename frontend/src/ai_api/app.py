import os
from pathlib import Path
import re

from dotenv import load_dotenv
from flask import Flask, jsonify, request
import requests

try:
    from .analysis import build_margintrix_answer, summarize_business
except ImportError:
    from analysis import build_margintrix_answer, summarize_business


ROOT = Path(__file__).resolve().parents[2]
load_dotenv(Path(__file__).resolve().parent / ".env")
load_dotenv(ROOT / ".env")

app = Flask(__name__)


class ApiError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.message = message
        self.status = status


def _supabase_config():
    url = (
        os.getenv("SUPABASE_URL")
        or os.getenv("VITE_SUPABASE_URL")
        or ""
    ).rstrip("/")
    key = (
        os.getenv("SUPABASE_ANON_KEY")
        or os.getenv("SUPABASE_PUBLISHABLE_KEY")
        or os.getenv("VITE_SUPABASE_PUBLISHABLE_KEY")
        or ""
    )
    return url, key


def _authenticate():
    authorization = request.headers.get("Authorization", "")
    token = authorization[7:].strip() if authorization.startswith("Bearer ") else ""
    url, key = _supabase_config()
    if not token or not url or not key:
        raise ApiError("Authentication is unavailable.", 401)

    response = requests.get(
        f"{url}/auth/v1/user",
        headers={"apikey": key, "Authorization": f"Bearer {token}"},
        timeout=10,
    )
    if response.status_code == 401:
        raise ApiError("Your session has expired. Please sign in again.", 401)
    if not response.ok:
        raise ApiError("The authentication service could not verify your session.", 502)

    user = response.json()
    if not user.get("id"):
        raise ApiError("Your session is invalid. Please sign in again.", 401)
    return user, token, url, key


def _fetch_table(auth, table, select, limit=100):
    user, token, url, key = auth
    response = requests.get(
        f"{url}/rest/v1/{table}",
        params={
            "select": select,
            "user_id": f"eq.{user['id']}",
            "limit": str(limit),
        },
        headers={"apikey": key, "Authorization": f"Bearer {token}"},
        timeout=15,
    )
    if not response.ok:
        raise ApiError(
            f"Your {table.replace('_', ' ')} records could not be loaded.",
            502,
        )
    data = response.json()
    if not isinstance(data, list):
        raise ApiError(f"Your {table.replace('_', ' ')} records are invalid.", 502)
    return data


@app.after_request
def add_cors_headers(response):
    response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Access-Control-Allow-Headers"] = "Authorization, Content-Type"
    response.headers["Access-Control-Allow-Methods"] = "POST, OPTIONS"
    response.headers["Cache-Control"] = "no-store"
    return response


@app.route("/api/health", methods=["GET"])
def health():
    return jsonify(
        {
            "success": True,
            "message": "MarginTrix Python AI API is working",
            "engine": "MarginTrix Decision Engine",
        }
    )


@app.route("/api/ai", methods=["POST", "OPTIONS"])
def ai():
    if request.method == "OPTIONS":
        return "", 204

    try:
        body = request.get_json(silent=True) or {}
        prompt = str(body.get("prompt") or "").strip()
        selected_month = str(body.get("selectedMonth") or "")
        if not prompt or len(prompt) > 1500:
            raise ApiError("Enter a question between 1 and 1500 characters.")
        if not re.fullmatch(r"\d{4}-\d{2}", selected_month):
            raise ApiError("A valid review month is required.")

        auth = _authenticate()
        records = {
            "transactions": _fetch_table(
                auth,
                "transactions",
                "transaction_date,transaction_type,description,amount,category",
                180,
            ),
            "inventory": _fetch_table(
                auth,
                "inventory_items",
                "product_name,quantity,selling_price,cost_price,"
                "low_stock_threshold,updated_at",
                120,
            ),
            "profile": _fetch_table(
                auth,
                "business_profiles",
                "business_name,business_type",
                1,
            ),
            "serviceCatalog": _fetch_table(
                auth,
                "service_catalog",
                "name,standard_price,estimated_cost,active",
                100,
            ),
            "serviceRecords": _fetch_table(
                auth,
                "service_records",
                "service_name_snapshot,customer_name,amount,paid_amount,"
                "service_date",
                120,
            ),
        }
        snapshot = summarize_business(records, selected_month)
        answer = build_margintrix_answer(prompt, snapshot)
        market_question = bool(
            re.search(
                r"\b(market|competitor|demand|price|research|trend)\b",
                prompt,
                re.IGNORECASE,
            )
        )
        return jsonify(
            {
                "answer": answer,
                "snapshot": snapshot,
                "sources": [],
                "researched": False,
                "analysisType": "market" if market_question else "records",
                "engine": "MarginTrix Python Decision Engine",
            }
        )
    except ApiError as error:
        return jsonify({"error": error.message}), error.status
    except requests.RequestException:
        app.logger.exception("The Python AI API could not reach Supabase.")
        return jsonify({"error": "The records service could not be reached."}), 502
    except Exception:
        app.logger.exception("The Python AI API request failed.")
        return jsonify({"error": "The AI request could not be completed."}), 500


if __name__ == "__main__":
    app.run(
        host="0.0.0.0",
        port=int(os.getenv("AI_API_PORT", "8000")),
        debug=os.getenv("AI_API_DEBUG", "false").lower() == "true",
    )
