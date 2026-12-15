import unittest
from unittest.mock import patch

from src.ai_api.app import app


class MarginTrixAiApiTest(unittest.TestCase):
    def setUp(self):
        app.config["TESTING"] = True
        self.client = app.test_client()

    @patch("src.ai_api.app._fetch_table")
    @patch("src.ai_api.app._authenticate")
    def test_ai_endpoint_returns_grounded_recommendations(
        self, authenticate, fetch_table
    ):
        authenticate.return_value = (
            {"id": "test-user"},
            "test-token",
            "https://example.supabase.co",
            "test-key",
        )

        records = {
            "transactions": [
                {
                    "transaction_date": "2026-12-03",
                    "transaction_type": "income",
                    "amount": 100000,
                    "category": "Sales",
                },
                {
                    "transaction_date": "2026-12-04",
                    "transaction_type": "expense",
                    "amount": 70000,
                    "category": "Rent",
                },
            ],
            "inventory_items": [
                {
                    "product_name": "Rice",
                    "quantity": 2,
                    "low_stock_threshold": 10,
                    "selling_price": 25000,
                }
            ],
            "business_profiles": [{"business_name": "Test Shop"}],
            "service_catalog": [],
            "service_records": [],
        }
        fetch_table.side_effect = lambda auth, table, select, limit: records[table]

        response = self.client.post(
            "/api/ai",
            json={
                "prompt": "Diagnose my business and tell me what to do next.",
                "selectedMonth": "2026-12",
            },
        )

        self.assertEqual(response.status_code, 200)
        data = response.get_json()
        self.assertEqual(data["engine"], "MarginTrix Python Decision Engine")
        self.assertIn("₦100,000.00", data["answer"])
        self.assertIn("₦70,000.00", data["answer"])
        self.assertIn("Rent", data["answer"])
        self.assertIn("Rice", data["answer"])
        self.assertIn("Recommended actions", data["answer"])

    @patch("src.ai_api.app._fetch_table")
    @patch("src.ai_api.app._authenticate")
    def test_market_question_returns_market_resource_analysis(
        self, authenticate, fetch_table
    ):
        authenticate.return_value = (
            {"id": "test-user"},
            "test-token",
            "https://example.supabase.co",
            "test-key",
        )
        records = {
            "transactions": [
                {
                    "transaction_date": "2026-12-03",
                    "transaction_type": "income",
                    "amount": 100000,
                    "category": "Rice",
                }
            ],
            "inventory_items": [
                {
                    "product_name": "Rice",
                    "quantity": 2,
                    "low_stock_threshold": 10,
                    "selling_price": 25000,
                }
            ],
            "business_profiles": [{"business_name": "Test Shop"}],
            "service_catalog": [],
            "service_records": [],
        }
        fetch_table.side_effect = lambda auth, table, select, limit: records[table]

        response = self.client.post(
            "/api/ai",
            json={
                "prompt": "Analyse market demand and selling prices.",
                "selectedMonth": "2026-12",
            },
        )

        self.assertEqual(response.status_code, 200)
        data = response.get_json()
        self.assertEqual(data["analysisType"], "market")
        self.assertIn("Records-based market-resource analysis", data["answer"])
        self.assertIn("Rice", data["answer"])
        self.assertIn("₦25,000.00", data["answer"])


if __name__ == "__main__":
    unittest.main()
