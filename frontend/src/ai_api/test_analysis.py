import unittest

from src.ai_api.analysis import build_margintrix_answer, summarize_business


class MarginTrixAnalysisTest(unittest.TestCase):
    def test_expense_question_uses_records_and_recommends_action(self):
        snapshot = summarize_business(
            {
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
                        "amount": 50000,
                        "category": "Rent",
                    },
                ],
                "inventory": [
                    {
                        "product_name": "Rice",
                        "quantity": 2,
                        "low_stock_threshold": 10,
                    }
                ],
                "profile": [{"business_name": "Test Shop"}],
                "serviceCatalog": [],
                "serviceRecords": [],
            },
            "2026-12",
        )

        answer = build_margintrix_answer(
            "What should I do about my expenses?", snapshot
        )

        self.assertIn("₦50,000.00", answer)
        self.assertIn("Rent", answer)
        self.assertIn("Stock action", answer)
        self.assertIn("Rice", answer)


if __name__ == "__main__":
    unittest.main()
