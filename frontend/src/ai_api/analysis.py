from datetime import datetime
from decimal import Decimal, InvalidOperation
import re


def _number(value):
    try:
        return float(Decimal(str(value or 0)))
    except (InvalidOperation, TypeError, ValueError):
        return 0.0


def _category(item):
    return str(item.get("category") or "").strip().lower()


def _sum(items):
    return sum(_number(item.get("amount")) for item in items)


def _calculate_financials(items):
    revenue = (
        _sum(
            item
            for item in items
            if item.get("transaction_type") == "income"
            and _category(item) != "cogs reversal"
        )
        - _sum(
            item
            for item in items
            if item.get("transaction_type") == "expense"
            and _category(item) == "sales reversal"
        )
    )
    cost_of_goods = (
        _sum(
            item
            for item in items
            if item.get("transaction_type") == "expense"
            and _category(item) == "cost of goods sold"
        )
        - _sum(
            item
            for item in items
            if item.get("transaction_type") == "income"
            and _category(item) == "cogs reversal"
        )
    )
    expenses = _sum(
        item
        for item in items
        if item.get("transaction_type") == "expense"
        and _category(item) not in ("cost of goods sold", "sales reversal")
    )
    profit = revenue - cost_of_goods - expenses
    return {
        "revenue": revenue,
        "costOfGoods": cost_of_goods,
        "expenses": expenses,
        "profit": profit,
        "margin": (profit / revenue) * 100 if revenue > 0 else 0,
    }


def _percent_change(current, previous):
    if previous <= 0:
        return None
    return ((current - previous) / previous) * 100


def summarize_business(records, selected_month):
    transactions = records.get("transactions") or []
    inventory = records.get("inventory") or []
    service_catalog = records.get("serviceCatalog") or []
    service_records = records.get("serviceRecords") or []
    profile = (records.get("profile") or [{}])[0]

    month_transactions = [
        item
        for item in transactions
        if str(item.get("transaction_date") or "").startswith(selected_month)
    ]
    year, month = (int(part) for part in selected_month.split("-"))
    previous_month = (
        datetime(year - 1, 12, 1)
        if month == 1
        else datetime(year, month - 1, 1)
    )
    previous_month_text = previous_month.strftime("%Y-%m")
    previous_transactions = [
        item
        for item in transactions
        if str(item.get("transaction_date") or "").startswith(previous_month_text)
    ]

    current = _calculate_financials(month_transactions)
    previous = _calculate_financials(previous_transactions)
    expense_drivers = {}
    for item in month_transactions:
        if (
            item.get("transaction_type") == "expense"
            and _category(item) not in ("cost of goods sold", "sales reversal")
        ):
            name = str(item.get("category") or "General").strip() or "General"
            expense_drivers[name] = expense_drivers.get(name, 0) + _number(
                item.get("amount")
            )

    low_stock = [
        {
            "name": item.get("product_name"),
            "quantity": _number(item.get("quantity")),
            "threshold": _number(item.get("low_stock_threshold")),
        }
        for item in inventory
        if _number(item.get("quantity"))
        <= _number(item.get("low_stock_threshold"))
    ]
    low_stock.sort(
        key=lambda item: item["quantity"] - item["threshold"]
    )

    outstanding_records = [
        {
            "service": item.get("service_name_snapshot"),
            "customer": item.get("customer_name"),
            "outstanding": max(
                0,
                _number(item.get("amount")) - _number(item.get("paid_amount")),
            ),
            "date": item.get("service_date"),
        }
        for item in service_records
        if _number(item.get("amount")) > _number(item.get("paid_amount"))
    ]
    outstanding = sum(item["outstanding"] for item in outstanding_records)
    service_revenue = sum(
        _number(item.get("amount"))
        for item in service_records
        if str(item.get("service_date") or "").startswith(selected_month)
    )
    category_demand = {}
    for item in month_transactions:
        if item.get("transaction_type") != "income":
            continue
        name = str(item.get("category") or "General").strip() or "General"
        demand = category_demand.setdefault(
            name,
            {"category": name, "records": 0, "revenue": 0.0},
        )
        demand["records"] += 1
        demand["revenue"] += _number(item.get("amount"))

    demand_categories = sorted(
        category_demand.values(),
        key=lambda item: item["revenue"],
        reverse=True,
    )
    selling_prices = [
        _number(item.get("selling_price"))
        for item in inventory
        if _number(item.get("selling_price")) > 0
    ]

    return {
        "businessName": profile.get("business_name") or "Your business",
        "businessType": profile.get("business_type") or "Not set",
        "selectedMonth": selected_month,
        "financials": {
            **current,
            "previousMonth": previous_month_text,
            "previousRevenue": previous["revenue"],
            "previousExpenses": previous["expenses"],
            "previousProfit": previous["profit"],
            "revenueChangePercent": _percent_change(
                current["revenue"], previous["revenue"]
            ),
            "expenseChangePercent": _percent_change(
                current["expenses"], previous["expenses"]
            ),
            "profitChangePercent": _percent_change(
                current["profit"], previous["profit"]
            ),
        },
        "expenseDrivers": sorted(
            (
                {"category": name, "amount": amount}
                for name, amount in expense_drivers.items()
            ),
            key=lambda item: item["amount"],
            reverse=True,
        )[:8],
        "lowStock": low_stock[:12],
        "recentTransactions": [
            {
                "date": item.get("transaction_date"),
                "type": item.get("transaction_type"),
                "description": item.get("description"),
                "category": item.get("category"),
                "amount": _number(item.get("amount")),
            }
            for item in month_transactions[:20]
        ],
        "serviceSummary": {
            "catalogueSize": len(service_catalog),
            "serviceRevenue": service_revenue,
            "outstanding": outstanding,
            "records": len(service_records),
            "overdueOrOutstandingRecords": outstanding_records[:10],
        },
        "marketSummary": {
            "demandCategories": demand_categories[:8],
            "topDemandCategory": demand_categories[0] if demand_categories else None,
            "averageListedSellingPrice": (
                sum(selling_prices) / len(selling_prices)
                if selling_prices
                else None
            ),
            "inventoryItems": len(inventory),
            "lowStockItems": len(low_stock),
        },
    }


def _money(value):
    return f"₦{_number(value):,.2f}"


def _percent(value):
    if value is None:
        return "not available"
    return f"{value:.1f}%"


def _change(value):
    if value is None:
        return "no prior-month comparison"
    direction = "up" if value > 0 else "down" if value < 0 else "unchanged"
    return f"{direction} {abs(value):.1f}%"


def _has_question(prompt, patterns):
    return any(re.search(pattern, prompt, re.IGNORECASE) for pattern in patterns)


def build_margintrix_answer(prompt, snapshot):
    question = str(prompt or "")
    financials = snapshot.get("financials") or {}
    expense_drivers = snapshot.get("expenseDrivers") or []
    low_stock = snapshot.get("lowStock") or []
    service_summary = snapshot.get("serviceSummary") or {}
    outstanding_records = (
        service_summary.get("overdueOrOutstandingRecords") or []
    )
    market_summary = snapshot.get("marketSummary") or {}
    demand_categories = market_summary.get("demandCategories") or []
    top_demand = market_summary.get("topDemandCategory")
    has_current_records = (
        _number(financials.get("revenue")) > 0
        or _number(financials.get("expenses")) > 0
        or _number(financials.get("costOfGoods")) > 0
        or bool(low_stock)
        or _number(service_summary.get("records")) > 0
    )

    facts = [
        (
            f"For {snapshot.get('selectedMonth') or 'the selected month'}, "
            f"revenue is {_money(financials.get('revenue'))}, "
            f"operating expenses are {_money(financials.get('expenses'))}, "
            f"cost of goods is {_money(financials.get('costOfGoods'))}, "
            f"and net profit/loss is {_money(financials.get('profit'))}."
        ),
        (
            f"The profit margin is {_percent(financials.get('margin'))}, "
            f"with revenue {_change(financials.get('revenueChangePercent'))} "
            "versus the prior month."
        ),
    ]

    actions = []
    profit = _number(financials.get("profit"))
    margin = _number(financials.get("margin"))
    revenue = _number(financials.get("revenue"))
    if profit < 0:
        actions.append(
            "Cash protection: stop discretionary spending this week and review "
            "the highest expense driver. The business currently loses "
            f"{_money(abs(profit))} for the selected month."
        )
    elif margin < 20:
        actions.append(
            "Margin improvement: review pricing, discounts and delivery costs. "
            f"The current margin is {_percent(margin)}, so a 5 percentage-point "
            f"improvement would add about {_money(revenue * 0.05)} to profit."
        )

    if expense_drivers:
        top_expense = expense_drivers[0]
        actions.append(
            f"Expense control: {top_expense['category']} is the largest "
            f"operating expense at {_money(top_expense['amount'])}. Confirm it "
            "was necessary, negotiate it, or replace it before adding other costs."
        )

    if low_stock:
        top_stock = min(
            low_stock,
            key=lambda item: item["quantity"] - item["threshold"],
        )
        actions.append(
            f"Stock action: {top_stock['name']} has {top_stock['quantity']:g} "
            f"units left against a threshold of {top_stock['threshold']:g}. "
            "Reorder it before the next sales cycle and verify the supplier lead time."
        )

    outstanding = _number(service_summary.get("outstanding"))
    if outstanding > 0:
        customer = outstanding_records[0].get("customer") if outstanding_records else None
        customer_text = f" Start with {customer}" if customer else ""
        actions.append(
            f"Collections: {_money(outstanding)} is outstanding across service "
            f"records.{customer_text} and set a clear payment deadline."
        )

    if not actions:
        actions.append(
            "Record all sales, expenses and stock changes consistently. The "
            "current records are too limited for a reliable decision."
        )

    if _has_question(question, [r"stock", r"inventory", r"reorder", r"low stock", r"product"]):
        analysis = (
            f"Stock attention is needed for {len(low_stock)} item(s). "
            f"The most urgent item is {low_stock[0]['name']} at "
            f"{low_stock[0]['quantity']:g} units, with a threshold of "
            f"{low_stock[0]['threshold']:g}."
        ) if low_stock else "No inventory item is currently below its recorded low-stock threshold."
    elif _has_question(question, [r"outstanding", r"receivable", r"customer", r"unpaid", r"collection", r"debt"]):
        analysis = (
            f"Recorded service receivables are {_money(outstanding)} across "
            f"{len(outstanding_records)} visible outstanding record(s)."
        ) if outstanding > 0 else "No outstanding service balance appears in the loaded records."
    elif _has_question(question, [r"expense", r"cost", r"spend", r"saving"]):
        analysis = (
            f"The largest expense driver is {expense_drivers[0]['category']} "
            f"at {_money(expense_drivers[0]['amount'])}."
        ) if expense_drivers else "No operating expense driver is available for the selected month."
    elif _has_question(question, [r"profit", r"margin", r"loss", r"profitable"]):
        analysis = (
            f"Net profit/loss is {_money(profit)} and the margin is "
            f"{_percent(margin)}."
        )
    elif _has_question(question, [r"revenue", r"sales", r"income"]):
        analysis = (
            f"Revenue is {_money(revenue)}, "
            f"{_change(financials.get('revenueChangePercent'))} versus the prior month."
        )
    elif _has_question(question, [r"predict", r"forecast", r"next 30", r"future", r"scenario"]):
        analysis = (
            "A simple records-based 30-day scenario is: "
            f"best {_money(profit * 1.2)}, base {_money(profit)}, and "
            f"worst {_money(profit * 0.7)}. These are assumptions, not "
            "guarantees, and they assume the selected month's activity repeats."
        )
    elif _has_question(question, [r"market", r"competitor", r"demand", r"price", r"research", r"trend"]):
        if top_demand:
            average_price = market_summary.get("averageListedSellingPrice")
            price_text = (
                f" The average listed selling price is {_money(average_price)}."
                if average_price is not None
                else ""
            )
            analysis = (
                "Records-based market-resource analysis: "
                f"{top_demand['category']} is the strongest recorded demand "
                f"category with {_money(top_demand['revenue'])} across "
                f"{top_demand['records']} income record(s)."
                f"{price_text} There are "
                f"{market_summary.get('lowStockItems', 0)} low-stock item(s). "
                "External competitor and live market prices are not available, "
                "so validate any market-price change with suppliers and customers."
            )
        else:
            analysis = (
                "No category demand can be calculated from the selected month. "
                "Record sales with clear categories and inventory selling prices "
                "to enable market-resource analysis."
            )
    else:
        analysis = (
            f"The selected month is currently profitable at {_money(profit)}."
            if profit >= 0
            else f"The selected month currently has a loss of {_money(abs(profit))}."
        )

    data_note = (
        "Decision confidence is based only on the records loaded for this account."
        if has_current_records
        else "No financial or stock activity was found for this month. Add records before relying on a forecast."
    )

    lines = [
        "MarginTrix Python AI analysis",
        "",
        f"Question: {prompt}",
        "",
        "Records facts",
        *facts,
        "",
        "Direct answer",
        analysis,
        "",
        "Recommended actions",
        *[
            f"{index}. {action}"
            for index, action in enumerate(actions[:4], start=1)
        ],
        "",
        "Check",
        data_note,
    ]
    return "\n".join(lines)
