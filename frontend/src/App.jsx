
import { useCallback, useEffect, useMemo, useState } from "react";
import "./App.css";
import Signup from "./Signup";
import Login from "./Login";
import lightLogo from "./margintrix-logo-light.png";
import darkLogo from "./margintrix-logo-dark.png";
import { supabase } from "./supabase";

const today = () => new Date().toLocaleDateString("en-CA");
const currentMonth = () => today().slice(0, 7);
const currentYear = () => today().slice(0, 4);

const BUSINESS_TYPES = [
  { value: "Product-Based", title: "Product-Based", description: "For shops, retailers, wholesalers and businesses that sell physical products.", features: ["Inventory and stock control", "Sales and itemized receipts", "Low-stock alerts and product profitability"], image: "/images/business-products.webp", imageAlt: "Fresh produce displayed at a grocery market" },
  { value: "Service-Based", title: "Service-Based", description: "For consultants, repairers, salons, freelancers and other service providers.", features: ["Service catalogue and job records", "Customer payments and outstanding balances", "Service receipts and profitability"], image: "/images/business-services.webp", imageAlt: "A service professional consulting with a client" },
  { value: "Organisation", title: "Organisation", description: "For companies and organisations that sell products and provide services.", features: ["All product-based features", "All service-based features", "Combined business reporting"], image: "/images/business-organisation.webp", imageAlt: "Colleagues working together around a meeting table" },
];

function normalizeBusinessType(value) {
  const type = String(value || "").trim().toLowerCase();
  if (type.includes("organisation") || type.includes("organization") || type.includes("corporation") || type.includes("company") || type.includes("cooperative")) return "Organisation";
  if (type.includes("service") || type.includes("professional services")) return "Service-Based";
  return "Product-Based";
}

const money = (value) =>
  new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);

const dateLabel = (value) =>
  value
    ? new Date(`${value}T12:00:00`).toLocaleDateString("en-NG", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "—";

const dateTimeLabel = (value) => {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return dateLabel(String(value).slice(0, 10));
  return `${parsed.toLocaleDateString("en-NG", { month: "short", day: "numeric", year: "numeric" })} · ${parsed.toLocaleTimeString("en-NG", { hour: "2-digit", minute: "2-digit", hour12: true })}`;
};

const formatBusinessName = (value) =>
  String(value || "Your business").trim().toLowerCase().replace(/\b[a-z]/g, (letter) => letter.toUpperCase());

const formatProductLabel = (value) =>
  String(value || "Unnamed product").replace(/\s*\[([^\]]+)\]/g, " ($1)");

const serviceCategory = (service) => {
  const text = `${service.name || ""} ${service.description || ""}`.toLowerCase();
  if (/consult|advis|coach|account|bookkeep|design/.test(text)) return "consulting";
  if (/repair|mainten|fix|service/.test(text)) return "repairs";
  if (/install|setup|fitting/.test(text)) return "installation";
  return "other";
};

const getPreviousMonth = (month) => {
  const [year, monthNumber] = month.split("-").map(Number);
  const date = new Date(year, monthNumber - 2, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
};

const comparisonLabel = (current, previous) => {
  if (previous === 0) return current > 0 ? "New vs last month" : "No change vs last month";
  const change = ((current - previous) / Math.abs(previous)) * 100;
  return `${change > 0 ? "+" : ""}${change.toFixed(1)}% vs last month`;
};

const marginComparisonLabel = (current, previous) => {
  const change = current - previous;
  return `${change > 0 ? "+" : ""}${change.toFixed(1)} pts vs last month`;
};

function getUserDetails(user) {
  if (!user) return null;

  return {
    id: user.id,
    fullName:
      user.user_metadata?.full_name ||
      user.email?.split("@")[0] ||
      "User",
    email: user.email,
    emailVerified: Boolean(user.email_confirmed_at || user.confirmed_at),
  };
}

function getMonthRange(month) {
  const [year, number] = month.split("-").map(Number);
  const lastDay = new Date(year, number, 0).getDate();

  return {
    start: `${month}-01`,
    end: `${month}-${String(lastDay).padStart(2, "0")}`,
    days: lastDay,
  };
}

function getFinancials(items) {
  const cat = (item) => String(item.category || "").trim().toLowerCase();
  const sum = (list) => list.reduce((total, item) => total + Number(item.amount || 0), 0);

  // A voided sale adds two reversal rows: "Sales reversal" (cancels revenue) and
  // "COGS reversal" (cancels cost of goods sold). They must not be counted as
  // normal income or normal expenses.
  const revenue =
    sum(items.filter((item) => item.transaction_type === "income" && cat(item) !== "cogs reversal")) -
    sum(items.filter((item) => item.transaction_type === "expense" && cat(item) === "sales reversal"));

  const costOfGoodsSold =
    sum(items.filter((item) => item.transaction_type === "expense" && cat(item) === "cost of goods sold")) -
    sum(items.filter((item) => item.transaction_type === "income" && cat(item) === "cogs reversal"));

  const expenses = sum(
    items.filter(
      (item) =>
        item.transaction_type === "expense" &&
        cat(item) !== "cost of goods sold" &&
        cat(item) !== "sales reversal"
    )
  );

  const grossProfit = revenue - costOfGoodsSold;
  const profit = grossProfit - expenses;

  return {
    revenue,
    costOfGoodsSold,
    grossProfit,
    expenses,
    profit,
    margin: revenue > 0 ? (profit / revenue) * 100 : 0,
  };
}

function LineChart({ transactions, month, range = "1M", onRangeChange }) {
  const [hoveredPoint, setHoveredPoint] = useState(null);
  const [year, monthNumber] = month.split("-").map(Number);
  const monthEnd = new Date(year, monthNumber, 0);
  const todayDate = new Date(`${today()}T12:00:00`);
  const selectedEnd = month === currentMonth()
    ? (todayDate < monthEnd ? todayDate : monthEnd)
    : monthEnd;
  const endKey = selectedEnd.toLocaleDateString("en-CA");
  const monthDays = monthEnd.getDate();

  const validIncome = transactions.filter((item) =>
    item.transaction_type === "income" &&
    String(item.category || "").trim().toLowerCase() !== "cogs reversal"
  );

  let labels = [];
  let values = [];

  if (range === "1D") {
    const amount = validIncome
      .filter((item) => item.transaction_date === endKey)
      .reduce((sum, item) => sum + Number(item.amount || 0), 0);
    labels = [month === currentMonth() ? "Today" : selectedEnd.toLocaleDateString("en-NG", { day: "numeric", month: "short" })];
    values = [amount];
  } else if (range === "1W") {
    const dates = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(selectedEnd);
      date.setDate(selectedEnd.getDate() - 6 + index);
      return date;
    });
    labels = dates.map((date) => date.toLocaleDateString("en-NG", { weekday: "short" }));
    values = dates.map((date) => {
      const key = date.toLocaleDateString("en-CA");
      return validIncome
        .filter((item) => item.transaction_date === key)
        .reduce((sum, item) => sum + Number(item.amount || 0), 0);
    });
  } else if (range === "3M") {
    const months = Array.from({ length: 3 }, (_, index) => {
      const date = new Date(year, monthNumber - 3 + index, 1);
      return {
        key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`,
        label: date.toLocaleDateString("en-NG", { month: "short" }),
      };
    });
    labels = months.map((item) => item.label);
    values = months.map((item) =>
      validIncome
        .filter((transaction) => String(transaction.transaction_date || "").startsWith(item.key))
        .reduce((sum, transaction) => sum + Number(transaction.amount || 0), 0)
    );
  } else if (range === "1Y") {
    const months = Array.from({ length: 12 }, (_, index) => {
      const date = new Date(year, monthNumber - 12 + index, 1);
      return {
        key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`,
        label: date.toLocaleDateString("en-NG", { month: "short" }),
      };
    });
    labels = months.map((item) => item.label);
    values = months.map((item) =>
      validIncome
        .filter((transaction) => String(transaction.transaction_date || "").startsWith(item.key))
        .reduce((sum, transaction) => sum + Number(transaction.amount || 0), 0)
    );
  } else {
    const plottedDays = month === currentMonth() ? selectedEnd.getDate() : monthDays;
    labels = Array.from({ length: plottedDays }, (_, index) => String(index + 1));
    values = labels.map((day) => {
      const date = `${month}-${String(Number(day)).padStart(2, "0")}`;
      return validIncome
        .filter((item) => item.transaction_date === date)
        .reduce((sum, item) => sum + Number(item.amount || 0), 0);
    });
  }

  const width = 760;
  const height = 270;
  const left = 58;
  const right = 20;
  const top = 20;
  const bottom = 38;
  const chartWidth = width - left - right;
  const chartHeight = height - top - bottom;
  const maximum = Math.max(...values, 1);
  const getTooltipLabel = (label, index) => {
    if (range === "1M") {
      return new Date(`${month}-${String(Number(label)).padStart(2, "0")}T12:00:00`).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" });
    }
    if (range === "1W") {
      const date = new Date(selectedEnd);
      date.setDate(selectedEnd.getDate() - 6 + index);
      return date.toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
    }
    if (range === "1D") {
      return selectedEnd.toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" });
    }
    if (range === "3M" || range === "1Y") {
      const offset = range === "3M" ? 3 : 12;
      const date = new Date(year, monthNumber - offset + index, 1);
      return date.toLocaleDateString("en-NG", { month: "short", year: "numeric" });
    }
    return label;
  };
  const points = values.map((value, index) => ({
    x: left + (values.length <= 1 ? chartWidth / 2 : (index / (values.length - 1)) * chartWidth),
    y: top + chartHeight - (value / maximum) * chartHeight,
    value,
    label: labels[index],
    tooltipLabel: getTooltipLabel(labels[index], index),
  }));

  const line = points.length > 1
    ? points.reduce((path, point, index) => {
        if (index === 0) return `M ${point.x} ${point.y}`;
        const previous = points[index - 1];
        const midX = (previous.x + point.x) / 2;
        return `${path} C ${midX} ${previous.y}, ${midX} ${point.y}, ${point.x} ${point.y}`;
      }, "")
    : points.length === 1
      ? `M ${points[0].x - 1} ${points[0].y} L ${points[0].x + 1} ${points[0].y}`
      : "";

  const baseline = top + chartHeight;
  const area = points.length
    ? `${line} L ${points[points.length - 1].x} ${baseline} L ${points[0].x} ${baseline} Z`
    : "";

  const tickIndexes = [...new Set(
    values.length <= 5
      ? values.map((_, index) => index)
      : [0, Math.round((values.length - 1) * 0.25), Math.round((values.length - 1) * 0.5), Math.round((values.length - 1) * 0.75), values.length - 1]
  )];

  const compactMoney = (value) => {
    if (value >= 1000000) return `₦${(value / 1000000).toFixed(1)}m`;
    if (value >= 1000) return `₦${Math.round(value / 1000)}k`;
    return `₦${Math.round(value)}`;
  };

  const updateHoveredPoint = (clientX, svgElement) => {
    const bounds = svgElement.getBoundingClientRect();
    const chartX = ((clientX - bounds.left) / bounds.width) * width;
    const index = points.reduce((nearest, point, pointIndex) =>
      Math.abs(point.x - chartX) < Math.abs(points[nearest].x - chartX) ? pointIndex : nearest, 0);
    setHoveredPoint({ ...points[index], index });
  };

  return (
    <div className="chart-wrap">
      <svg
        className="revenue-chart"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Business revenue performance chart for ${range}`}
        onMouseMove={(event) => updateHoveredPoint(event.clientX, event.currentTarget)}
        onTouchStart={(event) => updateHoveredPoint(event.touches[0].clientX, event.currentTarget)}
        onTouchMove={(event) => updateHoveredPoint(event.touches[0].clientX, event.currentTarget)}
        onMouseLeave={() => setHoveredPoint(null)}
      >
        <defs>
          <linearGradient id="revenueGradient" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#C8102E" stopOpacity=".28" />
            <stop offset="100%" stopColor="#C8102E" stopOpacity=".015" />
          </linearGradient>
        </defs>

        {[0, 0.25, 0.5, 0.75, 1].map((fraction) => {
          const y = top + chartHeight * fraction;
          const value = maximum * (1 - fraction);
          return (
            <g key={fraction}>
              <line x1={left} y1={y} x2={width - right} y2={y} className="chart-grid" />
              <text x={left - 10} y={y + 4} textAnchor="end" className="chart-label">
                {compactMoney(value)}
              </text>
            </g>
          );
        })}

        {area && <path d={area} className="chart-area" />}
        {line && <path d={line} className="chart-line" />}

        {hoveredPoint && <line x1={hoveredPoint.x} y1={top} x2={hoveredPoint.x} y2={baseline} className="chart-crosshair" />}

        {points.map((point, index) => (
          <circle
            key={`${point.label}-${index}`}
            cx={point.x}
            cy={point.y}
            r={range === "1D" ? "5" : "3.5"}
            className="chart-point"
            tabIndex="0"
            onMouseEnter={() => setHoveredPoint({ ...point, index })}
            onFocus={() => setHoveredPoint({ ...point, index })}
            onBlur={() => setHoveredPoint(null)}
            onClick={() => setHoveredPoint({ ...point, index })}
          >
            <title>{`${point.label}: ${money(point.value)}`}</title>
          </circle>
        ))}

        {tickIndexes.map((index) => (
          <text
            key={`${labels[index]}-${index}`}
            x={points[index].x}
            y={height - 10}
            textAnchor="middle"
            className="chart-label"
          >
            {labels[index]}
          </text>
        ))}
      </svg>

      {hoveredPoint && <div className="chart-hover-tooltip" style={{ left: `${(hoveredPoint.x / width) * 100}%`, top: `${(hoveredPoint.y / height) * 100}%` }} role="status"><strong>{money(hoveredPoint.value)}</strong><span>{hoveredPoint.tooltipLabel}</span></div>}

      {onRangeChange && (
        <div className="chart-range-switch" role="group" aria-label="Chart date range">
          {["1D", "1W", "1M", "3M", "1Y"].map((item) => (
            <button
              type="button"
              key={item}
              className={range === item ? "selected" : ""}
              aria-pressed={range === item}
              onClick={() => onRangeChange(item)}
            >
              {item}
            </button>
          ))}
        </div>
      )}

      {values.every((value) => value === 0) && (
        <p className="empty-chart">
          No income transactions recorded for this period yet. Your chart will update as business records are added.
        </p>
      )}
    </div>
  );
}

function NavIcon({ name }) {
  const icons = {
    dashboard: (
      <>
        <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
        <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
        <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
        <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
      </>
    ),
    sales: (
      <>
        <path d="M5 8h14l1 12H4L5 8Z" />
        <path d="M9 8a3 3 0 0 1 6 0" />
        <path d="M8 12h.01M16 12h.01" />
      </>
    ),
    inventory: (
      <>
        <path d="m12 3 8.5 4.5v9L12 21l-8.5-4.5v-9L12 3Z" />
        <path d="m3.8 7.7 8.2 4.5 8.2-4.5M12 12.2V21" />
      </>
    ),
    services: (
      <>
        <rect x="3.5" y="7" width="17" height="13" rx="2" />
        <path d="M8.5 7V5.5A1.5 1.5 0 0 1 10 4h4a1.5 1.5 0 0 1 1.5 1.5V7M3.5 12h17M10 12v2h4v-2" />
      </>
    ),
    "service-records": (
      <>
        <path d="M8 4h8l3 3v13H5V4h3Z" />
        <path d="M9 4v4h6V4m-6 10 2 2 4-4" />
      </>
    ),
    transactions: (
      <path d="M7 7h13m0 0-3-3m3 3-3 3M17 17H4m0 0 3-3m-3 3 3 3" />
    ),
    reports: (
      <>
        <path d="M4 20V4m0 16h16" />
        <path d="M8 16v-5m5 5V7m5 9v-8" />
      </>
    ),
    insights: (
      <>
        <path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z" />
        <path d="m19 15 .9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z" />
      </>
    ),
    profile: (
      <>
        <circle cx="12" cy="8" r="3.5" />
        <path d="M5 20a7 7 0 0 1 14 0" />
      </>
    ),
    settings: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="m19.4 15 .1.1a1.7 1.7 0 0 1-2.4 2.4l-.1-.1a1.7 1.7 0 0 0-2.9 1.2v.2a1.7 1.7 0 0 1-3.4 0v-.2a1.7 1.7 0 0 0-2.9-1.2l-.1.1a1.7 1.7 0 1 1-2.4-2.4l.1-.1a1.7 1.7 0 0 0-1.2-2.9H4a1.7 1.7 0 0 1 0-3.4h.2a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a1.7 1.7 0 1 1 2.4-2.4l.1.1a1.7 1.7 0 0 0 2.9-1.2V2a1.7 1.7 0 0 1 3.4 0v.2a1.7 1.7 0 0 0 2.9 1.2l.1-.1a1.7 1.7 0 1 1 2.4 2.4l-.1.1a1.7 1.7 0 0 0 1.2 2.9h.2a1.7 1.7 0 0 1 0 3.4h-.2a1.7 1.7 0 0 0-1.2 2.9Z" />
      </>
    ),
    more: (
      <>
        <circle cx="5" cy="12" r="1.2" />
        <circle cx="12" cy="12" r="1.2" />
        <circle cx="19" cy="12" r="1.2" />
      </>
    ),
  };

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {icons[name]}
    </svg>
  );
}

function ProductPlaceholderIcon() {
  return (
    <span className="market-product-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <path d="m12 3 8 4.2v9.6L12 21l-8-4.2V7.2L12 3Z" />
        <path d="m4.3 7.4 7.7 4.1 7.7-4.1M12 11.5V21" />
      </svg>
    </span>
  );
}

function MetricIcon({ type }) {
  const paths = {
    revenue: <><path d="M4 19V11h4v8H4Zm6 0V6h4v13h-4Zm6 0V3h4v16h-4Z" fill="currentColor" stroke="none" /></>,
    profit: <><path d="m4 16 5-5 3 3 7-8" /><path d="M14 6h5v5" /></>,
    expenses: <><rect x="3" y="6" width="18" height="13" rx="2" /><path d="M3 10h18m-5 5h2" /><path d="M7 6V4h10v2" /></>,
    margin: <><path d="M7 17 17 7" /><circle cx="7" cy="7" r="2.2" /><circle cx="17" cy="17" r="2.2" /></>,
  };
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[type]}</svg>;
}

function QuickActionIcon({ type }) {
  const paths = {
    sale: <><path d="M3 4h2l2.1 10.2a2 2 0 0 0 2 1.6h8.5a2 2 0 0 0 1.9-1.4L21 8H6" /><circle cx="10" cy="20" r="1.2" /><circle cx="18" cy="20" r="1.2" /></>,
    product: <><path d="m12 3 8 4.3v9.4L12 21l-8-4.3V7.3L12 3Z" /><path d="m4.3 7.5 7.7 4.2 7.7-4.2M12 11.7V21" /></>,
    expense: <><rect x="3" y="6" width="18" height="13" rx="2" /><path d="M3 10h18m-5 5h2M7 6V4h10v2" /></>,
    insights: <><path d="M4 20V11h4v9H4Zm6 0V5h4v15h-4Zm6 0V2h4v18h-4Z" fill="currentColor" stroke="none" /></>,
  };
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[type]}</svg>;
}

function ActivityIcon({ type, title = "" }) {
  const normalizedTitle = String(title).toLowerCase();
  const isPayment = normalizedTitle.includes("payment") || normalizedTitle.includes("received");
  const isIncome = type === "income" || type === "sale";
  const className = isPayment ? "is-payment" : isIncome ? "is-income" : "is-expense";
  return (
    <span className={`activity-icon ${className}`} aria-hidden="true">
      {isPayment ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 10h18m-14 5h4" /></svg>
      ) : (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={isIncome ? "M12 19V5m-6 6 6-6 6 6" : "M12 5v14m-6-6 6 6 6-6"} /></svg>
      )}
    </span>
  );
}

function App() {
  // Keep the theme state local to this workspace so the sidebar toggle cannot
  // throw during render and blank the entire React application.
  const [theme, setTheme] = useState(() => {
    try { return window.localStorage.getItem("margintrix_theme") || "light"; }
    catch { return "light"; }
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [selectedExtraNav, setSelectedExtraNav] = useState(null);
  const [dashboardSearch, setDashboardSearch] = useState("");
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiHistory, setAiHistory] = useState([]);
  const [aiLoading, setAiLoading] = useState(false);
  const [auth, setAuth] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [page, setPage] = useState(() => {
    if (window.location.pathname === "/login") return "login";
    if (window.location.pathname === "/signup") return "signup";
    if (window.location.pathname === "/dashboard") return "dashboard";
    return "landing";
  });

  const [transactions, setTransactions] = useState([]);
  const [inventory, setInventory] = useState([]);
  const [restockTarget, setRestockTarget] = useState(null);
  const [restockQuantity, setRestockQuantity] = useState("");
  const [restockUnitCost, setRestockUnitCost] = useState(""); 
  const [removeTarget, setRemoveTarget] = useState(null);
  const [salesHistory, setSalesHistory] = useState([]);
  const [serviceCatalog, setServiceCatalog] = useState([]);
  const [serviceRecords, setServiceRecords] = useState([]);
  const [servicePaymentAmounts, setServicePaymentAmounts] = useState({});
  const [serviceSearch, setServiceSearch] = useState("");
  const [serviceFilter, setServiceFilter] = useState("all");
  const [recordSearch, setRecordSearch] = useState("");
  const [recordFilter, setRecordFilter] = useState("all");
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [readNotificationIds, setReadNotificationIds] = useState([]);
  const [serviceForm, setServiceForm] = useState({ name: "", description: "", price: "", cost: "" });
  const [serviceRecordForm, setServiceRecordForm] = useState({ service_id: "", customer_name: "", amount: "", paid_amount: "", service_date: today(), notes: "" });
  const [selectedReceiptId, setSelectedReceiptId] = useState(null);
  const [saleQuantities, setSaleQuantities] = useState({});
  const [saleNotes, setSaleNotes] = useState("");
  const [checkoutSaving, setCheckoutSaving] = useState(false);
  const [profile, setProfile] = useState({
    business_name: "My Business",
    business_type: "Product-Based",
  });

  const [selectedMonth, setSelectedMonth] = useState(currentMonth());
  const [selectedYear, setSelectedYear] = useState(currentYear());
  const [period, setPeriod] = useState("month");
  const [dashboardChartRange, setDashboardChartRange] = useState("1M");

  const [transactionForm, setTransactionForm] = useState({
    transaction_type: "income",
    description: "",
    amount: "",
    category: "Sales",
    transaction_date: today(),
  });

  const [inventoryForm, setInventoryForm] = useState({
    product_name: "",
    quantity: "0",
    selling_price: "",
    cost_price: "",
    low_stock_threshold: "5",
  });

  const [profileForm, setProfileForm] = useState({
    business_name: "My Business",
    business_type: "Product-Based",
  });

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [hasSavedBusinessType, setHasSavedBusinessType] = useState(false);
  const [sendingVerification, setSendingVerification] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const user = auth?.user;

  const monthRange = useMemo(
    () => getMonthRange(selectedMonth),
    [selectedMonth]
  );

  const monthTransactions = useMemo(
    () =>
      transactions.filter(
        (item) =>
          item.transaction_date >= monthRange.start &&
          item.transaction_date <= monthRange.end
      ),
    [transactions, monthRange]
  );

  const monthTotals = useMemo(
    () => getFinancials(monthTransactions),
    [monthTransactions]
  );

  const previousMonth = getPreviousMonth(selectedMonth);
  const previousMonthRange = getMonthRange(previousMonth);
  const previousMonthTransactions = transactions.filter(
    (item) => item.transaction_date >= previousMonthRange.start && item.transaction_date <= previousMonthRange.end
  );
  const previousMonthTotals = getFinancials(previousMonthTransactions);

  const yearTransactions = useMemo(
    () =>
      transactions.filter((item) =>
        item.transaction_date.startsWith(selectedYear)
      ),
    [transactions, selectedYear]
  );

  const yearTotals = useMemo(
    () => getFinancials(yearTransactions),
    [yearTransactions]
  );

  const visibleTransactions = useMemo(() => {
    if (period === "week") {
      const now = new Date(`${today()}T12:00:00`);
      const weekday = now.getDay();
      const mondayOffset = weekday === 0 ? -6 : 1 - weekday;
      const monday = new Date(now);
      monday.setDate(now.getDate() + mondayOffset);
      const sunday = new Date(monday);
      sunday.setDate(monday.getDate() + 6);

      const start = monday.toLocaleDateString("en-CA");
      const end = sunday.toLocaleDateString("en-CA");

      return transactions.filter(
        (item) =>
          item.transaction_date >= start && item.transaction_date <= end
      );
    }

    return monthTransactions;
  }, [period, transactions, monthTransactions]);

  const visibleTotals = useMemo(
    () => getFinancials(visibleTransactions),
    [visibleTransactions]
  );

  const inventoryValue = inventory.reduce(
    (sum, item) => sum + Number(item.quantity) * Number(item.selling_price),
    0
  );

  const lowStockItems = inventory.filter(
    (item) => Number(item.quantity) <= Number(item.low_stock_threshold)
  );

  // Product-sales analytics are calculated from the immutable sale snapshots,
  // so later inventory price changes do not rewrite historical performance.
  const monthSales = useMemo(
    () => salesHistory.filter((sale) => String(sale.sale_date || sale.created_at || "").slice(0, 7) === selectedMonth),
    [salesHistory, selectedMonth]
  );
  const yearSales = useMemo(
    () => salesHistory.filter((sale) => String(sale.sale_date || sale.created_at || "").slice(0, 4) === selectedYear),
    [salesHistory, selectedYear]
  );
  const productSalesTotals = useMemo(() => {
    const sales = monthSales.filter((sale) => !["cancelled", "void", "voided", "refunded"].includes(String(sale.status || "").toLowerCase()));
    const revenue = sales.reduce((sum, sale) => sum + Number(sale.total ?? sale.subtotal ?? 0), 0);
    const cost = sales.reduce((sum, sale) => sum + (sale.items || []).reduce((itemSum, item) => itemSum + Number(item.quantity || 0) * Number(item.unit_cost_snapshot || 0), 0), 0);
    const knownCostLines = sales.reduce((sum, sale) => sum + (sale.items || []).filter((item) => item.unit_cost_snapshot !== null && item.unit_cost_snapshot !== undefined).length, 0);
    const allLines = sales.reduce((sum, sale) => sum + (sale.items || []).length, 0);
    return { revenue, cost, grossProfit: revenue - cost, salesCount: sales.length, knownCostLines, allLines };
  }, [monthSales]);
  const productProfitability = useMemo(() => {
    const byProduct = new Map();
    salesHistory
      .filter((sale) => !["cancelled", "void", "voided", "refunded"].includes(String(sale.status || "").toLowerCase()))
      .forEach((sale) => (sale.items || []).forEach((item) => {
        const name = item.product_name_snapshot || "Unnamed product";
        const current = byProduct.get(name) || { name, units: 0, revenue: 0, cost: 0, costKnown: true };
        const quantity = Number(item.quantity || 0);
        current.units += quantity;
        current.revenue += Number(item.line_total ?? quantity * Number(item.unit_price_snapshot || 0));
        if (item.unit_cost_snapshot === null || item.unit_cost_snapshot === undefined) current.costKnown = false;
        else current.cost += quantity * Number(item.unit_cost_snapshot || 0);
        byProduct.set(name, current);
      }));
    return [...byProduct.values()].map((item) => ({
      ...item,
      grossProfit: item.costKnown ? item.revenue - item.cost : null,
      margin: item.costKnown && item.revenue > 0 ? ((item.revenue - item.cost) / item.revenue) * 100 : null,
    })).sort((a, b) => b.revenue - a.revenue);
  }, [salesHistory]);
  const recentDailyNet = useMemo(() => {
    const cutoff = new Date(`${today()}T12:00:00`);
    cutoff.setDate(cutoff.getDate() - 29);
    const start = cutoff.toLocaleDateString("en-CA");
    const recent = transactions.filter((item) => item.transaction_date >= start && item.transaction_date <= today());
    const totals = getFinancials(recent);
    return { ...totals, daysObserved: Math.max(1, Math.min(30, Math.ceil((new Date(`${today()}T12:00:00`) - new Date(`${start}T12:00:00`)) / 86400000) + 1)) };
  }, [transactions]);
  const estimatedNext30DayNet = recentDailyNet.profit / recentDailyNet.daysObserved * 30;

  const dashboardProducts = useMemo(() => inventory.map((product) => {
    const performance = productProfitability.find((item) => item.name === product.product_name);
    return {
      ...product,
      unitsSold: performance?.units || 0,
      salesRevenue: performance?.revenue || 0,
      grossProfit: performance?.grossProfit ?? null,
    };
  }).sort((a, b) => b.salesRevenue - a.salesRevenue || a.product_name.localeCompare(b.product_name)), [inventory, productProfitability]);

  const dashboardActivity = useMemo(() => {
    const saleItems = salesHistory
      .filter((sale) => !["cancelled", "void", "voided", "refunded"].includes(String(sale.status || "").toLowerCase()))
      .map((sale) => ({
      id: `sale-${sale.id}`,
      kind: "sale",
      title: `Sale: ${formatProductLabel(sale.items?.[0]?.product_name_snapshot || "Product sale")}${sale.receipt_number ? ` (#${String(sale.receipt_number).slice(0, 7)})` : ""}`,
      detail: (sale.items || []).map((item) => `${item.quantity} × ${formatProductLabel(item.product_name_snapshot)}`).join(", ") || "Completed product sale",
      amount: Number(sale.total ?? sale.subtotal ?? 0),
      date: sale.sale_date || sale.created_at,
      timestamp: sale.created_at || sale.sale_date,
    }));
    const transactionItems = transactions
      .filter((item) => {
        const isSalesIncome = item.transaction_type === "income" && String(item.category || "").trim().toLowerCase() === "sales";
        if (!isSalesIncome) return true;
        return !saleItems.some((sale) => sale.date === item.transaction_date && Math.abs(sale.amount - Number(item.amount || 0)) < 0.01);
      })
      .map((item) => ({
      id: `transaction-${item.id}`,
      kind: item.transaction_type,
      title: (() => {
        const description = String(item.description || "").trim();
        const reference = description.match(/\b[A-Z]{2}-[A-Z0-9]{6,}\b/i)?.[0];
        const readable = description.replace(/\s*[A-Z]{2}-[A-Z0-9]{6,}\b/ig, "").trim();
        const category = String(item.category || "").toLowerCase();
        const isCogs = category.includes("cost of goods sold");
        const matchedSale = reference && salesHistory.find((sale) => String(sale.receipt_number || "").toLowerCase().includes(reference.toLowerCase()));
        const productName = matchedSale?.items?.[0]?.product_name_snapshot;
        const prefix = isCogs ? "COGS" : item.transaction_type === "income" ? "Sale" : "Expense";
        const label = productName ? formatProductLabel(productName) : readable || (isCogs ? "Cost of goods sold" : item.category || "Business transaction");
        return `${prefix}: ${label}${reference ? ` (#${reference.slice(0, 7)})` : ""}`;
      })(),
      detail: item.category || "Business transaction",
      amount: Number(item.amount || 0),
      date: item.transaction_date,
      timestamp: item.created_at || item.transaction_date,
    }));
    return [...saleItems, ...transactionItems]
      .sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0))
      .slice(0, 3);
  }, [salesHistory, transactions]);

  const showError = useCallback((text) => {
    setError(text);
    setMessage("");
  }, []);

  const showMessage = useCallback((text) => {
    setMessage(text);
    setError("");
  }, []);

  function loadReadNotificationIds(userId) {
    try {
      const saved = window.localStorage.getItem(
        `margintrix_read_notifications_${userId}`
      );
      setReadNotificationIds(saved ? JSON.parse(saved) : []);
    } catch {
      setReadNotificationIds([]);
    }
  }

  async function submitAI(promptText) {
    const prompt = String(promptText || "").trim();
    if (!prompt || aiLoading) return;

    setAiLoading(true);
    setError("");
    setMessage("");

    try {
      const { data, error: sessionError } = await supabase.auth.getSession();
      const accessToken = data?.session?.access_token;
      if (sessionError || !accessToken) {
        throw new Error("Your session has expired. Please sign in again.");
      }

      const aiApiBaseUrl = String(import.meta.env.VITE_AI_API_URL || "").trim();
      const aiEndpoint = aiApiBaseUrl
        ? `${aiApiBaseUrl.replace(/\/$/, "")}/api/ai`
        : "/api/ai";
      const response = await fetch(aiEndpoint, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ prompt, selectedMonth }),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result?.error || "The AI request could not be completed.");
      }

      setAiHistory((history) => [
        ...history,
        {
          id: `${Date.now()}-${history.length}`,
          prompt,
          answer: result.answer,
          snapshot: result.snapshot,
          sources: result.sources || [],
          researched: Boolean(result.researched),
          analysisType: result.analysisType || "records",
        },
      ]);
      setAiPrompt("");
    } catch (err) {
      showError(err.message || "The AI request could not be completed.");
    } finally {
      setAiLoading(false);
    }
  }

  function askAI(event) {
    event.preventDefault();
    submitAI(aiPrompt);
  }

  const loadBusinessData = useCallback(async (userId) => {
    if (!userId) return;

    setLoading(true);
    setError("");

    try {
      const [transactionResult, inventoryResult, profileResult, salesResult, saleItemsResult, serviceCatalogResult, serviceRecordsResult] =
        await Promise.all([
          supabase
            .from("transactions")
            .select("*")
            .eq("user_id", userId)
            .order("transaction_date", { ascending: false })
            .order("created_at", { ascending: false }),
          supabase
            .from("inventory_items")
            .select("*")
            .eq("user_id", userId)
            .eq("is_active", true)
            .order("created_at", { ascending: false }),
          supabase
            .from("business_profiles")
            .select("*")
            .eq("user_id", userId)
            .maybeSingle(),
          supabase
            .from("mm_sales")
            .select("id, receipt_number, sale_date, subtotal, total, status, notes, created_at")
            .eq("user_id", userId)
            .order("created_at", { ascending: false })
            .limit(100),
          supabase
            .from("mm_sale_items")
            .select("id, sale_id, product_name_snapshot, quantity, unit_price_snapshot, unit_cost_snapshot, line_total, created_at")
            .eq("user_id", userId)
            .order("created_at", { ascending: true }),
          supabase
            .from("service_catalog")
            .select("*")
            .eq("user_id", userId)
            .order("created_at", { ascending: false }),
          supabase
            .from("service_records")
            .select("*")
            .eq("user_id", userId)
            .order("service_date", { ascending: false })
            .order("created_at", { ascending: false }),
        ]);

      if (transactionResult.error) throw transactionResult.error;
      if (inventoryResult.error) throw inventoryResult.error;
      if (profileResult.error) throw profileResult.error;
      if (salesResult.error) throw salesResult.error;
      if (saleItemsResult.error) throw saleItemsResult.error;
      if (serviceCatalogResult.error) throw serviceCatalogResult.error;
      if (serviceRecordsResult.error) throw serviceRecordsResult.error;

      const saleItems = saleItemsResult.data || [];
      const history = (salesResult.data || []).map((sale) => ({
        ...sale,
        items: saleItems.filter((item) => item.sale_id === sale.id),
      }));

      setTransactions(transactionResult.data || []);
      setInventory(inventoryResult.data || []);
      setSalesHistory(history);
      setServiceCatalog(serviceCatalogResult.data || []);
      setServiceRecords(serviceRecordsResult.data || []);
      setSelectedReceiptId((current) =>
        current && history.some((sale) => sale.id === current) ? current : null
      );

      const rawProfile = profileResult.data || {
        business_name: "My Business",
        business_type: "Product-Based",
      };
      const savedProfile = {
        ...rawProfile,
        business_type: normalizeBusinessType(rawProfile.business_type),
      };

      setProfile(savedProfile);
      setHasSavedBusinessType(Boolean(profileResult.data?.business_type));
      setProfileForm({
        business_name: savedProfile.business_name || "My Business",
        business_type: normalizeBusinessType(savedProfile.business_type),
      });
    } catch (err) {
      showError(err.message || "Could not load your business data.");
    } finally {
      setLoading(false);
    }
  }, [showError]);

  useEffect(() => {
    try { window.localStorage.setItem("margintrix_theme", theme); } catch { /* storage may be unavailable */ }
  }, [theme]);

  useEffect(() => {
    let active = true;

    async function restoreSession() {
      const { data, error: sessionError } =
        await supabase.auth.getSession();

      if (!active) return;

      if (sessionError) {
        showError(sessionError.message);
        setPage("login");
      }

      if (data.session?.user) {
        setAuth({
          user: getUserDetails(data.session.user),
          token: data.session.access_token,
        });
        loadReadNotificationIds(data.session.user.id);
        loadBusinessData(data.session.user.id);
        setPage("dashboard");
      } else {
        setAuth(null);
        setPage(window.location.pathname === "/login" ? "login" : window.location.pathname === "/signup" ? "signup" : "landing");
      }

      setAuthLoading(false);
    }

    restoreSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;

      if (session?.user) {
        setAuth({
          user: getUserDetails(session.user),
          token: session.access_token,
        });
        loadReadNotificationIds(session.user.id);
        loadBusinessData(session.user.id);
        setPage("dashboard");
      } else {
        setAuth(null);
        setTransactions([]);
        setInventory([]);
        setSalesHistory([]);
        setSelectedReceiptId(null);
        if (event === "SIGNED_OUT") setPage("login");
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [loadBusinessData, showError]);

  const normalizedBusinessType = normalizeBusinessType(profile.business_type);
  const businessTypeLocked = hasSavedBusinessType && !user?.emailVerified;
  const isServiceBusiness = normalizedBusinessType === "Service-Based";
  const isOrganisation = normalizedBusinessType === "Organisation";
  const showProductFeatures = !isServiceBusiness || isOrganisation;
  const showServiceFeatures = isServiceBusiness || isOrganisation;

  useEffect(() => {
    if (authLoading) return;
    const targetPath = user?.id ? "/dashboard" : page === "login" ? "/login" : page === "signup" ? "/signup" : "/";
    if (window.location.pathname !== targetPath) window.history.replaceState({}, "", targetPath);
  }, [authLoading, user?.id, page]);
  const filteredServiceCatalog = serviceCatalog.filter((item) => {
    const matchesSearch = `${item.name || ""} ${item.description || ""}`.toLowerCase().includes(serviceSearch.trim().toLowerCase());
    return matchesSearch && (serviceFilter === "all" || serviceCategory(item) === serviceFilter);
  });
  const filteredServiceRecords = serviceRecords.filter((item) => {
    const searchText = `${item.receipt_number || ""} ${item.service_name_snapshot || ""} ${item.customer_name || ""}`.toLowerCase();
    const paid = Number(item.paid_amount || 0);
    const amount = Number(item.amount || 0);
    const status = paid >= amount ? "paid" : paid > 0 ? "partial" : "pending";
    return searchText.includes(recordSearch.trim().toLowerCase()) && (recordFilter === "all" || status === recordFilter);
  });

  async function toggleServiceStatus(service) {
    setSaving(true);
    setError("");
    try {
      const { error: updateError } = await supabase.from("service_catalog").update({ active: service.active === false }).eq("id", service.id).eq("user_id", user.id);
      if (updateError) throw updateError;
      await loadBusinessData(user.id);
      showMessage(`${service.name} ${service.active === false ? "activated" : "paused"}.`);
    } catch (err) {
      showError(err.message || "Could not update this service.");
    } finally {
      setSaving(false);
    }
  }

  async function addService(event) {
    event.preventDefault();
    const name = serviceForm.name.trim();
    const price = Number(serviceForm.price);
    const cost = serviceForm.cost === "" ? null : Number(serviceForm.cost);
    if (!name || !Number.isFinite(price) || price <= 0 || (cost !== null && (!Number.isFinite(cost) || cost < 0))) {
      return showError("Enter a service name, a price greater than zero, and a valid optional delivery cost.");
    }
    setSaving(true); setError(""); setMessage("");
    try {
      const { error: insertError } = await supabase.from("service_catalog").insert({
        user_id: user.id, name, description: serviceForm.description.trim() || null,
        standard_price: price, estimated_cost: cost, active: true,
      });
      if (insertError) throw insertError;
      setServiceForm({ name: "", description: "", price: "", cost: "" });
      await loadBusinessData(user.id);
      showMessage("Service saved to your service catalogue.");
    } catch (err) { showError(err.message || "Could not save this service. Run the supplied service-business SQL migration first if the table is missing."); }
    finally { setSaving(false); }
  }

  async function recordService(event) {
    event.preventDefault();
    if (!user?.id) return showError("Please sign in again.");
    const selected = serviceCatalog.find((item) => String(item.id) === String(serviceRecordForm.service_id));
    const amount = serviceRecordForm.amount === "" ? Number(selected?.standard_price) : Number(serviceRecordForm.amount);
    const paid = Number(serviceRecordForm.paid_amount || 0);
    if (!selected || !Number.isFinite(amount) || amount <= 0 || !Number.isFinite(paid) || paid < 0 || paid > amount) {
      return showError("Choose a service and ensure the service amount and paid amount are valid. Paid amount cannot exceed the total.");
    }
    setSaving(true); setError(""); setMessage("");
    try {
      const { data, error: rpcError } = await supabase.rpc("mm_create_service_record", {
        p_service_id: selected.id,
        p_customer_name: serviceRecordForm.customer_name.trim() || null,
        p_amount: amount,
        p_paid_amount: paid,
        p_service_date: serviceRecordForm.service_date || today(),
        p_notes: serviceRecordForm.notes.trim() || null,
      });
      if (rpcError) throw rpcError;
      setServiceRecordForm({ service_id: "", customer_name: "", amount: "", paid_amount: "", service_date: today(), notes: "" });
      await loadBusinessData(user.id);
      const record = Array.isArray(data) ? data[0] : data;
      showMessage(`Service recorded${record?.receipt_number ? ` (${record.receipt_number})` : ""}. Outstanding balance: ${money(amount - paid)}. The full service amount is included in revenue; unpaid balances remain separately visible.`);
    } catch (err) { showError(err.message || "Could not record the service. Check the service-business SQL migration and permissions."); }
    finally { setSaving(false); }
  }

  async function collectServicePayment(record) {
    const amount = Number(servicePaymentAmounts[record.id]);
    const outstanding = Math.max(0, Number(record.amount || 0) - Number(record.paid_amount || 0));
    if (!Number.isFinite(amount) || amount <= 0 || amount > outstanding) {
      return showError(`Enter a payment greater than zero and no more than the outstanding balance of ${money(outstanding)}.`);
    }
    setSaving(true); setError(""); setMessage("");
    try {
      const { error: paymentError } = await supabase.rpc("mm_record_service_payment", {
        p_service_record_id: record.id,
        p_payment_amount: amount,
      });
      if (paymentError) throw paymentError;
      setServicePaymentAmounts((current) => ({ ...current, [record.id]: "" }));
      await loadBusinessData(user.id);
      showMessage(`Payment of ${money(amount)} recorded. The payment history and remaining balance have been updated.`);
    } catch (err) {
      showError(err.message || "Could not record payment. Run the supplied service-business SQL migration first.");
    } finally { setSaving(false); }
  }

  async function addTransaction(event) {
    event.preventDefault();

    if (!user?.id) return showError("Please sign in again.");
    const amount = Number(transactionForm.amount);
    const description = transactionForm.description.trim();

    if (!description || !Number.isFinite(amount) || amount <= 0) {
      return showError("Enter a description and an amount greater than zero.");
    }

    setSaving(true);
    setError("");
    setMessage("");

    try {
      const { error: insertError } = await supabase
        .from("transactions")
        .insert({
          user_id: user.id,
          transaction_type: transactionForm.transaction_type,
          description,
          amount,
          category: transactionForm.category.trim() || "General",
          transaction_date: transactionForm.transaction_date,
        });

      if (insertError) throw insertError;

      setTransactionForm({
        transaction_type: "income",
        description: "",
        amount: "",
        category: "Sales",
        transaction_date: today(),
      });

      await loadBusinessData(user.id);
      showMessage("Transaction saved successfully.");
    } catch (err) {
      showError(err.message || "Could not save the transaction.");
    } finally {
      setSaving(false);
    }
  }

  async function deleteTransaction(id) {
    if (!user?.id) return;
    const original = transactions.find((item) => String(item.id) === String(id));
    if (!original) return showError("This transaction is no longer available. Refresh and try again.");
    const confirmed = window.confirm(
      `Keep the original record and create a reversal for ${money(original.amount)}?\n\n` +
      `Original: ${original.description}\nThis action will not erase history.`
    );
    if (!confirmed) return;

    setSaving(true);
    setError("");
    setMessage("");
    try {
      const { error: insertError } = await supabase.from("transactions").insert({
        user_id: user.id,
        transaction_type: original.transaction_type === "income" ? "expense" : "income",
        description: `REVERSAL of transaction #${original.id}: ${original.description}`.slice(0, 250),
        amount: Number(original.amount),
        category: "Correction / reversal",
        transaction_date: today(),
      });
      if (insertError) throw insertError;
      await loadBusinessData(user.id);
      showMessage("Reversal recorded. The original transaction remains in your history for audit purposes.");
    } catch (err) {
      showError(err.message || "Could not record the reversal. The original transaction was not changed.");
    } finally {
      setSaving(false);
    }
  }

  async function addInventoryItem(event) {
    event.preventDefault();

    const quantity = Number(inventoryForm.quantity);
    const price = Number(inventoryForm.selling_price);
    const costPrice = inventoryForm.cost_price === "" ? null : Number(inventoryForm.cost_price);
    const threshold = Number(inventoryForm.low_stock_threshold);

    if (
      !inventoryForm.product_name.trim() ||
      !Number.isInteger(quantity) ||
      quantity < 0 ||
      !Number.isFinite(price) ||
      price < 0 ||
      (costPrice !== null && (!Number.isFinite(costPrice) || costPrice < 0)) ||
      !Number.isInteger(threshold) ||
      threshold < 0
    ) {
      return showError("Check the product name, quantity, price, and stock threshold.");
    }

    setSaving(true);
    setError("");
    setMessage("");

    try {
      const { error: insertError } = await supabase
        .from("inventory_items")
        .insert({
          user_id: user.id,
          product_name: inventoryForm.product_name.trim(),
          quantity,
          selling_price: price,
          cost_price: costPrice,
          low_stock_threshold: threshold,
        });

      if (insertError) throw insertError;

      setInventoryForm({
        product_name: "",
        quantity: "0",
        selling_price: "",
        cost_price: "",
        low_stock_threshold: "5",
      });

      await loadBusinessData(user.id);
      showMessage("Product added to inventory.");
    } catch (err) {
      showError(err.message || "Could not add this product.");
    } finally {
      setSaving(false);
    }
  }

  function restockItem(item) {
    setRestockTarget(item);
    setRestockQuantity("");
    setRestockUnitCost(item.cost_price ?? "");
    setError("");
    setMessage("");
  }

  async function submitRestock(event) {
    event.preventDefault();
    if (!user?.id || !restockTarget) return showError("Please sign in again.");

    const quantity = Number(restockQuantity);
    const unitCost = String(restockUnitCost).trim() === "" ? null : Number(restockUnitCost);

    if (!Number.isInteger(quantity) || quantity < 1) {
      return showError("Enter a whole number of units greater than zero.");
    }
    if (unitCost !== null && (!Number.isFinite(unitCost) || unitCost < 0)) {
      return showError("Enter a valid buying cost, or leave it empty.");
    }

    setSaving(true);
    setError("");
    setMessage("");

    try {
      const { error: rpcError } = await supabase.rpc("mm_adjust_stock", {
        p_item_id: restockTarget.id,
        p_quantity_change: quantity,
        p_movement_type: "restock",
        p_reason: null,
        p_unit_cost: unitCost,
      });

      if (rpcError) throw rpcError;

      const productName = restockTarget.product_name;
      setRestockTarget(null);
      setRestockQuantity("");
      setRestockUnitCost("");
      await loadBusinessData(user.id);
      showMessage(
        unitCost === null
          ? `${quantity} unit${quantity === 1 ? "" : "s"} added to ${productName}. The buying cost was not changed.`
          : `${quantity} unit${quantity === 1 ? "" : "s"} added to ${productName}. The average buying cost was updated.`
      );
    } catch (err) {
      showError(
        err.message?.includes("mm_adjust_stock")
          ? "Stock history is not installed yet. Run the stock-history database setup first. Stock was not changed."
          : err.message || "Could not restock this product."
      );
    } finally {
      setSaving(false);
    }
  }

  async function voidSale(sale) {
    if (!user?.id) return showError("Please sign in again.");

    const reason = window.prompt(
      `Void receipt ${sale.receipt_number}?\n\nThis puts the stock back and cancels the revenue and cost of this sale. The receipt stays in your history.\n\nType the reason:`
    );
    if (reason === null) return;
    if (!reason.trim()) return showError("Please give a reason for voiding this sale.");

    setSaving(true);
    setError("");
    setMessage("");

    try {
      const { error: rpcError } = await supabase.rpc("mm_void_sale", {
        p_sale_id: sale.id,
        p_reason: reason.trim(),
      });

      if (rpcError) throw rpcError;

      await loadBusinessData(user.id);
      showMessage(`Receipt ${sale.receipt_number} was voided. The stock was put back and the receipt stays in your history.`);
    } catch (err) {
      showError(
        err.message?.includes("mm_void_sale")
          ? "Void sale is not installed yet. Run the Step 1 database file first. Nothing was changed."
          : err.message || "Could not void this sale. Nothing was changed."
      );
    } finally {
      setSaving(false);
    }
  }

  async function deleteInventoryItem(item) {
    if (!user?.id || !item) return showError("Please sign in again.");

    setSaving(true);
    setError("");
    setMessage("");

    try {
      // Archive instead of physically deleting: old receipts and stock movements
      // keep their product references, while the item disappears from active stock.
      const { error: archiveError } = await supabase
        .from("inventory_items")
        .update({ is_active: false })
        .eq("id", item.id)
        .eq("user_id", user.id);

      if (archiveError) throw archiveError;

      setRemoveTarget(null);
      await loadBusinessData(user.id);
      showMessage(`${item.product_name} has been removed from your active inventory. Previous sales and stock records remain preserved.`);
    } catch (err) {
      showError(
        err.message?.includes("is_active")
          ? "Product archiving is not set up yet. Run the inventory archive SQL migration, then try again."
          : err.message || "Could not remove this product. No records were deleted."
      );
    } finally {
      setSaving(false);
    }
  }

  async function completeSale() {
    if (!user?.id) return showError("Please sign in again.");

    const items = inventory
      .filter((item) => Number(saleQuantities[item.id] || 0) > 0)
      .map((item) => ({
        inventory_item_id: item.id,
        quantity: Number(saleQuantities[item.id]),
      }));

    if (items.length === 0) {
      return showError("Select at least one product and quantity before checkout.");
    }

    for (const selected of items) {
      const stockItem = inventory.find((item) => item.id === selected.inventory_item_id);
      if (
        !Number.isInteger(selected.quantity) ||
        selected.quantity < 1 ||
        selected.quantity > Number(stockItem?.quantity || 0)
      ) {
        return showError(`Check the quantity for ${stockItem?.product_name || "the selected product"}.`);
      }
    }

    setCheckoutSaving(true);
    setError("");
    setMessage("");

    try {
      // This must be a database-side atomic function. Never deduct stock in the browser.
      const { data, error: checkoutError } = await supabase.rpc("mm_create_sale", {
        p_items: items,
        p_notes: saleNotes.trim() || null,
      });

      if (checkoutError) throw checkoutError;

      const receipt = Array.isArray(data) ? data[0] : data;
      setSaleQuantities({});
      setSaleNotes("");
      await loadBusinessData(user.id);
      const costWarning = receipt?.cost_missing_for_some_items
        ? " Some products have no cost price, so profit is incomplete. Add their cost prices for accurate profit reporting."
        : "";
      showMessage(
        (receipt?.receipt_number
          ? `Sale completed successfully. Receipt: ${receipt.receipt_number}. Total: ${money(receipt.total)}.`
          : "Sale completed successfully. Inventory has been refreshed.") + costWarning
      );
    } catch (err) {
      showError(
        err.message?.includes("mm_create_sale")
          ? "Secure checkout is not installed yet. No sale was recorded and stock was not changed. Complete the database setup before using checkout."
          : err.message || "The sale could not be completed. No stock was changed unless the database confirmed the sale."
      );
    } finally {
      setCheckoutSaving(false);
    }
  }

  async function sendVerificationEmail() {
    if (!user?.email) return showError("We could not find an email address for this account.");
    if (user.emailVerified) {
      showMessage("Your account email is already verified.");
      return;
    }

    setSendingVerification(true);
    setError("");
    setMessage("");
    try {
      const { error: resendError } = await supabase.auth.resend({
        type: "signup",
        email: user.email,
        options: { emailRedirectTo: window.location.origin },
      });
      if (resendError) throw resendError;
      showMessage("Verification email sent. Open the email from Margintrix and follow its verification link.");
    } catch (err) {
      showError(err.message || "Could not send the verification email. Please try again.");
    } finally {
      setSendingVerification(false);
    }
  }

  async function refreshEmailVerification() {
    setError("");
    setMessage("");
    try {
      const { data, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      const refreshedUser = data?.user;
      if (!refreshedUser) throw new Error("Please sign in again to refresh your account status.");
      const userDetails = getUserDetails(refreshedUser);
      setAuth((current) => current ? { ...current, user: userDetails } : current);
      if (userDetails.emailVerified) {
        showMessage("Email verified successfully. You can now change your business type.");
      } else {
        showError("Your email is not verified yet. Open the verification email first, then try again.");
      }
    } catch (err) {
      showError(err.message || "Could not check email verification status.");
    }
  }

  async function saveBusinessProfile(event) {
    event.preventDefault();

    const name = profileForm.business_name.trim();
    if (!name) return showError("Enter your business name.");

    const selectedBusinessType = normalizeBusinessType(profileForm.business_type);
    if (
      businessTypeLocked &&
      selectedBusinessType !== normalizeBusinessType(profile.business_type)
    ) {
      return showError("Verify your email before changing your saved business type.");
    }

    setSaving(true);
    setError("");
    setMessage("");

    try {
      const { error: upsertError } = await supabase
        .from("business_profiles")
        .upsert(
          {
            user_id: user.id,
            business_name: name,
            business_type: selectedBusinessType,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id" }
        );

      if (upsertError) throw upsertError;

      setProfile({
        business_name: name,
        business_type: selectedBusinessType,
      });
      setHasSavedBusinessType(true);
      setPage("dashboard");

      showMessage("Business profile saved. Your workspace tools now match your selected business type.");
    } catch (err) {
      showError(err.message || "Could not save your business profile.");
    } finally {
      setSaving(false);
    }
  }

  async function handleLogout() {
    const { error: logoutError } = await supabase.auth.signOut();

    if (logoutError) {
      showError(logoutError.message);
      return;
    }

    setAuth(null);
    setTransactions([]);
    setInventory([]);
    setSalesHistory([]);
    setSelectedReceiptId(null);
    setPage("login");
  }

  function handleLoginSuccess(loginData) {
    if (!loginData?.user?.id) {
      showError("Login was incomplete. Please try again.");
      return;
    }

    setAuth({
      user: loginData.user,
      token: loginData.token,
    });
    setPage("dashboard");
    setError("");
  }

  // Primary desktop navigation ends at AI Workspace. Additional modules are
  // selected one at a time from More and are intentionally not persisted.
  const navItems = [
    ["dashboard", "dashboard", "Home"],
    ...(showProductFeatures
      ? [["sales", "sales", "Sales"], ["inventory", "inventory", "Inventory"]]
      : showServiceFeatures
        ? [["services", "services", "Service Catalogue"], ["service-records", "service-records", "Service Records"]]
        : [["sales", "sales", "Sales"], ["inventory", "inventory", "Inventory"]]),
    ...(showServiceFeatures && showProductFeatures ? [["services", "service-records", "Service Catalogue"], ["service-records", "service-records", "Service Records"]] : []),
    ["transactions", "transactions", "Transactions & Expenses"],
    ["reports", "reports", "Reports & Analytics"],
    ["insights", "insights", "Business Insights"],
    ["ai-workspace", "insights", "AI Workspace"],
  ];

  const moreNavItems = [
    ["customers", "profile", "Customers & CRM"],
    ["finance", "transactions", "Finance & Accounting"],
    ["suppliers", "inventory", "Suppliers & Procurement"],
    ["people", "profile", "People & HR"],
    ["payroll", "transactions", "Payroll"],
    ["operations", "reports", "Operations"],
    ["enterprise", "dashboard", "Enterprise & Branches"],
    ["integrations", "profile", "Integrations"],
    ["settings", "settings", "Settings"],
    ["profile", "profile", "Business Profile"],
  ];

  const allNavItems = [...navItems, ...moreNavItems];
  const mobileNavItems = [
    ["dashboard", "dashboard", "Home"],
    showProductFeatures ? ["sales", "sales", "Record sale"] : ["service-records", "service-records", "Record service"],
    ["transactions", "transactions", "Record expense"],
  ];
  const selectedExtraItem = moreNavItems.find(([id]) => id === selectedExtraNav);

  const modulePreviewContent = {
    customers: { intro: "Manage customer relationships, communication history, account activity and customer value.", cards: [["Customer directory", "Profiles, contact details, customer groups and account status."], ["Relationship history", "Sales history, service interactions, notes and follow-up activity."], ["Customer insights", "Repeat activity, customer value and engagement trends from verified records."]] },
    finance: { intro: "A structured financial workspace for accounting visibility, balances and financial controls.", cards: [["Chart of accounts", "Account categories, journals and account mapping."], ["Cash flow & reconciliation", "Cash positions, bank matching and reconciliation workflows."], ["Financial statements", "Income statement, balance sheet and cash-flow reporting with traceable source entries."]] },
    suppliers: { intro: "Coordinate supplier records, purchasing, goods received and procurement activity.", cards: [["Supplier directory", "Supplier contacts, terms, status and purchasing history."], ["Purchase orders", "Purchase requests, approvals, order status and receiving."], ["Procurement analysis", "Supplier spend, lead times, purchase trends and stock replenishment signals."]] },
    people: { intro: "A central people workspace for teams, roles, attendance and workforce administration.", cards: [["Employee directory", "Staff profiles, departments, roles and employment status."], ["Workforce planning", "Teams, schedules, attendance and leave workflows."], ["People analytics", "Headcount, attendance patterns and workforce reporting with access controls."]] },
    payroll: { intro: "A controlled payroll workspace designed around approvals, calculations and payslip records.", cards: [["Payroll setup", "Pay groups, compensation components and statutory configuration."], ["Payroll runs", "Reviewable pay calculations, deductions, approvals and payment status."], ["Payslips & reports", "Employee payslips, payroll summaries and secure payroll history."]] },
    operations: { intro: "Monitor recurring business processes, tasks, service quality and operational performance.", cards: [["Task & workflow board", "Operational tasks, owners, due dates and completion status."], ["Process controls", "Standard operating procedures, approvals and exception tracking."], ["Operational performance", "Service levels, bottlenecks, turnaround times and process indicators."]] },
    enterprise: { intro: "A multi-entity workspace for organisations managing multiple companies, locations or branches.", cards: [["Company structure", "Legal entities, business units and consolidated organisation view."], ["Branch management", "Locations, branch-level access, performance and transfers."], ["Consolidated reporting", "Cross-branch comparisons, group reporting and controlled intercompany activity."]] },
    integrations: { intro: "Manage secure connections between MarginTrix and approved external services.", cards: [["Connected services", "Connection status, scopes and authorised accounts."], ["Data exchange", "Import/export jobs, sync status and integration mappings."], ["API & webhooks", "Credential governance, event delivery and integration audit history."]] },
    settings: { intro: "Personalize the appearance of your MarginTrix workspace.", cards: [["Appearance", "Choose a comfortable theme for your workspace."], ["Branding", "Your MarginTrix logo adapts to the selected theme."], ["Workspace preferences", "More settings can be added here as your workspace grows."]] },
  };

  const yearMonths = Array.from({ length: 12 }, (_, index) => {
    const month = `${selectedYear}-${String(index + 1).padStart(2, "0")}`;
    const totals = getFinancials(
      transactions.filter((item) => item.transaction_date.startsWith(month))
    );

    return { month, totals };
  });

  const insights = [];

  if (monthTotals.revenue > 0) {
    insights.push(
      monthTotals.profit >= 0
        ? `Your business has a positive result of ${money(monthTotals.profit)} this month.`
        : `Your expenses exceed your revenue by ${money(Math.abs(monthTotals.profit))} this month.`
    );

    insights.push(
      `Your current monthly profit margin is ${monthTotals.margin.toFixed(2)}%.`
    );
  } else {
    insights.push("Add income transactions to calculate your monthly profit margin.");
  }

  if (lowStockItems.length) {
    insights.push(
      `${lowStockItems.length} inventory item(s) have reached their low-stock threshold. Review them in Inventory.`
    );
  }

  if (yearTransactions.length) {
    const bestMonth = [...yearMonths].sort(
      (a, b) => b.totals.revenue - a.totals.revenue
    )[0];

    if (bestMonth?.totals.revenue > 0) {
      insights.push(
        `Your highest-revenue month so far in ${selectedYear} is ${new Date(
          `${bestMonth.month}-15T12:00:00`
        ).toLocaleDateString("en-NG", { month: "long" })}.`
      );
    }
  }

  const insightAlerts = [
    ...inventory
      .filter((item) => Number(item.quantity) <= Math.max(20, Number(item.low_stock_threshold || 0)))
      .map((item) => ({
        id: `stock-${item.id}`,
        title: `Low stock: ${item.product_name}`,
        detail: `${item.quantity} unit(s) remaining. Review stock in Inventory.`,
        timestamp: item.updated_at || item.created_at || today(),
        destination: "inventory",
      })),
    ...(monthTotals.revenue > 0 && monthTotals.margin < 10
      ? [{ id: `margin-${selectedMonth}`, title: "Profit margin below target", detail: `Current margin is ${monthTotals.margin.toFixed(1)}%. Review this month's Business Insights.`, timestamp: today(), destination: "insights" }]
      : []),
    ...(monthTotals.expenses > monthTotals.revenue
      ? [{ id: `expenses-${selectedMonth}`, title: "Expenses exceed revenue", detail: `Recorded operating expenses are higher than revenue for ${selectedMonth}.`, timestamp: today(), destination: "insights" }]
      : []),
  ];
  const unreadNotifications = insightAlerts.filter((item) => !readNotificationIds.includes(item.id));

  function markNotificationRead(notification) {
    const updated = [...new Set([...readNotificationIds, notification.id])];
    setReadNotificationIds(updated);
    try { window.localStorage.setItem(`margintrix_read_notifications_${user.id}`, JSON.stringify(updated)); } catch { /* Local storage may be unavailable. */ }
    setNotificationsOpen(false);
    setPage(notification.destination);
  }

  function markAllNotificationsRead() {
    const updated = [...new Set([...readNotificationIds, ...insightAlerts.map((item) => item.id)])];
    setReadNotificationIds(updated);
    try { window.localStorage.setItem(`margintrix_read_notifications_${user.id}`, JSON.stringify(updated)); } catch { /* Local storage may be unavailable. */ }
  }

  if (authLoading) {
    return (
      <main className="signup-page">
        <section className="signup-card">
          <div className="signup-brand">
            <span className="mm-brand mm-brand-light">
              <img className="mm-brand-symbol" src={lightLogo} alt="" draggable="false" />
              <span className="mm-brand-copy">
                <span className="mm-brand-name">Margin<span>Trix</span></span>
                <span className="mm-brand-tagline">Plan. Track. Grow.</span>
              </span>
            </span>
          </div>
          <p>Checking your secure session...</p>
        </section>
      </main>
    );
  }

  if (!auth || !user) {
    if (page === "landing") {
      return (
        <main className="public-landing">
          <header className="landing-header"><a className="landing-brand" href="/" aria-label="MarginTrix home"><img src={lightLogo} alt="" /><span>Margin<span>Trix</span></span></a><nav aria-label="Public navigation"><a href="#features">Platform</a><button type="button" className="landing-signin" onClick={() => setPage("login")}>Sign in</button><button type="button" className="primary-button" onClick={() => setPage("signup")}>Create account <span aria-hidden="true">→</span></button></nav></header>
          <section className="landing-hero"><div className="landing-hero-copy"><p className="landing-kicker">BUSINESS INTELLIGENCE FOR EVERYDAY DECISIONS</p><h1>Margin<span>Trix</span></h1><p className="landing-tagline">Know your numbers. Grow with confidence.</p><p className="landing-description">Bring sales, stock, services and expenses into one clear workspace, built for the way Nigerian businesses operate.</p><div className="landing-actions"><button type="button" className="primary-button" onClick={() => setPage("signup")}>Get started <span aria-hidden="true">→</span></button><button type="button" className="landing-demo-link" onClick={() => setPage("login")}>Live demo <span aria-hidden="true">→</span></button></div><div className="landing-proof"><span>₦ Naira-native</span><span>Inventory + services</span><span>Insights from your records</span></div></div><div className="landing-hero-media"><img src="/images/business-services.webp" alt="A service professional planning work with a customer" /><div className="landing-media-caption"><span className="landing-caption-mark">M</span><div><strong>One view of your business</strong><small>Sales · Inventory · Service records</small></div></div></div></section>
          <section className="landing-features" id="features"><div className="landing-section-heading"><span>THE WORKSPACE</span><h2>Make each business decision clearer.</h2></div><div className="landing-feature-grid"><article><span className="landing-feature-icon">↗</span><h3>Sales tracking</h3><p>Record sales, preserve receipt references and keep the full transaction history visible.</p></article><article><span className="landing-feature-icon">▦</span><h3>Inventory control</h3><p>Track stock quantities, selling prices and low-stock alerts from one workspace.</p></article><article><span className="landing-feature-icon">%</span><h3>Profit margin analytics</h3><p>Compare revenue, expenses and profit margin with clear month-over-month context.</p></article><article><span className="landing-feature-icon">✦</span><h3>AI Workspace</h3><p>Ask secure, records-grounded questions and receive prioritized business decisions.</p></article></div></section>
          <section className="landing-pricing" id="pricing"><div className="landing-section-heading"><span>PRICING</span><h2>Start with a free workspace.</h2></div><div className="landing-pricing-card"><div><span className="landing-pricing-label">STARTER</span><strong>Free</strong><p>Use MarginTrix to organise sales, inventory, services and financial records.</p></div><ul><li>Sales and receipt history</li><li>Inventory and stock alerts</li><li>Profit margin insights</li><li>Service catalogue and records</li></ul><button type="button" className="primary-button" onClick={() => setPage("signup")}>Create free account <span aria-hidden="true">→</span></button></div></section>
          <footer className="landing-footer"><span>MarginTrix Business Intelligence</span><button type="button" onClick={() => setPage("signup")}>Start your workspace <span aria-hidden="true">→</span></button></footer>
        </main>
      );
    }
    return page === "signup" ? (
      <Signup
        onSignupSuccess={() => setPage("login")}
        onShowLogin={() => setPage("login")}
      />
    ) : (
      <Login
        onLoginSuccess={handleLoginSuccess}
        onShowSignup={() => setPage("signup")}
      />
    );
  }

  return (
    <div className={`app ${theme === "dark" ? "theme-dark" : "theme-light"}`}>
      <aside className="sidebar">
        <button
          type="button"
          className="brand brand-button"
          onClick={() => setPage("dashboard")}
          aria-label="Go to Margintrix dashboard"
        >
          <span className="mm-brand mm-brand-light">
            <img
              className="mm-brand-symbol"
              src={theme === "dark" ? darkLogo : lightLogo}
              alt=""
              draggable="false"
            />
            <span className="mm-brand-copy">
              <span className="mm-brand-name">Margin<span>Trix</span></span>
              <span className="mm-brand-tagline">BUSINESS INTELLIGENCE</span>
            </span>
          </span>
        </button>

        <p className="menu-label">BUSINESS WORKSPACE</p>

        <nav className="side-nav" aria-label="Business workspace navigation">
          {navItems.map(([id, icon, label]) => (
            <button
              type="button"
              key={id}
              className={`nav-link ${page === id ? "active" : ""}`}
              onClick={() => {
                setPage(id);
                setMoreMenuOpen(false);
                setError("");
                setMessage("");
              }}
            >
              <span className="nav-icon"><NavIcon name={icon} /></span>
              {label}
            </button>
          ))}
          {selectedExtraItem && (
            <button
              type="button"
              className={`nav-link selected-extra-link ${page === selectedExtraItem[0] ? "active" : ""}`}
              onClick={() => { setPage(selectedExtraItem[0]); setError(""); setMessage(""); }}
            >
              <span className="nav-icon"><NavIcon name={selectedExtraItem[1]} /></span>
              <span className="selected-extra-label">{selectedExtraItem[2]}</span>
            </button>
          )}
          <div className="more-nav-wrap">
            <button
              type="button"
              className={`nav-link more-nav-button ${moreMenuOpen || selectedExtraItem ? "is-open" : ""}`}
              onClick={() => setMoreMenuOpen((open) => !open)}
              aria-expanded={moreMenuOpen}
              aria-haspopup="menu"
            >
              <span className="nav-icon"><NavIcon name="more" /></span>
              <span>More</span>
              <span className="more-nav-chevron" aria-hidden="true">{moreMenuOpen ? "−" : "+"}</span>
            </button>
            {moreMenuOpen && (
              <div className="more-nav-menu" role="menu" aria-label="More workspace modules">
                <p className="more-nav-menu-title">MORE MODULES</p>
                {moreNavItems.map(([id, icon, label]) => (
                  <button
                    type="button"
                    role="menuitem"
                    key={id}
                    className={selectedExtraNav === id ? "selected" : ""}
                    onClick={() => {
                      setSelectedExtraNav(id);
                      setPage(id);
                      setMoreMenuOpen(false);
                      setError("");
                      setMessage("");
                    }}
                  >
                    <span className="nav-icon"><NavIcon name={icon} /></span>
                    <span>{label}</span>
                    {selectedExtraNav === id && <span className="more-nav-check" aria-label="Selected">✓</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        </nav>
        <div className="sidebar-theme-control">
          <span className="sidebar-theme-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5 8.5 8.5 0 1 0 20.5 14.2Z" />
            </svg>
          </span>
          <span className="sidebar-theme-copy">
            <span className="sidebar-theme-caption">APPEARANCE</span>
            <span className="sidebar-theme-label">Dark mode</span>
          </span>
          <button
            type="button"
            className={`mini-theme-toggle ${theme === "dark" ? "is-dark" : ""}`}
            role="switch"
            aria-checked={theme === "dark"}
            aria-label="Toggle dark mode"
            onClick={() => setTheme((current) => current === "light" ? "dark" : "light")}
          >
            <span className="mini-theme-knob" />
          </button>
        </div>
        <div className="sidebar-bottom">
          <div className="avatar">
            {(user.fullName || "U").charAt(0).toUpperCase()}
          </div>
          <div className="user-details">
            <strong>{user.fullName}</strong>
            <p>Business account</p>
          </div>
          <button
            type="button"
            className="logout-button"
            onClick={handleLogout}
            aria-label="Log out"
            title="Log out"
          >
            ↗
          </button>
        </div>
      </aside>

      <nav className="mobile-bottom-nav" aria-label="Mobile primary navigation">
        {mobileNavItems.map(([id, icon, label]) => (
          <button
            type="button"
            key={id}
            className={page === id ? "active" : ""}
            aria-current={page === id ? "page" : undefined}
            onClick={() => {
              setPage(id);
              setMoreMenuOpen(false);
              setMobileMenuOpen(false);
              setError("");
              setMessage("");
            }}
          >
            <span className="nav-icon"><NavIcon name={icon} /></span>
            <span>{label}</span>
          </button>
        ))}
        <button type="button" className={`mobile-notification-nav ${notificationsOpen ? "active" : ""}`} onClick={() => setNotificationsOpen((open) => !open)} aria-label={`${unreadNotifications.length} unread notifications`} aria-expanded={notificationsOpen}>
          <span className="nav-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></svg></span>
          <span>Alerts</span>
          {unreadNotifications.length > 0 && <span className="mobile-notification-count">{Math.min(unreadNotifications.length, 9)}</span>}
        </button>
        <button
          type="button"
          className={`mobile-bottom-more ${moreMenuOpen || moreNavItems.some(([id]) => id === page) ? "active" : ""}`}
          aria-expanded={moreMenuOpen}
          aria-haspopup="menu"
          onClick={() => setMoreMenuOpen((open) => !open)}
        >
          <span className="nav-icon"><NavIcon name="more" /></span>
          <span>More</span>
        </button>
      </nav>
      {notificationsOpen && <section className="mobile-notification-popover" role="dialog" aria-label="Business insight notifications"><div className="notification-popover-heading"><div><strong>Notifications</strong><span>{unreadNotifications.length} unread</span></div><button type="button" onClick={() => setNotificationsOpen(false)} aria-label="Close notifications">×</button></div><div className="notification-feed">{insightAlerts.length ? insightAlerts.map((item) => <button type="button" className={`notification-item ${readNotificationIds.includes(item.id) ? "is-read" : ""}`} key={item.id} onClick={() => markNotificationRead(item)}><span className="notification-item-dot" aria-hidden="true"/><span className="notification-item-copy"><strong>{item.title}</strong><small>{item.detail}</small><time>{dateTimeLabel(item.timestamp)}</time></span></button>) : <p className="notification-empty">You’re all caught up. New inventory and performance alerts will appear here.</p>}</div><div className="notification-popover-footer"><button type="button" onClick={markAllNotificationsRead} disabled={!unreadNotifications.length}>Mark all read</button></div></section>}
      {moreMenuOpen && (
        <div className="mobile-bottom-more-menu" role="menu" aria-label="More workspace modules">
          <p className="mobile-bottom-more-menu-title">MORE</p>
          {moreNavItems.map(([id, icon, label]) => (
            <button
              type="button"
              role="menuitem"
              key={id}
              className={page === id ? "active" : ""}
              onClick={() => {
                setSelectedExtraNav(id);
                setPage(id);
                setMoreMenuOpen(false);
                setMobileMenuOpen(false);
                setError("");
                setMessage("");
              }}
            >
              <span className="nav-icon"><NavIcon name={icon} /></span>
              <span>{label}</span>
            </button>
          ))}
        </div>
      )}

      <main className="main-content">
        <header className="topbar">
          <div className="topbar-search-wrap">
            <span className="topbar-search-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.2 4.2"/></svg>
            </span>
            <input
              className="topbar-search"
              type="search"
              placeholder="Search anything..."
              value={dashboardSearch}
              onChange={(event) => setDashboardSearch(event.target.value)}
              aria-label="Search dashboard products and records"
            />
          </div>
          <div className="topbar-actions">
            <button
              type="button"
              className="mobile-menu-button"
              onClick={() => setMobileMenuOpen((open) => !open)}
              aria-expanded={mobileMenuOpen}
              aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
            >
              <span className="mobile-menu-lines" aria-hidden="true"><i></i><i></i><i></i></span>
              <span>Menu</span>
            </button>
            <button type="button" className="notification-button" onClick={() => setNotificationsOpen((open) => !open)} aria-label={`${unreadNotifications.length} unread notifications`} aria-expanded={notificationsOpen} aria-haspopup="dialog" title="Notifications">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>
              {unreadNotifications.length > 0 && <span className="notification-count">{Math.min(unreadNotifications.length, 9)}</span>}
            </button>
            <div className="account-tooltip-wrap"><button type="button" className="topbar-avatar" onClick={() => setPage("profile")} aria-label="Open business profile">{(user.fullName || "U").trim().charAt(0).toUpperCase()}</button><span className="account-tooltip" role="tooltip">Account</span></div>
            <button type="button" className="topbar-refresh" onClick={() => loadBusinessData(user.id)} disabled={loading} title="Refresh business data" aria-label="Refresh business data">{loading ? "…" : "↻"}</button>
          </div>
          {notificationsOpen && <section className="notification-popover" role="dialog" aria-label="Business insight notifications"><div className="notification-popover-heading"><div><strong>Notifications</strong><span>{unreadNotifications.length} unread</span></div><button type="button" onClick={() => setNotificationsOpen(false)} aria-label="Close notifications">×</button></div><div className="notification-feed">{insightAlerts.length ? insightAlerts.map((item) => <button type="button" className={`notification-item ${readNotificationIds.includes(item.id) ? "is-read" : ""}`} key={item.id} onClick={() => markNotificationRead(item)}><span className="notification-item-dot" aria-hidden="true"/><span className="notification-item-copy"><strong>{item.title}</strong><small>{item.detail}</small><time>{dateTimeLabel(item.timestamp)}</time></span></button>) : <p className="notification-empty">You’re all caught up. New inventory and performance alerts will appear here.</p>}</div><div className="notification-popover-footer"><button type="button" onClick={markAllNotificationsRead} disabled={!unreadNotifications.length}>Mark all read</button></div></section>}
        </header>

        {mobileMenuOpen && (
          <div className="mobile-menu-panel" role="dialog" aria-label="Workspace menu">
            <div className="mobile-menu-panel-heading"><span>WORKSPACE</span><button type="button" onClick={() => setMobileMenuOpen(false)} aria-label="Close menu">×</button></div>
            {allNavItems.slice(3).map(([id, icon, label]) => (
              <button type="button" key={id} className={page === id ? "active" : ""} onClick={() => { if (moreNavItems.some(([extraId]) => extraId === id)) setSelectedExtraNav(id); setPage(id); setMobileMenuOpen(false); setError(""); setMessage(""); }}>
                <span className="nav-icon"><NavIcon name={icon} /></span><span>{label}</span>
                {!["reports", "insights", "ai-workspace", "profile", "services", "service-records", "transactions"].includes(id) && <small>Preview</small>}
              </button>
            ))}
            <div className="mobile-menu-account"><span>{user.fullName}</span><button type="button" onClick={handleLogout}>Log out</button></div>
          </div>
        )}

        {error && (
          <div className="notice error-notice" role="alert">
            <img
              className="notice-logo"
              src={theme === "dark" ? darkLogo : lightLogo}
              alt=""
              draggable="false"
            />
            <span className="notice-message">{error}</span>
          </div>
        )}

        {message && (
          <div className="notice success-notice" role="status">
            <img
              className="notice-logo"
              src={theme === "dark" ? darkLogo : lightLogo}
              alt=""
              draggable="false"
            />
            <span className="notice-message">{message}</span>
          </div>
        )}

        {page !== "dashboard" && (
          <button
            type="button"
            className="mobile-back-home"
            onClick={() => {
              setPage("dashboard");
              setSelectedExtraNav(null);
              setMoreMenuOpen(false);
              setMobileMenuOpen(false);
              setError("");
              setMessage("");
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m15 18-6-6 6-6M9 12h12" />
            </svg>
            <span>Back to Home</span>
          </button>
        )}

        {page === "ai-workspace" && (
          <div className="ai-workspace-page">
            <section className="ai-workspace-hero">
              <div><p className="eyebrow light">MARGINTRIX INTELLIGENCE</p><h1>Business Intelligence Workspace</h1><p>One place for business questions, performance analysis, operational signals and decision support.</p></div>
              <span className="ai-orbit-mark" aria-hidden="true">✦</span>
            </section>
            <div className="ai-workspace-grid">
              <section className="panel ai-chat-panel">
                <div className="section-heading"><div><h2>Ask your business assistant</h2><p>Explore your recorded business data in plain language</p></div><span className="ai-status-pill">Live · Secure gateway</span></div>
                {aiHistory.length === 0 ? (
                  <div className="ai-chat-empty"><span className="ai-chat-symbol">✦</span><h3>Turn your records into the next best decision.</h3><p>Ask for a diagnosis, market-resource analysis, or a scenario-based forecast for your business.</p><div className="ai-suggestion-list"><button type="button" onClick={() => submitAI("Diagnose this month's performance and tell me the three most important decisions to make next.")}>Make my next decisions</button><button type="button" onClick={() => submitAI("Analyse market demand, selling prices and stock signals from my business records, then recommend what I should change.")}>Analyse my market resources</button><button type="button" onClick={() => submitAI("Predict the next 30 days for my business using my records and current market context. Show best, base and worst-case scenarios.")}>Predict next 30 days</button><button type="button" onClick={() => submitAI("Which stock or service balances need immediate attention, and what should I do today?")}>Prioritize today’s actions</button></div></div>
                ) : (
                  <div className="ai-conversation" aria-live="polite">{aiHistory.map((item) => <article className="ai-conversation-item" key={item.id}><div className="ai-user-question"><span>You</span><p>{item.prompt}</p></div><div className="ai-answer"><span>MarginTrix AI · {item.analysisType === "market" ? "Market-resource analysis" : "Records analysis"}</span><p>{item.answer}</p>{item.sources?.length > 0 && <div className="ai-source-list"><strong>Research sources</strong>{item.sources.map((source) => <a key={source.url} href={source.url} target="_blank" rel="noreferrer">{source.title}</a>)}</div>}</div></article>)}</div>
                )}
                {aiHistory.length > 0 && <div className="ai-followup-actions" aria-label="Suggested follow-up decisions"><button type="button" disabled={aiLoading} onClick={() => submitAI("Turn the answer above into a three-step plan for this week, with exact numbers and priorities.")}>Create this week’s plan</button><button type="button" disabled={aiLoading} onClick={() => submitAI("Predict the next 30 days with best, base and worst-case scenarios, and show the assumptions behind each scenario.")}>Predict next 30 days</button><button type="button" disabled={aiLoading} onClick={() => submitAI("What should I monitor next, and which result would prove that the decision worked?")}>Define success checks</button><button type="button" disabled={aiLoading} onClick={() => setAiHistory([])}>Clear conversation</button></div>}
                {aiLoading && <div className="ai-thinking" role="status">Analysing your business records…</div>}
                <form className="ai-prompt-form" onSubmit={askAI}><input value={aiPrompt} onChange={(event) => setAiPrompt(event.target.value)} placeholder="Ask a question about your business…" aria-label="Ask the business assistant" maxLength={1500} /><button type="submit" disabled={!aiPrompt.trim() || aiLoading}>{aiLoading ? "Thinking..." : "Send question"}</button></form>
                <p className="ai-privacy-note">Your question is authenticated and analysed by the MarginTrix Python AI service using your account records.</p>
              </section>
              <aside className="ai-side-column">
                <section className="panel ai-summary-panel"><h2>Live business snapshot</h2><p>Calculated from the records currently loaded in this workspace</p><div className="ai-snapshot-row"><span>Revenue</span><strong>{money(monthTotals.revenue)}</strong></div><div className="ai-snapshot-row"><span>Expenses</span><strong>{money(monthTotals.expenses)}</strong></div><div className="ai-snapshot-row"><span>Profit / loss</span><strong className={monthTotals.profit < 0 ? "negative" : "positive"}>{money(monthTotals.profit)}</strong></div><div className="ai-snapshot-row"><span>Profit margin</span><strong>{monthTotals.margin.toFixed(1)}%</strong></div></section>
                <section className="panel ai-summary-panel"><h2>Decision capabilities</h2><ul className="ai-capability-list"><li>Prioritized actions from current records</li><li>Expense and margin diagnosis</li><li>Stock and receivables attention list</li><li>Month-over-month comparisons</li><li>Confidence and uncertainty labels</li></ul><span className="ai-coming-label">Live · Records grounded</span></section>
                <section className="panel ai-summary-panel"><h2>Conversation history</h2><p>Questions and answers from this session.</p>{aiHistory.length === 0 ? <div className="ai-history-empty">No questions yet</div> : <div className="ai-history-list">{aiHistory.slice(-5).reverse().map((item) => <button type="button" key={item.id} onClick={() => submitAI(item.prompt)}><strong>{item.prompt}</strong><span>{item.answer.slice(0, 90)}...</span></button>)}</div>}</section>
              </aside>
            </div>
          </div>
        )}

        {page === "dashboard" && (
          <div className="dashboard-reference-layout">
            <section className="welcome dashboard-hero">
              <div className="dashboard-hero-copy">
                <p className="eyebrow light">YOUR BUSINESS AT A GLANCE</p>
                <h2>Welcome back, {user.fullName}</h2>
                <p>
                  <span className="dashboard-hero-business-name">{formatBusinessName(profile.business_name)}</span>
                  <span className="dashboard-hero-description"> · A clearer view of your performance, activity and opportunities.</span>
                </p>
              </div>
              <div className="dashboard-hero-art" aria-hidden="true">
                <svg viewBox="0 0 150 112" fill="none"><path d="M8 96 39 72l25 10 31-38 22 12 25-42" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"/><path d="M119 14h23v23" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"/><rect x="12" y="80" width="15" height="25" rx="4" fill="currentColor" opacity=".32"/><rect x="39" y="68" width="15" height="37" rx="4" fill="currentColor" opacity=".45"/><rect x="66" y="54" width="15" height="51" rx="4" fill="currentColor" opacity=".58"/><rect x="93" y="37" width="15" height="68" rx="4" fill="currentColor" opacity=".72"/></svg>
              </div>
            </section>

            <section className="dashboard-period-row">
              <div><span className="dashboard-section-kicker">PERFORMANCE</span><strong>Business overview</strong></div>
              <label className="dashboard-month-picker" htmlFor="dashboard-month"><span>Period</span><input id="dashboard-month" type="month" value={selectedMonth} onChange={(event) => setSelectedMonth(event.target.value)} /></label>
            </section>

            {monthTotals.revenue === 0 && previousMonthTotals.revenue > 0 && <div className="empty-period-notice" role="status"><span>No sales recorded yet in {new Date(`${selectedMonth}-15T12:00:00`).toLocaleDateString("en-NG", { month: "long", year: "numeric" })}.</span><button type="button" onClick={() => setSelectedMonth(previousMonth)}>View {new Date(`${previousMonth}-15T12:00:00`).toLocaleDateString("en-NG", { month: "long" })} activity <span aria-hidden="true">→</span></button></div>}

            <section className="metrics dashboard-metrics">
              <article className="metric-card dashboard-metric-card metric-primary">
                <div className="metric-card-main"><span className="metric-icon red"><MetricIcon type="revenue" /></span><div className="metric-copy"><span className="metric-label">Monthly revenue</span><h2>{money(monthTotals.revenue)}</h2><p className={`kpi-comparison ${monthTotals.revenue < previousMonthTotals.revenue ? "is-negative" : ""}`}>{comparisonLabel(monthTotals.revenue, previousMonthTotals.revenue)}</p></div></div>
              </article>
              <article className="metric-card dashboard-metric-card">
                <div className="metric-card-main"><span className="metric-icon green"><MetricIcon type="profit" /></span><div className="metric-copy"><span className="metric-label">Net profit / loss</span><h2 className={monthTotals.profit < 0 ? "negative" : ""}>{money(monthTotals.profit)}</h2><p className={`kpi-comparison ${monthTotals.profit < previousMonthTotals.profit ? "is-negative" : ""}`}>{comparisonLabel(monthTotals.profit, previousMonthTotals.profit)}</p></div></div>
              </article>
              <article className="metric-card dashboard-metric-card">
                <div className="metric-card-main"><span className="metric-icon gray"><MetricIcon type="expenses" /></span><div className="metric-copy"><span className="metric-label">Operating expenses</span><h2>{money(monthTotals.expenses)}</h2><p className={`kpi-comparison ${monthTotals.expenses > previousMonthTotals.expenses ? "is-negative" : ""}`}>{comparisonLabel(monthTotals.expenses, previousMonthTotals.expenses)}</p></div></div>
              </article>
              <article className="metric-card dashboard-metric-card">
                <div className="metric-card-main"><span className="metric-icon green"><MetricIcon type="margin" /></span><div className="metric-copy"><span className="metric-label">Profit margin</span><h2 className={monthTotals.margin < 0 ? "negative" : ""}>{monthTotals.margin.toFixed(2)}%</h2><p className={`kpi-comparison ${monthTotals.margin < previousMonthTotals.margin ? "is-negative" : ""}`}>{marginComparisonLabel(monthTotals.margin, previousMonthTotals.margin)}</p></div></div>
              </article>
            </section>

            <section className="dashboard-quick-actions" aria-label="Quick actions">
              <button type="button" onClick={() => setPage(showProductFeatures ? "sales" : "service-records")}><span className="quick-action-icon"><QuickActionIcon type="sale" /></span><strong>{showProductFeatures ? "Record sale" : "Record service"}</strong></button>
              <button type="button" onClick={() => setPage(showProductFeatures ? "inventory" : "services")}><span className="quick-action-icon"><QuickActionIcon type="product" /></span><strong>{showProductFeatures ? "Add product" : "Add service"}</strong></button>
              <button type="button" onClick={() => setPage("transactions")}><span className="quick-action-icon"><QuickActionIcon type="expense" /></span><strong>Record expense</strong></button>
              <button type="button" onClick={() => setPage("insights")}><span className="quick-action-icon"><QuickActionIcon type="insights" /></span><strong>Business insights</strong></button>
            </section>

            <section className="dashboard-main-grid">
              <article className="panel dashboard-performance-panel">
                <div className="section-heading">
                  <div><h2>Business performance</h2><p>Revenue trends from your saved business records</p></div>
                  <button type="button" className="text-button" onClick={() => setPage("reports")}>View reports <span aria-hidden="true">→</span></button>
                </div>
                <div className="dashboard-chart-summary">
                  <div><span>Revenue this month</span><strong>{money(monthTotals.revenue)}</strong></div>
                  <div><span>Profit margin</span><strong>{monthTotals.margin.toFixed(1)}%</strong></div>
                </div>
                <LineChart transactions={transactions} month={selectedMonth} range={dashboardChartRange} onRangeChange={setDashboardChartRange} />
                <div className="dashboard-chart-footer"><span>Cost of goods sold <strong>{money(monthTotals.costOfGoodsSold)}</strong></span><span>Gross profit <strong>{money(monthTotals.grossProfit)}</strong></span></div>
              </article>

              <article className="panel dashboard-market-panel">
                <div className="section-heading">
                  <div><h2>{showProductFeatures ? "Top products" : "Top services"}</h2><p>{showProductFeatures ? "Your products and sales performance" : "Your active services and pricing"}</p></div>
                  <button type="button" className="text-button" onClick={() => setPage(showProductFeatures ? "inventory" : "services")}>View all <span aria-hidden="true">→</span></button>
                </div>
                {showProductFeatures ? (
                  dashboardProducts.filter((item) => item.product_name.toLowerCase().includes(dashboardSearch.trim().toLowerCase())).length ? (
                    <div className="market-product-list">
                      {dashboardProducts.filter((item) => item.product_name.toLowerCase().includes(dashboardSearch.trim().toLowerCase())).slice(0, 3).map((item) => (
                        <button type="button" className="market-product-row" key={item.id} onClick={() => setPage("inventory")}>
                          <ProductPlaceholderIcon />
                          <span className="market-product-copy"><strong>{formatProductLabel(item.product_name)}</strong><small>{item.unitsSold} units sold</small></span>
                          <span className="market-product-value"><strong>{money(item.salesRevenue)}</strong><small>{item.quantity} in stock</small></span>
                        </button>
                      ))}
                    </div>
                  ) : <EmptyState text={dashboardSearch ? "No matching products found." : "Your products will appear here after you add them to inventory."} />
                ) : (
                  serviceCatalog.filter((item) => item.name.toLowerCase().includes(dashboardSearch.trim().toLowerCase())).length ? (
                    <div className="market-product-list">
                      {serviceCatalog.filter((item) => item.name.toLowerCase().includes(dashboardSearch.trim().toLowerCase())).slice(0, 3).map((item) => (
                        <button type="button" className="market-product-row" key={item.id} onClick={() => setPage("services")}>
                          <ProductPlaceholderIcon />
                          <span className="market-product-copy"><strong>{item.name}</strong><small>Active service</small></span>
                          <span className="market-product-value"><strong>{money(item.standard_price)}</strong><small>Standard price</small></span>
                        </button>
                      ))}
                    </div>
                  ) : <EmptyState text="Your active services will appear here after you create a service catalogue." />
                )}
              </article>
            </section>

            <section className="dashboard-lower-grid">
              <article className="panel dashboard-activity-panel">
                <div className="section-heading"><div><h2>Recent activity</h2><p>Latest business transactions</p></div><button type="button" className="text-button" onClick={() => setPage("transactions")}>View all <span aria-hidden="true">→</span></button></div>
                {dashboardActivity.length ? (
                  <div className="dashboard-activity-list">
                    {dashboardActivity.map((item) => (
                      <div className="dashboard-activity-row" key={item.id}>
                        <ActivityIcon type={item.kind} title={item.title} />
                        <span className="dashboard-activity-copy"><strong>{item.title}</strong><small>{dateTimeLabel(item.timestamp || item.date)}</small></span>
                        <strong className={`dashboard-activity-amount ${item.kind === "expense" ? "is-expense" : "is-income"}`}>{item.kind === "expense" ? "−" : "+"}{money(item.amount)}</strong>
                      </div>
                    ))}
                  </div>
                ) : <EmptyState text="Your recent sales and transactions will appear here as you use MarginTrix." />}
              </article>

              <article className="dashboard-business-promo">
                <div className="dashboard-promo-copy"><span className="dashboard-promo-kicker">MARGINTRIX INTELLIGENCE</span><h2>Understand the numbers. Move the business forward.</h2><p>Explore trends, spot low-stock items and get clearer explanations from your business records.</p><button type="button" onClick={() => setPage("insights")}>Explore business insights <span aria-hidden="true">→</span></button></div>
                <div className="dashboard-promo-art" aria-hidden="true"><span>↗</span><i /><i /><i /><i /></div>
              </article>
            </section>

            <section className="dashboard-extra-metrics">
              {showProductFeatures && <><div><span>Inventory items</span><strong>{inventory.length}</strong></div><div><span>Stock value</span><strong>{money(inventoryValue)}</strong></div><div><span>Low-stock alerts</span><strong>{lowStockItems.length}</strong></div><div><span>Units sold this month</span><strong>{productSalesTotals.salesCount ? monthSales.reduce((sum, sale) => sum + (sale.items || []).reduce((itemSum, item) => itemSum + Number(item.quantity || 0), 0), 0) : 0}</strong></div></>}
              {showServiceFeatures && <><div><span>Active services</span><strong>{serviceCatalog.filter((item) => item.active !== false).length}</strong></div><div><span>Service records</span><strong>{serviceRecords.length}</strong></div><div><span>Outstanding balances</span><strong>{money(serviceRecords.reduce((sum, item) => sum + Math.max(0, Number(item.amount || 0) - Number(item.paid_amount || 0)), 0))}</strong></div><div><span>Transactions this month</span><strong>{monthTransactions.length}</strong></div></>}
            </section>
          </div>
        )}

        {page === "transactions" && (
          <>
            <section className="welcome compact-welcome">
              <div>
                <p className="eyebrow light">DAILY BUSINESS ACTIVITY</p>
                <h2>Every transaction tells a story.</h2>
                <p>Record income and expenses as they happen.</p>
              </div>
            </section>

            <section className="panel">
              <div className="section-heading">
                <div>
                  <h2>Add transaction</h2>
                  <p>Entries are saved to your signed-in account.</p>
                </div>
              </div>

              <form
  className="data-form"
  onSubmit={addTransaction}
>
  <div>
    <label htmlFor="transaction-type">Transaction type</label>
    <select
      id="transaction-type"
      name="transaction_type"
      value={transactionForm.transaction_type}
      onChange={(event) => {
        const transactionType = event.target.value;

        setTransactionForm((previous) => ({
          ...previous,
          transaction_type: transactionType,
          category: transactionType === "income" ? "Sales" : "General",
        }));
      }}
    >
      <option value="income">Income / Sale</option>
      <option value="expense">Expense</option>
    </select>
  </div>

  <div>
    <label htmlFor="transaction-description">Description</label>
    <input
      id="transaction-description"
      name="description"
      type="text"
      value={transactionForm.description}
      onChange={(event) =>
        setTransactionForm((previous) => ({
          ...previous,
          description: event.target.value,
        }))
      }
      maxLength={200}
      placeholder="e.g. Customer payment"
      autoComplete="off"
      required
    />
  </div>

  <div>
    <label htmlFor="transaction-amount">Amount (₦)</label>
    <input
      id="transaction-amount"
      name="amount"
      type="number"
      min="0.01"
      step="0.01"
      value={transactionForm.amount}
      onChange={(event) =>
        setTransactionForm((previous) => ({
          ...previous,
          amount: event.target.value,
        }))
      }
      placeholder="Enter amount"
      required
    />
  </div>

  <div>
    <label htmlFor="transaction-category">Category</label>
    <input
      id="transaction-category"
      name="category"
      type="text"
      value={transactionForm.category}
      onChange={(event) =>
        setTransactionForm((previous) => ({
          ...previous,
          category: event.target.value,
        }))
      }
      maxLength={80}
      placeholder="Sales, transport, rent..."
    />
  </div>

  <div>
    <label htmlFor="transaction-date">Transaction date</label>
    <input
      id="transaction-date"
      name="transaction_date"
      type="date"
      value={transactionForm.transaction_date}
      onChange={(event) =>
        setTransactionForm((previous) => ({
          ...previous,
          transaction_date: event.target.value,
        }))
      }
      required
    />
  </div>

  <div className="form-action">
    <button
      type="submit"
      className="primary-button"
      disabled={saving}
    >
      {saving ? "Saving..." : "Save transaction"}
    </button>
  </div>
</form>
            </section>

            <section className="panel">
              <div className="section-heading">
                <div>
                  <h2>Transaction ledger</h2>
                  <p>Filter your saved activity by week or month.</p>
                </div>
                <div className="period-switch">
                  <button
                    type="button"
                    className={period === "week" ? "selected" : ""}
                    onClick={() => setPeriod("week")}
                  >
                    This week
                  </button>
                  <button
                    type="button"
                    className={period === "month" ? "selected" : ""}
                    onClick={() => setPeriod("month")}
                  >
                    Selected month
                  </button>
                </div>
              </div>

              {period === "month" && (
                <div className="inline-filter">
                  <label htmlFor="transactions-month">Month</label>
                  <input
                    id="transactions-month"
                    type="month"
                    value={selectedMonth}
                    onChange={(event) => setSelectedMonth(event.target.value)}
                  />
                </div>
              )}

              <div className="metrics mini-metrics">
                <article className="metric-card">
                  <span>Income</span>
                  <h3>{money(visibleTotals.revenue)}</h3>
                </article>
                <article className="metric-card">
                  <span>Expenses</span>
                  <h3>{money(visibleTotals.expenses)}</h3>
                </article>
                <article className="metric-card">
                  <span>Net result</span>
                  <h3 className={visibleTotals.profit < 0 ? "negative" : ""}>
                    {money(visibleTotals.profit)}
                  </h3>
                </article>
              </div>

              <TransactionTable
                items={visibleTransactions}
                onDelete={deleteTransaction}
              />
            </section>
          </>
        )}

        {showProductFeatures && page === "sales" && (
          <>
            <style>{`
              .mm-sales-layout{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(calc(280 * var(--fluid-size-unit)),.8fr);gap:calc(20 * var(--fluid-size-unit));align-items:start}
              .mm-sales-list{display:grid;gap:calc(12 * var(--fluid-size-unit))}
              .mm-sales-product{display:flex;justify-content:space-between;align-items:center;gap:calc(16 * var(--fluid-size-unit));padding:calc(15 * var(--fluid-size-unit));border:calc(1 * var(--fluid-size-unit)) solid var(--line);border-radius:calc(11 * var(--fluid-size-unit));background:#fff}
              .mm-sales-product h3{margin:0;color:var(--ink);font-size:calc(13 * var(--fluid-size-unit));overflow-wrap:anywhere}
              .mm-sales-product p{margin:calc(6 * var(--fluid-size-unit)) 0;color:var(--red);font-size:calc(12 * var(--fluid-size-unit));font-weight:700}
              .mm-sales-product small{color:var(--muted);font-size:calc(11 * var(--fluid-size-unit))}
              .mm-sales-qty{flex:0 0 calc(100 * var(--fluid-size-unit))}.mm-sales-qty label{display:block;margin-bottom:calc(6 * var(--fluid-size-unit));font-size:calc(11 * var(--fluid-size-unit));font-weight:700;color:#364258}
              .mm-sales-qty input{padding:calc(9 * var(--fluid-size-unit))}
              .mm-sales-summary{position:sticky;top:calc(18 * var(--fluid-size-unit))}
              .mm-sales-cart-row{display:flex;justify-content:space-between;gap:calc(12 * var(--fluid-size-unit));padding:calc(12 * var(--fluid-size-unit)) 0;border-bottom:calc(1 * var(--fluid-size-unit)) solid var(--line);font-size:calc(12 * var(--fluid-size-unit))}
              .mm-sales-cart-row span{color:var(--muted)}
              .mm-sales-total{display:flex;justify-content:space-between;align-items:center;gap:calc(12 * var(--fluid-size-unit));padding:calc(20 * var(--fluid-size-unit)) 0;font-weight:700}
              .mm-sales-total strong{color:var(--red);font-size:calc(23 * var(--fluid-size-unit));overflow-wrap:anywhere}
              .mm-sales-summary textarea{margin-top:calc(8 * var(--fluid-size-unit));resize:vertical}
              .mm-sales-checkout{width:100%}.mm-sales-help{font-size:calc(10 * var(--fluid-size-unit));line-height:1.6;color:var(--muted);text-align:center;margin:calc(12 * var(--fluid-size-unit)) 0 0}
              .mm-receipts-panel{margin-top:calc(22 * var(--fluid-size-unit))}.mm-receipts-list{display:grid;gap:calc(14 * var(--fluid-size-unit))}.mm-receipt-card{border:calc(1 * var(--fluid-size-unit)) solid var(--line);border-radius:calc(16 * var(--fluid-size-unit));padding:calc(17 * var(--fluid-size-unit));background:var(--panel-bg,#fff);transition:border-color .2s,box-shadow .2s}.mm-receipt-card.is-selected{border-color:var(--red);box-shadow:0 calc(14 * var(--fluid-size-unit)) calc(36 * var(--fluid-size-unit)) rgba(123,12,39,.10)}.mm-receipt-summary{display:flex;justify-content:space-between;align-items:center;gap:calc(16 * var(--fluid-size-unit))}.mm-receipt-main{display:grid;gap:calc(6 * var(--fluid-size-unit));min-width:0}.mm-receipt-main strong{color:var(--ink);overflow-wrap:anywhere;letter-spacing:.02em}.mm-receipt-main span,.mm-receipt-main small{font-size:calc(12 * var(--fluid-size-unit));color:var(--muted)}.mm-receipt-total{display:grid;justify-items:end;gap:calc(8 * var(--fluid-size-unit));flex-shrink:0}.mm-receipt-total>strong{font-size:calc(18 * var(--fluid-size-unit));color:var(--red);font-variant-numeric:tabular-nums}.mm-receipt-detail{position:relative;overflow:hidden;margin-top:calc(20 * var(--fluid-size-unit));border:calc(1 * var(--fluid-size-unit)) solid #e9dfe2;border-radius:calc(20 * var(--fluid-size-unit));background:#fff;color:#20212a;box-shadow:0 calc(24 * var(--fluid-size-unit)) calc(60 * var(--fluid-size-unit)) rgba(45,10,21,.13)}.mm-receipt-detail:before{content:"";display:block;height:calc(7 * var(--fluid-size-unit));background:linear-gradient(90deg,#780b28 0%,#a80f36 52%,#d42b50 100%)}.mm-receipt-brandbar{display:flex;justify-content:space-between;align-items:center;gap:calc(18 * var(--fluid-size-unit));padding:calc(25 * var(--fluid-size-unit)) calc(28 * var(--fluid-size-unit)) calc(20 * var(--fluid-size-unit));background:#fff}.mm-receipt-brand{display:flex;align-items:center;gap:calc(12 * var(--fluid-size-unit));min-width:0}.mm-receipt-logo{display:grid;place-items:center;width:calc(54 * var(--fluid-size-unit));height:calc(54 * var(--fluid-size-unit));flex:0 0 calc(54 * var(--fluid-size-unit));border-radius:calc(15 * var(--fluid-size-unit));background:linear-gradient(145deg,#fff 0%,#fff5f7 100%);border:calc(1 * var(--fluid-size-unit)) solid #f0d5dd;box-shadow:0 calc(7 * var(--fluid-size-unit)) calc(18 * var(--fluid-size-unit)) rgba(126,8,41,.12);padding:calc(5 * var(--fluid-size-unit))}.mm-receipt-logo svg{display:block;width:100%;height:100%}.mm-receipt-brandcopy{display:grid;gap:calc(3 * var(--fluid-size-unit))}.mm-receipt-brandcopy strong{font-size:calc(20 * var(--fluid-size-unit));letter-spacing:-.055em;color:#8d0d31;font-weight:900}.mm-receipt-brandcopy span{font-size:calc(8 * var(--fluid-size-unit));letter-spacing:.15em;font-weight:800;color:#6f2439}.mm-receipt-status{padding:calc(8 * var(--fluid-size-unit)) calc(11 * var(--fluid-size-unit));border:calc(1 * var(--fluid-size-unit)) solid #e9c8d2;border-radius:calc(999 * var(--fluid-size-unit));background:#fff5f7;color:#8d0d31;font-size:calc(9 * var(--fluid-size-unit));letter-spacing:.12em;font-weight:900;text-transform:uppercase;white-space:nowrap}.mm-receipt-hero{padding:calc(26 * var(--fluid-size-unit)) calc(28 * var(--fluid-size-unit)) calc(28 * var(--fluid-size-unit));background:linear-gradient(125deg,#850b2c 0%,#a80f36 58%,#c51e46 100%);color:#fff;position:relative;isolation:isolate}.mm-receipt-hero:after{content:"";position:absolute;z-index:-1;right:calc(24 * var(--fluid-size-unit));top:calc(16 * var(--fluid-size-unit));width:calc(130 * var(--fluid-size-unit));height:calc(130 * var(--fluid-size-unit));border:calc(1 * var(--fluid-size-unit)) solid rgba(255,255,255,.13);border-radius:50%;box-shadow:0 0 0 calc(17 * var(--fluid-size-unit)) rgba(255,255,255,.035),0 0 0 calc(34 * var(--fluid-size-unit)) rgba(255,255,255,.025)}.mm-receipt-kicker{margin:0 0 calc(10 * var(--fluid-size-unit));color:#ffe1e8;font-size:calc(10 * var(--fluid-size-unit));font-weight:800;letter-spacing:.2em;text-transform:uppercase}.mm-receipt-hero h3{margin:0;color:#fff;font-size:clamp(calc(20 * var(--fluid-size-unit)),3vw,calc(28 * var(--fluid-size-unit)));letter-spacing:-.045em;overflow-wrap:anywhere}.mm-receipt-hero-total{display:block;margin-top:calc(20 * var(--fluid-size-unit));color:#fff;font-size:clamp(calc(30 * var(--fluid-size-unit)),5vw,calc(42 * var(--fluid-size-unit)));font-weight:850;letter-spacing:-.055em;line-height:1.1;font-variant-numeric:tabular-nums}.mm-receipt-hero-label{display:block;margin-top:calc(7 * var(--fluid-size-unit));color:#ffe1e8;font-size:calc(10 * var(--fluid-size-unit));letter-spacing:.13em;text-transform:uppercase}.mm-receipt-facts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:calc(12 * var(--fluid-size-unit));padding:calc(20 * var(--fluid-size-unit)) calc(28 * var(--fluid-size-unit));border-bottom:calc(1 * var(--fluid-size-unit)) solid #eee6e8;background:#fff}.mm-receipt-fact{display:grid;gap:calc(6 * var(--fluid-size-unit));min-width:0}.mm-receipt-fact span{font-size:calc(9 * var(--fluid-size-unit));letter-spacing:.12em;text-transform:uppercase;color:#88747c;font-weight:800}.mm-receipt-fact strong{font-size:calc(12 * var(--fluid-size-unit));line-height:1.45;color:#2b2025;overflow-wrap:anywhere}.mm-receipt-items{padding:calc(23 * var(--fluid-size-unit)) calc(28 * var(--fluid-size-unit)) calc(8 * var(--fluid-size-unit));background:#fff}.mm-receipt-section-title{display:flex;justify-content:space-between;align-items:center;gap:calc(12 * var(--fluid-size-unit));margin-bottom:calc(13 * var(--fluid-size-unit))}.mm-receipt-section-title strong{font-size:calc(12 * var(--fluid-size-unit));letter-spacing:.08em;text-transform:uppercase;color:#301a23}.mm-receipt-section-title span{font-size:calc(10 * var(--fluid-size-unit));color:#88747c}.mm-receipt-table-wrap{width:100%;overflow-x:auto}.mm-receipt-table{width:100%;border-collapse:collapse;font-size:calc(12 * var(--fluid-size-unit))}.mm-receipt-table th,.mm-receipt-table td;text-align:left;padding:calc(13 * var(--fluid-size-unit)) calc(9 * var(--fluid-size-unit));border-bottom:calc(1 * var(--fluid-size-unit)) solid #f0e8eb;white-space:nowrap}.mm-receipt-table th{background:#fbf7f8;color:#886b76;font-size:calc(9 * var(--fluid-size-unit));text-transform:uppercase;letter-spacing:.08em}.mm-receipt-table td{color:#3d3036}.mm-receipt-table td:first-child{font-weight:700;color:#271b21;white-space:normal;min-width:calc(130 * var(--fluid-size-unit))}.mm-receipt-table td:last-child{font-weight:800;color:#26151c;text-align:right}.mm-receipt-table th:last-child{text-align:right}.mm-receipt-table tfoot th{background:#fff;text-align:right;color:#6c535d;border-bottom:0;padding-top:calc(16 * var(--fluid-size-unit))}.mm-receipt-table tfoot th:last-child{color:#8d0d31;font-size:calc(14 * var(--fluid-size-unit))}.mm-receipt-bottom{display:grid;grid-template-columns:minmax(0,1fr) minmax(calc(180 * var(--fluid-size-unit)),.7fr);gap:calc(24 * var(--fluid-size-unit));align-items:start;padding:calc(18 * var(--fluid-size-unit)) calc(28 * var(--fluid-size-unit)) calc(25 * var(--fluid-size-unit));background:#fff}.mm-receipt-note-label{font-size:calc(9 * var(--fluid-size-unit));letter-spacing:.14em;text-transform:uppercase;font-weight:900;color:#8d0d31}.mm-receipt-notes{margin:calc(8 * var(--fluid-size-unit)) 0 0;font-size:calc(12 * var(--fluid-size-unit));line-height:1.6;color:#5e4c54;overflow-wrap:anywhere}.mm-receipt-totals{border-top:calc(1 * var(--fluid-size-unit)) dashed #d9c8cf;padding-top:calc(12 * var(--fluid-size-unit));display:grid;gap:calc(9 * var(--fluid-size-unit))}.mm-receipt-total-row{display:flex;justify-content:space-between;gap:calc(12 * var(--fluid-size-unit));font-size:calc(11 * var(--fluid-size-unit));color:#765f68}.mm-receipt-total-row strong{color:#2b2025;font-variant-numeric:tabular-nums}.mm-receipt-total-row.grand{margin-top:calc(4 * var(--fluid-size-unit));padding-top:calc(12 * var(--fluid-size-unit));border-top:calc(1 * var(--fluid-size-unit)) solid #e8dce1;font-size:calc(12 * var(--fluid-size-unit));font-weight:900;color:#2b2025}.mm-receipt-total-row.grand strong{font-size:calc(19 * var(--fluid-size-unit));color:#8d0d31}              .mm-receipt-footer{display:flex;justify-content:space-between;align-items:center;gap:calc(12 * var(--fluid-size-unit));padding:calc(15 * var(--fluid-size-unit)) calc(28 * var(--fluid-size-unit));background:#f8f2f4;border-top:calc(1 * var(--fluid-size-unit)) solid #eddee4}.mm-receipt-footer span{font-size:calc(8 * var(--fluid-size-unit));line-height:1.6;color:#7e6972;font-weight:800;letter-spacing:.11em;text-transform:uppercase}.mm-receipt-footer strong{font-size:calc(8 * var(--fluid-size-unit));letter-spacing:.12em;color:#8d0d31;white-space:nowrap;font-weight:900;text-transform:uppercase}.mm-receipt-actions{display:flex;gap:calc(10 * var(--fluid-size-unit));flex-wrap:wrap;padding:0 calc(28 * var(--fluid-size-unit)) calc(24 * var(--fluid-size-unit));background:#fff}.mm-receipt-actions button{margin:0}.mm-receipt-footnote{font-size:calc(11 * var(--fluid-size-unit));line-height:1.5;color:#7e6972;margin:calc(10 * var(--fluid-size-unit)) calc(28 * var(--fluid-size-unit)) calc(18 * var(--fluid-size-unit))}
              @media(max-width:560px){.mm-receipt-brandbar,.mm-receipt-hero,.mm-receipt-facts,.mm-receipt-items,.mm-receipt-bottom{padding-left:calc(17 * var(--fluid-size-unit));padding-right:calc(17 * var(--fluid-size-unit))}.mm-receipt-brandcopy strong{font-size:calc(15 * var(--fluid-size-unit))}.mm-receipt-logo{width:calc(44 * var(--fluid-size-unit));height:calc(44 * var(--fluid-size-unit));flex-basis:calc(44 * var(--fluid-size-unit))}.mm-receipt-facts{grid-template-columns:1fr 1fr}.mm-receipt-bottom{grid-template-columns:1fr;gap:calc(18 * var(--fluid-size-unit))}.mm-receipt-footer{padding-left:calc(17 * var(--fluid-size-unit));padding-right:calc(17 * var(--fluid-size-unit))}.mm-receipt-actions{padding-left:calc(17 * var(--fluid-size-unit));padding-right:calc(17 * var(--fluid-size-unit))}.mm-receipt-footnote{margin-left:calc(17 * var(--fluid-size-unit));margin-right:calc(17 * var(--fluid-size-unit))}.mm-receipt-table th,.mm-receipt-table td{padding:calc(11 * var(--fluid-size-unit)) calc(7 * var(--fluid-size-unit))}}
              @media print{body *{visibility:hidden!important}.mm-receipt-detail,.mm-receipt-detail *{visibility:visible!important}.mm-receipt-detail{position:absolute;left:0;top:0;width:100%;margin:0;border:0;border-radius:0;box-shadow:none;background:#fff!important;color:#111!important;print-color-adjust:exact;-webkit-print-color-adjust:exact}.mm-receipt-detail button{display:none!important}.mm-receipt-actions{display:none!important}.mm-receipt-table th,.mm-receipt-table td{print-color-adjust:exact;-webkit-print-color-adjust:exact}.mm-receipt-card{border:0!important;padding:0!important}.mm-receipt-detail:before{height:calc(6 * var(--fluid-size-unit))}}
              .theme-dark .mm-sales-product{background:#a30b32;border-color:#c23a5b}.theme-dark .mm-sales-product h3,.theme-dark .mm-sales-qty label{color:#fff}.theme-dark .mm-sales-product p,.theme-dark .mm-sales-total strong{color:#fff}.theme-dark .mm-sales-cart-row{border-color:#c23a5b}.theme-dark .mm-sales-cart-row strong{color:#fff}.theme-dark .mm-sales-cart-row span,.theme-dark .mm-sales-help{color:#f4cbd3}
              @media(max-width:900px){.mm-sales-layout{grid-template-columns:1fr}.mm-sales-summary{position:static}}
              @media(max-width:480px){.mm-sales-product{align-items:flex-start;padding:calc(12 * var(--fluid-size-unit));gap:calc(10 * var(--fluid-size-unit))}.mm-sales-qty{flex-basis:calc(82 * var(--fluid-size-unit))}}
            `}</style>

            <section className="welcome compact-welcome">
              <div>
                <p className="eyebrow light">SALES MANAGEMENT</p>
                <h2>Turn your inventory into sales.</h2>
                <p>Select products, confirm quantities, and review the total before checkout.</p>
              </div>
              <div className="welcome-icon">₦</div>
            </section>

            <div className="mm-sales-layout">
              <section className="panel">
                <div className="section-heading">
                  <div><h2>Available products</h2><p>Only products with stock can be selected.</p></div>
                  <span className="panel-tag">{inventory.filter((item) => Number(item.quantity) > 0).length} AVAILABLE</span>
                </div>

                {inventory.filter((item) => Number(item.quantity) > 0).length === 0 ? (
                  <EmptyState text="No products are in stock. Add a product or update stock in Inventory first." />
                ) : (
                  <div className="mm-sales-list">
                    {inventory.filter((item) => Number(item.quantity) > 0).map((item) => (
                      <article className="mm-sales-product" key={item.id}>
                        <div>
                          <h3>{item.product_name}</h3>
                          <p>{money(item.selling_price)} per unit</p>
                          <small>{item.quantity} in stock</small>
                        </div>
                        <div className="mm-sales-qty">
                          <label htmlFor={`sale-qty-${item.id}`}>Quantity</label>
                          <input
                            id={`sale-qty-${item.id}`}
                            type="number"
                            min="0"
                            max={item.quantity}
                            step="1"
                            value={saleQuantities[item.id] ?? 0}
                            onChange={(event) => {
                              const raw = event.target.value;
                              const qty = raw === "" ? "" : Number(raw);
                              setError("");
                              setSaleQuantities((previous) => ({
                                ...previous,
                                [item.id]: qty === "" ? "" : (
                                  Number.isInteger(qty) && qty >= 0 && qty <= Number(item.quantity)
                                    ? qty
                                    : previous[item.id] ?? 0
                                ),
                              }));
                            }}
                          />
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>

              <aside className="panel mm-sales-summary">
                <div className="section-heading"><div><h2>Sale summary</h2><p>Check your items and total.</p></div></div>
                {(() => {
                  const selectedItems = inventory.filter((item) => Number(saleQuantities[item.id] || 0) > 0);
                  const total = selectedItems.reduce((sum, item) => sum + Number(item.selling_price) * Number(saleQuantities[item.id]), 0);
                  return (
                    <>
                      {selectedItems.length === 0 ? (
                        <EmptyState text="Your sale is empty. Choose quantities for the products you are selling." />
                      ) : selectedItems.map((item) => (
                        <div className="mm-sales-cart-row" key={item.id}>
                          <div><strong>{item.product_name}</strong><br /><span>{saleQuantities[item.id]} × {money(item.selling_price)}</span></div>
                          <strong>{money(Number(item.selling_price) * Number(saleQuantities[item.id]))}</strong>
                        </div>
                      ))}
                      <label htmlFor="sale-notes" className="mm-sales-qty-label">Sale notes (optional)</label>
                      <textarea id="sale-notes" rows="3" maxLength="500" placeholder="Add a note about this sale..." value={saleNotes} onChange={(event) => setSaleNotes(event.target.value)} />
                      <div className="mm-sales-total"><span>Total</span><strong>{money(total)}</strong></div>
                      <button type="button" className="primary-button mm-sales-checkout" onClick={completeSale} disabled={checkoutSaving || loading || selectedItems.length === 0}>
                        {checkoutSaving ? "Processing sale..." : "Complete sale"}
                      </button>
                      <p className="mm-sales-help">Stock is changed only by the secure database checkout function. If that function is not installed, checkout will report an error and no stock will be deducted.</p>
                    </>
                  );
                })()}
              </aside>
            </div>

            <section className="panel mm-receipts-panel">
              <div className="section-heading">
                <div>
                  <h2>Sales history & receipts</h2>
                  <p>View the last 100 completed sales, their receipt references, and itemized details.</p>
                </div>
                <button type="button" className="secondary-button" onClick={() => user?.id && loadBusinessData(user.id)} disabled={loading}>
                  {loading ? "Refreshing…" : "Refresh history"}
                </button>
              </div>

              {salesHistory.length === 0 ? (
                <EmptyState text="No sales have been recorded yet. Completed sales will appear here with their receipt details." />
              ) : (
                <div className="mm-receipts-list">
                  {salesHistory.map((sale) => {
                    const isSelected = selectedReceiptId === sale.id;
                    const saleDate = sale.sale_date || sale.created_at;
                    return (
                      <article className={`mm-receipt-card${isSelected ? " is-selected" : ""}`} key={sale.id}>
                        <div className="mm-receipt-summary">
                          <div className="mm-receipt-main">
                            <strong>{sale.receipt_number || "Receipt reference unavailable"}</strong>
                            <span>{saleDate ? new Date(saleDate).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" }) : "Date unavailable"}</span>
                            <small>{sale.items.length} item line{sale.items.length === 1 ? "" : "s"} · {String(sale.status || "completed").replaceAll("_", " ")}</small>
                          </div>
                          <div className="mm-receipt-total">
                            <strong>{money(sale.total ?? sale.subtotal)}</strong>
                            <button type="button" className="secondary-button" onClick={() => setSelectedReceiptId(isSelected ? null : sale.id)} aria-expanded={isSelected}>
                              {isSelected ? "Hide receipt" : "View receipt"}
                            </button>
                          </div>
                        </div>

                        {isSelected && (
                          <div className="mm-receipt-detail">
                            <div className="mm-receipt-brandbar">
                              <div className="mm-receipt-brand">
                                <div className="mm-receipt-logo" aria-label="Margintrix logo" role="img">
                                  <img
                                    src={theme === "dark" ? darkLogo : lightLogo}
                                    alt=""
                                    draggable="false"
                                  />
                                </div>
                                <div className="mm-receipt-brandcopy">
                                  <strong>{profile.business_name || "My Business"}</strong>
                                  <span>BUSINESS  INTELLIGENCE</span>
                                </div>
                              </div>
                              <span className="mm-receipt-status">{String(sale.status || "completed").replaceAll("_", " ")}</span>
                            </div>
                            <div className="mm-receipt-hero">
                              <p className="mm-receipt-kicker">Official sales receipt</p>
                              <h3>{sale.receipt_number || "Receipt reference unavailable"}</h3>
                              <strong className="mm-receipt-hero-total">{money(sale.total ?? sale.subtotal)}</strong>
                              <span className="mm-receipt-hero-label">Total transaction value</span>
                            </div>
                            <div className="mm-receipt-facts">
                              <div className="mm-receipt-fact"><span>Issued on</span><strong>{saleDate ? new Date(saleDate).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" }) : "Date unavailable"}</strong></div>
                              <div className="mm-receipt-fact"><span>Items</span><strong>{sale.items.reduce((sum, item) => sum + Number(item.quantity || 0), 0)} unit{sale.items.reduce((sum, item) => sum + Number(item.quantity || 0), 0) === 1 ? "" : "s"} · {sale.items.length} line{sale.items.length === 1 ? "" : "s"}</strong></div>
                              <div className="mm-receipt-fact"><span>Reference</span><strong>{sale.receipt_number || "—"}</strong></div>
                            </div>
                            <div className="mm-receipt-items">
                              <div className="mm-receipt-section-title"><strong>Purchase breakdown</strong><span>Prices saved at checkout</span></div>
                              <div className="mm-receipt-table-wrap">
                                <table className="mm-receipt-table">
                                  <thead><tr><th>Item description</th><th>Qty</th><th>Unit price</th><th>Amount</th></tr></thead>
                                  <tbody>
                                    {sale.items.map((item) => (
                                      <tr key={item.id}>
                                        <td>{item.product_name_snapshot}</td>
                                        <td>{item.quantity}</td>
                                        <td>{money(item.unit_price_snapshot)}</td>
                                        <td>{money(item.line_total)}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                  <tfoot><tr><th colSpan="3">Subtotal</th><th>{money(sale.subtotal ?? sale.total)}</th></tr></tfoot>
                                </table>
                              </div>
                            </div>
                            <div className="mm-receipt-bottom">
                              <div>
                                {sale.notes ? <><span className="mm-receipt-note-label">Transaction note</span><p className="mm-receipt-notes">{sale.notes}</p></> : <><span className="mm-receipt-note-label">A record you can trust</span><p className="mm-receipt-notes">This receipt preserves the product names, quantities and prices recorded at the time of checkout.</p></>}
                              </div>
                              <div className="mm-receipt-totals">
                                <div className="mm-receipt-total-row"><span>Subtotal</span><strong>{money(sale.subtotal ?? sale.total)}</strong></div>
                                <div className="mm-receipt-total-row grand"><span>Total sale value</span><strong>{money(sale.total ?? sale.subtotal)}</strong></div>
                              </div>
                            </div>
                            <div className="mm-receipt-footer"><span>KEEP THIS REFERENCE FOR ENQUIRIES, REVIEWS, OR AUTHORISED ADJUSTMENTS.<br />GENERATED FROM YOUR MARGINTRIX SALES RECORD.</span><strong>MARGINTRIX • FINANCIAL CLARITY</strong></div>
                            <div className="mm-receipt-actions"><button type="button" className="primary-button" onClick={() => window.print()}>Print premium receipt</button><button type="button" className="secondary-button" onClick={() => { if (navigator.clipboard?.writeText) navigator.clipboard.writeText(sale.receipt_number || ""); }}>Copy receipt number</button>{String(sale.status || "completed").toLowerCase() === "completed" && <button type="button" className="delete-button" onClick={() => voidSale(sale)} disabled={saving}>Void this sale</button>}</div>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}

        {showProductFeatures && page === "inventory" && (
          <>
            <section className="welcome compact-welcome">
              <div>
                <p className="eyebrow light">STOCK CONTROL</p>
                <h2>Know what you have in stock.</h2>
                <p>Keep your products, quantities, and selling prices organised.</p>
              </div>
            </section>

            <section className="metrics">
              <article className="metric-card">
                <span>Total products</span>
                <h2>{inventory.length}</h2>
              </article>
              <article className="metric-card">
                <span>Total stock units</span>
                <h2>{inventory.reduce((sum, item) => sum + Number(item.quantity), 0)}</h2>
              </article>
              <article className="metric-card">
                <span>Stock selling value</span>
                <h2>{money(inventoryValue)}</h2>
              </article>
              <article className="metric-card">
                <span>Low-stock products</span>
                <h2>{lowStockItems.length}</h2>
              </article>
            </section>

            <section className="panel">
              <div className="section-heading">
                <div>
                  <h2>Add inventory item</h2>
                  <p>Enter the unit cost as well as selling price to calculate profit accurately.</p>
                </div>
              </div>

              <form className="data-form" onSubmit={addInventoryItem}>
                
              
<div>
  <label htmlFor="product-name">Product name</label>
  <input
    id="product-name"
    name="product_name"
    type="text"
    value={inventoryForm.product_name}
    onChange={(event) =>
      setInventoryForm((previous) => ({
        ...previous,
        product_name: event.target.value,
      }))
    }
    maxLength={150}
    required
  />
</div>


                <div>
                  <label htmlFor="product-quantity">Quantity in stock</label>
                  <input
                    id="product-quantity"
                    type="number"
                    min="0"
                    step="1"
                    value={inventoryForm.quantity}
                    onChange={(event) =>
                      setInventoryForm((previous) => ({
                        ...previous,
                        quantity: event.target.value,
                      }))
                    }
                    required
                  />
                </div>
                <div>
                  <label htmlFor="product-price">Selling price (₦)</label>
                  <input
                    id="product-price"
                    type="number"
                    min="0"
                    step="0.01"
                    value={inventoryForm.selling_price}
                    onChange={(event) =>
                      setInventoryForm((previous) => ({
                        ...previous,
                        selling_price: event.target.value,
                      }))
                    }
                    required
                  />
                </div>
                <div>
                  <label htmlFor="product-cost">Unit cost price (₦)</label>
                  <input
                    id="product-cost"
                    type="number"
                    min="0"
                    step="0.01"
                    value={inventoryForm.cost_price}
                    onChange={(event) =>
                      setInventoryForm((previous) => ({
                        ...previous,
                        cost_price: event.target.value,
                      }))
                    }
                  />
                </div>
                <div>
                  <label htmlFor="stock-threshold">Low-stock threshold</label>
                  <input
                    id="stock-threshold"
                    type="number"
                    min="0"
                    step="1"
                    value={inventoryForm.low_stock_threshold}
                    onChange={(event) =>
                      setInventoryForm((previous) => ({
                        ...previous,
                        low_stock_threshold: event.target.value,
                      }))
                    }
                    required
                  />
                </div>
                <div className="form-action">
                  <button className="primary-button" disabled={saving}>
                    {saving ? "Saving..." : "Add product"}
                  </button>
                </div>
              </form>
            </section>

            {lowStockItems.length > 0 && (
              <div className="notice warning-notice">
                <img
                  className="notice-logo"
                  src={theme === "dark" ? darkLogo : lightLogo}
                  alt=""
                  draggable="false"
                />
                <span className="notice-message">{lowStockItems.length} product(s) need a stock review.</span>
              </div>
            )}

            <section className="panel">
              <div className="section-heading">
                <div>
                  <h2>Inventory list</h2>
                  <p>Update quantities as stock comes in or goes out.</p>
                </div>
              </div>

              {inventory.length === 0 ? (
                <EmptyState text="No products yet. Add your first inventory item above." />
              ) : (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Product</th>
                        <th>Quantity</th>
                        <th>Selling price</th>
                        <th>Stock value</th>
                        <th>Status</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {inventory.map((item) => (
                        <tr key={item.id}>
                          <td><strong>{item.product_name}</strong></td>
                          <td>{item.quantity}</td>
                          <td>{money(item.selling_price)}</td>
                          <td>{money(Number(item.quantity) * Number(item.selling_price))}</td>
                          <td>
                            <span
                              className={
                                Number(item.quantity) <= Number(item.low_stock_threshold)
                                  ? "stock-badge low"
                                  : "stock-badge"
                              }
                            >
                              {Number(item.quantity) <= Number(item.low_stock_threshold)
                                ? "Low stock"
                                : "In stock"}
                            </span>
                          </td>
                          <td>
                            <div className="table-actions inventory-actions">
                              <button type="button" className="secondary-button" onClick={() => restockItem(item)}>Restock</button>
                              <button type="button" className="delete-button" onClick={() => setRemoveTarget(item)}>Remove</button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}

        {showServiceFeatures && page === "services" && (
          <>
            <section className="service-page-hero"><div className="service-hero-icon" aria-hidden="true">▣</div><div className="service-hero-copy"><p className="eyebrow">SERVICE CATALOGUE</p><h2>Discover &amp; Manage Your Services</h2><p>Explore your available services and set the best value for your business.</p></div><button type="button" className="primary-button" onClick={() => document.getElementById("service-add-form")?.scrollIntoView({ behavior: "smooth", block: "center" })}><span aria-hidden="true">＋</span> Add Service</button></section>
            <section className="service-record-summary"><article><span>Total Services</span><strong>{serviceCatalog.length}</strong><small>Available catalogue entries</small></article><article><span>Active Services</span><strong>{serviceCatalog.filter((item) => item.active !== false).length}</strong><small>Ready to record</small></article><article><span>Pending Service Jobs</span><strong>{serviceRecords.filter((item) => Number(item.paid_amount || 0) < Number(item.amount || 0)).length}</strong><small>Payment still due</small></article><article><span>Highest Service Price</span><strong>{money(Math.max(0, ...serviceCatalog.map((item) => Number(item.standard_price || 0))))}</strong><small>Premium catalogue service</small></article></section>
            <section className="service-catalogue-controls"><div className="service-category-tabs" role="group" aria-label="Filter services"><button type="button" className={serviceFilter === "all" ? "selected" : ""} onClick={() => setServiceFilter("all")}>All Services ({serviceCatalog.length})</button>{[["consulting", "Consulting"], ["repairs", "Repairs"], ["installation", "Installation"], ["other", "Other"]].map(([value, label]) => <button type="button" key={value} className={serviceFilter === value ? "selected" : ""} onClick={() => setServiceFilter(value)}>{label} ({serviceCatalog.filter((item) => serviceCategory(item) === value).length})</button>)}</div><label className="service-search"><span className="sr-only">Search services</span><span aria-hidden="true">⌕</span><input type="search" value={serviceSearch} onChange={(event) => setServiceSearch(event.target.value)} placeholder="Search services..." /></label></section>
            <section className="service-card-grid" aria-label="Service catalogue">{filteredServiceCatalog.length ? filteredServiceCatalog.map((item) => <article className="service-catalogue-card" key={item.id}><div className="service-card-top"><span className="service-card-icon" aria-hidden="true">{item.name.trim().charAt(0).toUpperCase()}</span><button type="button" className={`service-status ${item.active === false ? "is-paused" : ""}`} onClick={() => toggleServiceStatus(item)} disabled={saving}>{item.active === false ? "Paused" : "Active"}</button></div><h3>{formatProductLabel(item.name)}</h3><p className="service-card-description">{item.description || "Professional service available for customer bookings."}</p><div className="service-card-price"><strong>{money(item.standard_price)}</strong><span>/ service</span></div><div className="service-card-meta"><span>Estimated cost</span><strong>{item.estimated_cost == null ? "Not supplied" : money(item.estimated_cost)}</strong></div><div className="service-card-actions"><button type="button" className="outline-button" onClick={() => { setServiceRecordForm((previous) => ({ ...previous, service_id: String(item.id), amount: String(item.standard_price) })); setPage("service-records"); }}>Record service <span aria-hidden="true">→</span></button><button type="button" className="service-more-action" onClick={() => toggleServiceStatus(item)} disabled={saving} aria-label={`${item.active === false ? "Activate" : "Pause"} ${item.name}`}>{item.active === false ? "Activate" : "Pause"}</button></div></article>) : <div className="service-empty-state">No services match these filters. Add a service or choose another category.</div>}</section>
            <section className="panel" id="service-add-form"><div className="section-heading"><div><h2>Add a service</h2><p>Examples: repairs, consulting, design, lessons, catering, installation, or professional services.</p></div></div><form className="data-form" onSubmit={addService}><div><label htmlFor="service-name">Service name</label><input id="service-name" value={serviceForm.name} maxLength={120} onChange={(e) => setServiceForm((v) => ({...v,name:e.target.value}))} required /></div><div><label htmlFor="service-price">Standard price (₦)</label><input id="service-price" type="number" min="1" step="0.01" value={serviceForm.price} onChange={(e) => setServiceForm((v) => ({...v,price:e.target.value}))} required /></div><div><label htmlFor="service-cost">Estimated delivery cost (₦, optional)</label><input id="service-cost" type="number" min="0" step="0.01" value={serviceForm.cost} onChange={(e) => setServiceForm((v) => ({...v,cost:e.target.value}))} /></div><div><label htmlFor="service-description">Description</label><input id="service-description" value={serviceForm.description} maxLength={500} onChange={(e) => setServiceForm((v) => ({...v,description:e.target.value}))} /></div><div className="form-action"><button className="primary-button" disabled={saving}>{saving ? "Saving..." : "Add service"}</button></div></form></section>
            <section className="panel"><div className="section-heading"><div><h2>Your service catalogue</h2><p>Use these saved services when recording customer work.</p></div></div>{serviceCatalog.length === 0 ? <EmptyState text="No services yet. Add your first service above." /> : <div className="table-scroll"><table><thead><tr><th>Service</th><th>Description</th><th>Standard price</th><th>Estimated cost</th><th>Estimated margin</th></tr></thead><tbody>{serviceCatalog.map((item) => {const price=Number(item.standard_price||0);const cost=item.estimated_cost===null?null:Number(item.estimated_cost||0);return <tr key={item.id}><td><strong>{item.name}</strong></td><td>{item.description||"—"}</td><td>{money(price)}</td><td>{cost===null?"Not supplied":money(cost)}</td><td>{cost===null?"Cost missing":`${price>0?((price-cost)/price*100).toFixed(1):"0.0"}%`}</td></tr>})}</tbody></table></div>}</section>
          </>
        )}

        {showServiceFeatures && page === "service-records" && (
          <>
            <section className="service-page-hero records-hero"><div className="service-hero-icon" aria-hidden="true">▤</div><div className="service-hero-copy"><p className="eyebrow">SERVICE RECORDS</p><h2>Your Service Records</h2><p>View all your service activities, payments and transactions.</p></div><button type="button" className="primary-button" onClick={() => document.getElementById("service-record-form")?.scrollIntoView({ behavior: "smooth", block: "center" })}><span aria-hidden="true">＋</span> Record a Service</button></section>
            <section className="service-record-summary"><article><span>Total Records</span><strong>{serviceRecords.length}</strong><small>All service activities</small></article><article><span>Completed</span><strong>{serviceRecords.filter((item) => Number(item.paid_amount || 0) >= Number(item.amount || 0)).length}</strong><small>Fully paid services</small></article><article><span>Pending</span><strong>{serviceRecords.filter((item) => Number(item.paid_amount || 0) < Number(item.amount || 0)).length}</strong><small>Balance outstanding</small></article><article><span>Service Revenue</span><strong>{money(serviceRecords.reduce((sum, item) => sum + Number(item.amount || 0), 0))}</strong><small>Total agreed value</small></article></section>
            <section className="service-record-toolbar"><label className="service-search"><span className="sr-only">Search service records</span><span aria-hidden="true">⌕</span><input type="search" value={recordSearch} onChange={(event) => setRecordSearch(event.target.value)} placeholder="Search records..." /></label><label className="service-filter-select"><span className="sr-only">Filter by payment status</span><select value={recordFilter} onChange={(event) => setRecordFilter(event.target.value)}><option value="all">All statuses</option><option value="paid">Completed</option><option value="partial">Part-paid</option><option value="pending">Pending</option></select></label></section>
            <section className="panel" id="service-record-form"><div className="section-heading"><div><h2>Record a service</h2><p>Record the agreed value and track payments against each customer job.</p></div></div>{serviceCatalog.length === 0 ? <EmptyState text="Add at least one service in Service Catalogue before recording a job." /> : <form className="data-form" onSubmit={recordService}><div><label htmlFor="record-service">Service</label><select id="record-service" value={serviceRecordForm.service_id} onChange={(event) => { const id = event.target.value; const selected = serviceCatalog.find((item) => String(item.id) === id); setServiceRecordForm((previous) => ({ ...previous, service_id: id, amount: selected ? String(selected.standard_price) : "" })); }} required><option value="">Choose a service</option>{serviceCatalog.filter((item) => item.active !== false).map((item) => <option key={item.id} value={item.id}>{formatProductLabel(item.name)} — {money(item.standard_price)}</option>)}</select></div><div><label htmlFor="record-customer">Customer name (optional)</label><input id="record-customer" value={serviceRecordForm.customer_name} maxLength={160} onChange={(event) => setServiceRecordForm((previous) => ({ ...previous, customer_name: event.target.value }))} /></div><div><label htmlFor="record-amount">Agreed service amount (₦)</label><input id="record-amount" type="number" min="0.01" step="0.01" value={serviceRecordForm.amount} onChange={(event) => setServiceRecordForm((previous) => ({ ...previous, amount: event.target.value }))} required /></div><div><label htmlFor="record-paid">Amount paid so far (₦)</label><input id="record-paid" type="number" min="0" step="0.01" value={serviceRecordForm.paid_amount} onChange={(event) => setServiceRecordForm((previous) => ({ ...previous, paid_amount: event.target.value }))} required /></div><div><label htmlFor="record-date">Service date</label><input id="record-date" type="date" value={serviceRecordForm.service_date} onChange={(event) => setServiceRecordForm((previous) => ({ ...previous, service_date: event.target.value }))} required /></div><div><label htmlFor="record-notes">Work details / notes</label><input id="record-notes" value={serviceRecordForm.notes} maxLength={1000} onChange={(event) => setServiceRecordForm((previous) => ({ ...previous, notes: event.target.value }))} /></div><div className="form-action"><button className="primary-button" disabled={saving}>{saving ? "Recording..." : "Record service"}</button></div></form>}</section>
            <section className="panel"><div className="section-heading"><div><h2>Service history &amp; receivables</h2><p>Outstanding balance is the agreed amount minus payments received.</p></div></div>{filteredServiceRecords.length === 0 ? <EmptyState text="No service records match these filters." /> : <div className="table-scroll"><table><thead><tr><th>Date</th><th>Service</th><th>Customer</th><th>Amount</th><th>Paid</th><th>Outstanding</th><th>Status / action</th></tr></thead><tbody>{filteredServiceRecords.map((item) => { const paid = Number(item.paid_amount || 0); const amount = Number(item.amount || 0); return <tr key={item.id}><td>{dateLabel(item.service_date)}</td><td><strong>{formatProductLabel(item.service_name_snapshot)}</strong><small className="service-record-reference">{item.receipt_number || `SR-${String(item.id).slice(0, 8)}`}</small></td><td>{item.customer_name || "—"}</td><td>{money(amount)}</td><td>{money(paid)}</td><td>{money(Math.max(0, amount - paid))}</td><td><span className={`service-payment-status ${paid >= amount ? "is-paid" : paid > 0 ? "is-partial" : "is-pending"}`}>{paid >= amount ? "Completed" : paid > 0 ? "Part-paid" : "Pending"}</span>{paid < amount && <div className="service-payment-action"><input aria-label={`Payment amount for ${item.receipt_number || item.service_name_snapshot}`} type="number" min="0.01" max={amount - paid} step="0.01" placeholder="Payment ₦" value={servicePaymentAmounts[item.id] || ""} onChange={(event) => setServicePaymentAmounts((current) => ({ ...current, [item.id]: event.target.value }))} /><button type="button" disabled={saving} onClick={() => collectServicePayment(item)}>Record payment</button></div>}</td></tr>; })}</tbody></table></div>}</section>
          </>
        )}

        {showServiceFeatures && page === "service-records-legacy" && (
          <>
            <section className="service-page-hero records-hero"><div className="service-hero-icon" aria-hidden="true">▤</div><div className="service-hero-copy"><p className="eyebrow">SERVICE RECORDS</p><h2>Your Service Records</h2><p>View all your service activities, payments and transactions.</p></div><button type="button" className="primary-button" onClick={() => document.getElementById("service-record-form")?.scrollIntoView({ behavior: "smooth", block: "center" })}><span aria-hidden="true">＋</span> Record a Service</button></section>
            <section className="service-record-summary"><article><span>Total Records</span><strong>{serviceRecords.length}</strong><small>All service activities</small></article><article><span>Completed</span><strong>{serviceRecords.filter((item) => Number(item.paid_amount || 0) >= Number(item.amount || 0)).length}</strong><small>Fully paid services</small></article><article><span>Pending</span><strong>{serviceRecords.filter((item) => Number(item.paid_amount || 0) < Number(item.amount || 0)).length}</strong><small>Balance outstanding</small></article><article><span>Service Revenue</span><strong>{money(serviceRecords.reduce((sum, item) => sum + Number(item.amount || 0), 0))}</strong><small>Total agreed value</small></article></section>
            <section className="service-record-toolbar"><label className="service-search"><span className="sr-only">Search service records</span><span aria-hidden="true">⌕</span><input type="search" value={recordSearch} onChange={(event) => setRecordSearch(event.target.value)} placeholder="Search records..." /></label><label className="service-filter-select"><span className="sr-only">Filter by payment status</span><select value={recordFilter} onChange={(event) => setRecordFilter(event.target.value)}><option value="all">All statuses</option><option value="paid">Completed</option><option value="partial">Part-paid</option><option value="pending">Pending</option></select></label></section>
            <section className="metrics"><article className="metric-card"><span>Service revenue recorded</span><h2>{money(serviceRecords.reduce((sum,item)=>sum+Number(item.amount||0),0))}</h2><p>Full value of recorded services</p></article><article className="metric-card"><span>Payments collected</span><h2>{money(serviceRecords.reduce((sum,item)=>sum+Number(item.paid_amount||0),0))}</h2></article><article className="metric-card"><span>Outstanding balances</span><h2>{money(serviceRecords.reduce((sum,item)=>sum+Math.max(0,Number(item.amount||0)-Number(item.paid_amount||0)),0))}</h2></article></section>
            <section className="panel"><div className="section-heading"><div><h2>Record a service</h2><p>The full service amount is added to revenue; the paid amount is tracked separately for receivables.</p></div></div>{serviceCatalog.length===0 ? <EmptyState text="Add at least one service in Service Catalogue before recording a job." /> : <form className="data-form" onSubmit={recordService}><div><label htmlFor="record-service">Service</label><select id="record-service" value={serviceRecordForm.service_id} onChange={(e)=>{const id=e.target.value;const selected=serviceCatalog.find((item)=>String(item.id)===id);setServiceRecordForm((v)=>({...v,service_id:id,amount:selected?String(selected.standard_price):""}))}} required><option value="">Choose a service</option>{serviceCatalog.filter((item)=>item.active!==false).map((item)=><option key={item.id} value={item.id}>{item.name} — {money(item.standard_price)}</option>)}</select></div><div><label htmlFor="record-customer">Customer name (optional)</label><input id="record-customer" value={serviceRecordForm.customer_name} maxLength={160} onChange={(e)=>setServiceRecordForm((v)=>({...v,customer_name:e.target.value}))}/></div><div><label htmlFor="record-amount">Agreed service amount (₦)</label><input id="record-amount" type="number" min="0.01" step="0.01" value={serviceRecordForm.amount} onChange={(e)=>setServiceRecordForm((v)=>({...v,amount:e.target.value}))} required/></div><div><label htmlFor="record-paid">Amount paid so far (₦)</label><input id="record-paid" type="number" min="0" step="0.01" value={serviceRecordForm.paid_amount} onChange={(e)=>setServiceRecordForm((v)=>({...v,paid_amount:e.target.value}))} required/></div><div><label htmlFor="record-date">Service date</label><input id="record-date" type="date" value={serviceRecordForm.service_date} onChange={(e)=>setServiceRecordForm((v)=>({...v,service_date:e.target.value}))} required/></div><div><label htmlFor="record-notes">Work details / notes</label><input id="record-notes" value={serviceRecordForm.notes} maxLength={1000} onChange={(e)=>setServiceRecordForm((v)=>({...v,notes:e.target.value}))}/></div><div className="form-action"><button className="primary-button" disabled={saving}>{saving?"Saving...":"Record service"}</button></div></form>}</section>
            <section className="panel"><div className="section-heading"><div><h2>Service history & receivables</h2><p>Historical records remain visible. Outstanding = agreed amount minus amount paid.</p></div></div>{serviceRecords.length===0?<EmptyState text="No service records yet. Record your first completed or agreed service above."/>:<div className="table-scroll"><table><thead><tr><th>Receipt</th><th>Date</th><th>Service</th><th>Customer</th><th>Total</th><th>Paid</th><th>Outstanding</th><th>Est. profit</th><th>Status / collect payment</th></tr></thead><tbody>{serviceRecords.map((item)=><tr key={item.id}><td><strong>{item.receipt_number||`SR-${String(item.id).slice(0,8)}`}</strong></td><td>{dateLabel(item.service_date)}</td><td>{item.service_name_snapshot}</td><td>{item.customer_name||"—"}</td><td>{money(item.amount)}</td><td>{money(item.paid_amount)}</td><td>{money(Math.max(0,Number(item.amount||0)-Number(item.paid_amount||0)))}</td><td>{item.estimated_cost_snapshot===null||item.estimated_cost_snapshot===undefined?"Cost missing":money(Number(item.amount||0)-Number(item.estimated_cost_snapshot||0))}</td><td><div>{Number(item.paid_amount||0)>=Number(item.amount||0)?"Paid":Number(item.paid_amount||0)>0?"Part-paid":"Outstanding"}</div>{Number(item.amount||0)>Number(item.paid_amount||0)&&<div className="table-actions" style={{marginTop:8}}><input aria-label={`Payment amount for ${item.receipt_number}`} type="number" min="0.01" max={Math.max(0,Number(item.amount||0)-Number(item.paid_amount||0))} step="0.01" placeholder="Payment ₦" value={servicePaymentAmounts[item.id]||""} onChange={(e)=>setServicePaymentAmounts((current)=>({...current,[item.id]:e.target.value}))} style={{maxWidth:120}}/><button type="button" disabled={saving} onClick={()=>collectServicePayment(item)}>Record payment</button></div>}</td></tr>)}</tbody></table></div>}</section>
          </>
        )}

        {page === "reports" && (
          <>
            <section className="welcome compact-welcome">
              <div>
                <p className="eyebrow light">FINANCIAL PERFORMANCE</p>
                <h2>Understand your results over time.</h2>
                <p>Reports are calculated from the income and expenses you record.</p>
              </div>
            </section>

            <section className="panel">
              <div className="section-heading">
                <div>
                  <h2>Monthly report</h2>
                  <p>Choose a month to inspect its financial performance.</p>
                </div>
                <input
                  aria-label="Report month"
                  type="month"
                  value={selectedMonth}
                  onChange={(event) => setSelectedMonth(event.target.value)}
                />
              </div>

              <ReportMetrics totals={monthTotals} />
              <LineChart transactions={monthTransactions} month={selectedMonth} />
            </section>

            {showProductFeatures && <section className="panel">
              <div className="section-heading">
                <div>
                  <h2>Product sales performance</h2>
                  <p>Checkout sales from itemized receipts, separate from manually recorded transactions to avoid hidden double-counting.</p>
                </div>
              </div>
              <div className="metrics report-metrics">
                <article className="metric-card"><span>Checkout revenue</span><h2>{money(productSalesTotals.revenue)}</h2></article>
                <article className="metric-card"><span>Estimated product cost</span><h2>{money(productSalesTotals.cost)}</h2></article>
                <article className="metric-card"><span>Gross profit estimate</span><h2 className={productSalesTotals.grossProfit < 0 ? "negative" : ""}>{money(productSalesTotals.grossProfit)}</h2></article>
                <article className="metric-card"><span>Completed receipts</span><h2>{productSalesTotals.salesCount}</h2></article>
              </div>
              {productSalesTotals.allLines > productSalesTotals.knownCostLines && (
                <p className="loading-note">Some sold items have no saved cost price. Product profit is incomplete until cost prices are recorded.</p>
              )}
            </section>}

            <section className="panel">
              <div className="section-heading">
                <div>
                  <h2>30-day cash-flow outlook</h2>
                  <p>An estimate based on the last 30 days of recorded financial transactions, not a guarantee or bank balance.</p>
                </div>
              </div>
              <div className="metrics report-metrics">
                <article className="metric-card"><span>Recorded net result (recent period)</span><h2 className={recentDailyNet.profit < 0 ? "negative" : ""}>{money(recentDailyNet.profit)}</h2></article>
                <article className="metric-card"><span>Estimated next 30 days</span><h2 className={estimatedNext30DayNet < 0 ? "negative" : ""}>{money(estimatedNext30DayNet)}</h2></article>
              </div>
              <p className="muted-label">This simple projection assumes recent daily results continue. It does not yet account for unpaid invoices, credit balances, seasonal changes, or future bills.</p>
            </section>

            {showServiceFeatures && <section className="panel"><div className="section-heading"><div><h2>Service profitability overview</h2><p>Uses estimated delivery costs saved when each service was recorded. This is an estimate, not a replacement for actual expense records.</p></div></div><div className="metrics report-metrics"><article className="metric-card"><span>Service revenue</span><h2>{money(serviceRecords.filter((item)=>String(item.service_date||"").startsWith(selectedMonth)).reduce((sum,item)=>sum+Number(item.amount||0),0))}</h2></article><article className="metric-card"><span>Estimated delivery costs</span><h2>{money(serviceRecords.filter((item)=>String(item.service_date||"").startsWith(selectedMonth)).reduce((sum,item)=>sum+Number(item.estimated_cost_snapshot||0),0))}</h2></article><article className="metric-card"><span>Estimated gross profit</span><h2>{money(serviceRecords.filter((item)=>String(item.service_date||"").startsWith(selectedMonth)).reduce((sum,item)=>sum+(item.estimated_cost_snapshot===null||item.estimated_cost_snapshot===undefined?0:Number(item.amount||0)-Number(item.estimated_cost_snapshot||0)),0))}</h2></article><article className="metric-card"><span>Recorded service jobs</span><h2>{serviceRecords.filter((item)=>String(item.service_date||"").startsWith(selectedMonth)).length}</h2></article></div><p className="muted-label">Jobs with no estimated cost are excluded from estimated gross profit. Record actual operating expenses in Transactions & Expenses for the net business result.</p></section>}

            <section className="panel">
              <div className="section-heading">
                <div>
                  <h2>Yearly review</h2>
                  <p>{isOrganisation ? `${yearSales.length} itemized product receipt(s) and ${serviceRecords.filter((item) => String(item.service_date || "").startsWith(selectedYear)).length} service record(s) recorded this year.` : isServiceBusiness ? `${serviceRecords.filter((item) => String(item.service_date || "").startsWith(selectedYear)).length} service record(s) recorded this year.` : `${yearSales.length} itemized checkout receipt(s) recorded this year.`} Monthly totals and annual performance.</p>
                </div>
                <input
                  aria-label="Report year"
                  type="number"
                  min="2000"
                  max="2100"
                  value={selectedYear}
                  onChange={(event) => setSelectedYear(event.target.value)}
                />
              </div>

              <ReportMetrics totals={yearTotals} />

              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Month</th>
                      <th>Revenue</th>
                      <th>Expenses</th>
                      <th>Profit / loss</th>
                      <th>Margin</th>
                    </tr>
                  </thead>
                  <tbody>
                    {yearMonths.map(({ month, totals }) => (
                      <tr key={month}>
                        <td>
                          {new Date(`${month}-15T12:00:00`).toLocaleDateString(
                            "en-NG",
                            { month: "long" }
                          )}
                        </td>
                        <td>{money(totals.revenue)}</td>
                        <td>{money(totals.expenses)}</td>
                        <td className={totals.profit < 0 ? "negative" : ""}>
                          {money(totals.profit)}
                        </td>
                        <td>{totals.margin.toFixed(2)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}

        {page === "insights" && (
          <>
            <section className="welcome compact-welcome">
              <div>
                <p className="eyebrow light">BUSINESS INSIGHTS</p>
                <h2>Turn your records into useful observations.</h2>
                <p>These insights change as your transaction history changes.</p>
              </div>
            </section>

            <section className="period-toolbar">
              <div>
                <label htmlFor="insights-month">Review period</label>
                <p>Choose the month for your insights.</p>
              </div>
              <input
                id="insights-month"
                type="month"
                value={selectedMonth}
                onChange={(event) => setSelectedMonth(event.target.value)}
              />
            </section>

            <section className="metrics">
              <article className="metric-card">
                <span>Revenue</span>
                <h2>{money(monthTotals.revenue)}</h2>
              </article>
              <article className="metric-card">
                <span>Expenses</span>
                <h2>{money(monthTotals.expenses)}</h2>
              </article>
              <article className="metric-card">
                <span>Net result</span>
                <h2 className={monthTotals.profit < 0 ? "negative" : ""}>
                  {money(monthTotals.profit)}
                </h2>
              </article>
              <article className="metric-card">
                <span>Margin</span>
                <h2>{monthTotals.margin.toFixed(2)}%</h2>
              </article>
            </section>

            <section className="panel">
              <div className="section-heading">
                <div>
                  <h2>What your numbers show</h2>
                  <p>Observations based on the records currently available.</p>
                </div>
              </div>

              <div className="insight-list">
                {insights.map((insight, index) => (
                  <article className="insight-item" key={`${index}-${insight}`}>
                    <span className="insight-symbol">✦</span>
                    <p>{insight}</p>
                  </article>
                ))}
              </div>
            </section>
            {showProductFeatures && <section className="panel">
              <div className="section-heading">
                <div>
                  <h2>Product profitability and demand</h2>
                  <p>Ranked from recorded checkout receipts. Profit is shown only where a cost snapshot exists.</p>
                </div>
              </div>
              {!productProfitability.length ? (
                <EmptyState text="No itemized sales yet. Record a sale in Sales to start measuring product demand and profitability." />
              ) : (
                <div className="table-scroll">
                  <table>
                    <thead><tr><th>Product</th><th>Units sold</th><th>Sales revenue</th><th>Gross profit</th><th>Gross margin</th></tr></thead>
                    <tbody>{productProfitability.map((item) => (
                      <tr key={item.name}>
                        <td><strong>{item.name}</strong></td>
                        <td>{item.units}</td>
                        <td>{money(item.revenue)}</td>
                        <td>{item.costKnown ? money(item.grossProfit) : "Cost missing"}</td>
                        <td>{item.margin === null ? "—" : `${item.margin.toFixed(1)}%`}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              )}
              {productProfitability.length > 0 && (
                <div className="insight-list">
                  <article className="insight-item"><span className="insight-symbol">✦</span><p><strong>Highest sales revenue:</strong> {productProfitability[0].name} ({money(productProfitability[0].revenue)}).</p></article>
                  {productProfitability.some((item) => !item.costKnown) && <article className="insight-item"><span className="insight-symbol">!</span><p>At least one product is missing cost data. Update inventory cost prices so future receipts can support more accurate profitability analysis.</p></article>}
                </div>
              )}
            </section>}
          </>
        )}

        {page === "profile" && (
          <>
            <section className="welcome compact-welcome">
              <div>
                <p className="eyebrow light">YOUR BUSINESS IDENTITY</p>
                <h2>Make this workspace yours.</h2>
                <p>Your profile is saved to your account.</p>
              </div>
            </section>

            <section className="panel profile-panel">
              <div className="section-heading">
                <div>
                  <h2>Business profile</h2>
                  <p>Set up your business identity and workspace. Organisations get both product and service tools together.</p>
                </div>
              </div>

              <form className="data-form profile-form" onSubmit={saveBusinessProfile}>
                <div>
                  <label htmlFor="profile-name">Business name</label>
                  <input
                    id="profile-name"
                    name="business_name"
                    type="text"
                    value={profileForm.business_name}
                    onChange={(event) =>
                      setProfileForm((previous) => ({
                        ...previous,
                        business_name: event.target.value,
                      }))
                    }
                    maxLength={100}
                    required
                  />
                </div>
                <div className="mm-business-type-field">
                  <span className="mm-business-type-label">Choose your business type</span>
                  <p className="mm-business-type-help">{businessTypeLocked ? "Your saved business type is protected. Verify your account email before changing it." : "Choose the workspace that best matches your business. Navigation and tools update immediately; save your profile to keep the change."}</p>
                  <style>{`
                    .mm-business-type-field{width:100%;min-width:0;grid-column:1/-1}
                    .mm-business-type-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:calc(16 * var(--fluid-size-unit));margin-top:calc(18 * var(--fluid-size-unit));align-items:stretch;width:100%;}
                    .mm-business-type-card{position:relative;display:flex;flex-direction:column;text-align:left;padding:0;overflow:hidden;border:calc(1 * var(--fluid-size-unit)) solid #eadde1;border-radius:calc(22 * var(--fluid-size-unit));background:#fff;color:#21151a;cursor:pointer;transition:transform .22s ease,border-color .22s ease,box-shadow .22s ease;min-width:0;width:100%;box-sizing:border-box;box-shadow:0 calc(8 * var(--fluid-size-unit)) calc(24 * var(--fluid-size-unit)) rgba(56,12,28,.055);white-space:normal;overflow-wrap:normal;word-break:normal;}
                    .mm-business-type-card:hover:not(:disabled){transform:translateY(calc(-5 * var(--fluid-size-unit)));box-shadow:0 calc(20 * var(--fluid-size-unit)) calc(42 * var(--fluid-size-unit)) rgba(74,9,31,.13);border-color:#c78b9d}
                    .mm-business-type-card:focus-visible{outline:calc(3 * var(--fluid-size-unit)) solid rgba(174,15,56,.35);outline-offset:calc(3 * var(--fluid-size-unit))}
                    .mm-business-type-card.is-selected{border:calc(2 * var(--fluid-size-unit)) solid #a90e38;box-shadow:0 0 0 calc(4 * var(--fluid-size-unit)) rgba(169,14,56,.08),0 calc(18 * var(--fluid-size-unit)) calc(40 * var(--fluid-size-unit)) rgba(74,9,31,.10)}
                    .mm-business-type-card:disabled{cursor:default;opacity:1}
                    .mm-business-type-image-wrap{position:relative;display:block;width:100%;height:calc(150 * var(--fluid-size-unit));flex:0 0 calc(150 * var(--fluid-size-unit));overflow:hidden;background:#f5e8ec}
                    .mm-business-type-image{height:100%;width:100%;object-fit:cover;object-position:center;display:block;transition:transform .35s ease;filter:saturate(1.06) contrast(1.03)}
                    .mm-business-type-card:hover:not(:disabled) .mm-business-type-image{transform:scale(1.045)}
                    .mm-business-type-image-wrap:after{content:"";position:absolute;inset:45% 0 0;background:linear-gradient(180deg,transparent,rgba(29,7,15,.25));pointer-events:none}
                    .mm-business-type-copy{padding:calc(18 * var(--fluid-size-unit));display:flex;flex-direction:column;align-items:stretch;gap:calc(11 * var(--fluid-size-unit));flex:1;min-width:0;box-sizing:border-box}
                    .mm-business-type-title-row{display:flex;justify-content:space-between;align-items:center;gap:calc(12 * var(--fluid-size-unit));width:100%;min-width:0}
                    .mm-business-type-title-row strong{font-size:calc(17 * var(--fluid-size-unit));line-height:1.3;letter-spacing:-.025em;color:#2b101a;overflow-wrap:normal;word-break:normal;white-space:normal;min-width:0}
                    .mm-business-type-check{display:grid;place-items:center;width:calc(28 * var(--fluid-size-unit));height:calc(28 * var(--fluid-size-unit));flex:0 0 calc(28 * var(--fluid-size-unit));border:calc(1.5 * var(--fluid-size-unit)) solid #d8c7cd;border-radius:50%;font-size:calc(13 * var(--fluid-size-unit));font-weight:800;color:transparent}
                    .mm-business-type-card.is-selected .mm-business-type-check{background:#a90e38;border-color:#a90e38;color:#fff}
                    .mm-business-type-copy p{margin:0;color:#6b5a61;font-size:calc(13 * var(--fluid-size-unit));line-height:1.55;min-height:0;overflow-wrap:normal;word-break:normal}
                    .mm-business-type-copy ul{margin:0;padding:0;list-style:none;display:grid;gap:calc(8 * var(--fluid-size-unit));color:#46343b;font-size:calc(12 * var(--fluid-size-unit));line-height:1.5;width:100%;}
                    .mm-business-type-copy li{display:flex;gap:calc(9 * var(--fluid-size-unit));align-items:flex-start;overflow-wrap:normal;word-break:normal}
                    .mm-business-type-copy li:before{content:"✓";display:grid;place-items:center;flex:0 0 calc(18 * var(--fluid-size-unit));width:calc(18 * var(--fluid-size-unit));height:calc(18 * var(--fluid-size-unit));margin-top:calc(1 * var(--fluid-size-unit));border-radius:50%;background:#fbeaf0;color:#a90e38;font-size:calc(10 * var(--fluid-size-unit));font-weight:900}
                    .mm-business-type-badge{align-self:flex-start;border-radius:calc(999 * var(--fluid-size-unit));padding:calc(7 * var(--fluid-size-unit)) calc(11 * var(--fluid-size-unit));background:#fff0f4;color:#940d32;font-size:calc(10 * var(--fluid-size-unit));font-weight:800;letter-spacing:.07em;text-transform:uppercase;max-width:100%}
                    .mm-business-type-lock{display:flex;align-items:flex-start;gap:calc(8 * var(--fluid-size-unit));margin-top:calc(15 * var(--fluid-size-unit));padding:calc(12 * var(--fluid-size-unit)) calc(14 * var(--fluid-size-unit));border-radius:calc(12 * var(--fluid-size-unit));background:#fff5f7;color:#7c213b;font-size:calc(12 * var(--fluid-size-unit));line-height:1.5}
                    .mm-email-verification-panel{display:flex;align-items:center;justify-content:space-between;gap:calc(18 * var(--fluid-size-unit));flex-wrap:wrap;margin-top:calc(14 * var(--fluid-size-unit));padding:calc(18 * var(--fluid-size-unit));border:calc(1 * var(--fluid-size-unit)) solid #eadde1;border-radius:calc(16 * var(--fluid-size-unit));background:linear-gradient(135deg,#fff 0%,#fff7f9 100%);}
                    .mm-email-verification-copy{display:grid;gap:calc(5 * var(--fluid-size-unit));min-width:calc(200 * var(--fluid-size-unit));flex:1}.mm-email-verification-copy strong{color:#35111e;font-size:calc(14 * var(--fluid-size-unit))}.mm-email-verification-copy span{color:#705e65;font-size:calc(12 * var(--fluid-size-unit));line-height:1.6}
                    .mm-email-verification-actions{display:flex;gap:calc(9 * var(--fluid-size-unit));flex-wrap:wrap}.mm-email-verification-actions button{white-space:normal}
                    @media(max-width:680px){.mm-email-verification-panel{align-items:stretch;padding:calc(14 * var(--fluid-size-unit))}.mm-email-verification-actions{display:grid;grid-template-columns:1fr}.mm-email-verification-actions button{width:100%}}
                    @media(min-width:1051px){.mm-business-type-grid{gap:calc(18 * var(--fluid-size-unit))}.mm-business-type-image-wrap{height:calc(160 * var(--fluid-size-unit));flex-basis:calc(160 * var(--fluid-size-unit))}.mm-business-type-copy{padding:calc(20 * var(--fluid-size-unit))}.mm-business-type-copy p{font-size:calc(14 * var(--fluid-size-unit))}.mm-business-type-title-row strong{font-size:calc(19 * var(--fluid-size-unit))}}
                    @media(min-width:681px) and (max-width:1050px){.mm-business-type-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:calc(12 * var(--fluid-size-unit))}.mm-business-type-image-wrap{height:calc(125 * var(--fluid-size-unit));flex-basis:calc(125 * var(--fluid-size-unit))}.mm-business-type-copy{padding:calc(13 * var(--fluid-size-unit));gap:calc(9 * var(--fluid-size-unit))}.mm-business-type-copy p{font-size:calc(12 * var(--fluid-size-unit))}.mm-business-type-copy ul{font-size:calc(11 * var(--fluid-size-unit));gap:calc(7 * var(--fluid-size-unit))}.mm-business-type-title-row{gap:calc(7 * var(--fluid-size-unit))}.mm-business-type-title-row strong{font-size:calc(15 * var(--fluid-size-unit))}.mm-business-type-check{width:calc(24 * var(--fluid-size-unit));height:calc(24 * var(--fluid-size-unit));flex-basis:calc(24 * var(--fluid-size-unit))}}
                    @media(max-width:680px){.mm-business-type-grid{grid-template-columns:minmax(0,1fr);gap:calc(16 * var(--fluid-size-unit))}.mm-business-type-image-wrap{height:calc(180 * var(--fluid-size-unit));flex-basis:calc(180 * var(--fluid-size-unit))}.mm-business-type-copy{padding:calc(18 * var(--fluid-size-unit))}.mm-business-type-title-row strong{font-size:calc(20 * var(--fluid-size-unit))}}
                  `}</style>
                  <div className="mm-business-type-grid" role="radiogroup" aria-label="Business type">
                    {BUSINESS_TYPES.map((type) => {
                      const selected = normalizeBusinessType(profileForm.business_type) === type.value;
                      return (
                        <button
                          key={type.value}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          className={`mm-business-type-card ${selected ? "is-selected" : ""}`}
                          disabled={businessTypeLocked || loading}
                          onClick={() => {
                            if (businessTypeLocked || loading) return;
                            setProfileForm((previous) => ({ ...previous, business_type: type.value }));
                            setProfile((previous) => ({ ...previous, business_type: type.value }));
                          }}
                        >
                          <span className="mm-business-type-image-wrap"><img className="mm-business-type-image" src={type.image} alt={type.imageAlt} loading="lazy" decoding="async" /></span>
                          <span className="mm-business-type-copy">
                            <span className="mm-business-type-title-row">
                              <strong>{type.title}</strong>
                              <span className="mm-business-type-check" aria-hidden="true">{selected ? "✓" : ""}</span>
                            </span>
                            {type.value === "Organisation" && <span className="mm-business-type-badge">Complete workspace</span>}
                            <p>{type.description}</p>
                            <ul>{type.features.map((feature) => <li key={feature}>{feature}</li>)}</ul>
                            {businessTypeLocked && selected && <span className="mm-business-type-badge">Verify email to change</span>}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {businessTypeLocked && <div className="mm-business-type-lock"><span aria-hidden="true">🔒</span><span><strong>Business type changes are protected.</strong><br />Verify <strong>{user.email}</strong> to unlock workspace changes.</span></div>}
                  <div className="mm-email-verification-panel">
                    <div className="mm-email-verification-copy"><strong>{user.emailVerified ? "Email verified" : "Email verification"}</strong><span>{user.emailVerified ? "Your account email is confirmed. Business type changes are enabled." : "Confirm your email to unlock business type changes and help keep your account secure."}</span></div>
                    <div className="mm-email-verification-actions">
                      {!user.emailVerified && <button type="button" className="outline-button" onClick={sendVerificationEmail} disabled={sendingVerification}>{sendingVerification ? "Sending..." : "Send verification email"}</button>}
                      <button type="button" className="outline-button" onClick={refreshEmailVerification}>I’ve verified my email</button>
                    </div>
                  </div>
                </div>
                <div>
                  <label>Email address</label>
                  <input value={user.email || ""} readOnly />
                </div>
                <div className="form-action">
                  <button className="primary-button" disabled={saving}>
                    {saving ? "Saving..." : "Save business profile"}
                  </button>
                </div>
              </form>
            </section>

            <section className="panel account-panel">
              <h2>Account</h2>
              <p>Signed in as <strong>{user.fullName}</strong></p>
              <p>{user.email}</p>
              <button type="button" className="outline-button" onClick={handleLogout}>
                Log out
              </button>
            </section>
          </>
        )}

        {loading && (
          <p className="loading-note">Syncing your latest business data...</p>
        )}

        {(restockTarget || removeTarget) && (
          <div className="mm-modal-backdrop" role="presentation" onMouseDown={(event) => {
            if (event.target === event.currentTarget && !saving) {
              setRestockTarget(null);
              setRemoveTarget(null);
            }
          }}>
            <style>{`
              .mm-modal-backdrop{position:fixed;inset:0;z-index:1000;background:rgba(18,12,16,.62);backdrop-filter:blur(calc(5 * var(--fluid-size-unit)));display:flex;align-items:center;justify-content:center;padding:calc(20 * var(--fluid-size-unit))}
              .mm-modal{width:min(100%,calc(470 * var(--fluid-size-unit)));background:#fff;border:calc(1 * var(--fluid-size-unit)) solid #f0dce2;border-radius:calc(20 * var(--fluid-size-unit));box-shadow:0 calc(24 * var(--fluid-size-unit)) calc(80 * var(--fluid-size-unit)) rgba(20,5,12,.28);overflow:hidden;color:#25151b}
              .mm-modal-top{padding:calc(22 * var(--fluid-size-unit)) calc(26 * var(--fluid-size-unit)) calc(18 * var(--fluid-size-unit));border-bottom:calc(1 * var(--fluid-size-unit)) solid #f2e6e9;display:flex;align-items:center;gap:calc(13 * var(--fluid-size-unit))}
              .mm-modal-logo{width:calc(42 * var(--fluid-size-unit));height:calc(42 * var(--fluid-size-unit));display:grid;place-items:center;background:#fff4f6;border:calc(1 * var(--fluid-size-unit)) solid #f1d4dc;border-radius:calc(12 * var(--fluid-size-unit));overflow:hidden}
              .mm-modal-logo img{display:block;width:100%;height:100%;padding:calc(4 * var(--fluid-size-unit));box-sizing:border-box;object-fit:contain}
              .mm-modal-brand{font-size:calc(10 * var(--fluid-size-unit));letter-spacing:calc(1.7 * var(--fluid-size-unit));font-weight:800;color:#a20e38}
              .mm-modal-heading{font-size:calc(19 * var(--fluid-size-unit));font-weight:750;margin:calc(3 * var(--fluid-size-unit)) 0 0;color:#28131b}
              .mm-modal-body{padding:calc(23 * var(--fluid-size-unit)) calc(26 * var(--fluid-size-unit)) calc(26 * var(--fluid-size-unit))}
              .mm-modal-description{font-size:calc(13 * var(--fluid-size-unit));line-height:1.65;color:#71616a;margin:0 0 calc(20 * var(--fluid-size-unit))}
              .mm-modal-product{background:#fff7f8;border:calc(1 * var(--fluid-size-unit)) solid #f1dce2;border-radius:calc(12 * var(--fluid-size-unit));padding:calc(13 * var(--fluid-size-unit)) calc(15 * var(--fluid-size-unit));margin-bottom:calc(18 * var(--fluid-size-unit))}
              .mm-modal-product strong{display:block;font-size:calc(14 * var(--fluid-size-unit));color:#321722}
              .mm-modal-product span{display:block;font-size:calc(12 * var(--fluid-size-unit));color:#806b74;margin-top:calc(4 * var(--fluid-size-unit))}
              .mm-modal-fields{display:grid;grid-template-columns:1fr 1fr;gap:calc(14 * var(--fluid-size-unit))}
              .mm-modal-fields label{display:block;font-size:calc(12 * var(--fluid-size-unit));font-weight:700;color:#59434c;margin-bottom:calc(7 * var(--fluid-size-unit))}
              .mm-modal-fields input{width:100%;box-sizing:border-box;border:calc(1 * var(--fluid-size-unit)) solid #e7d8dd;border-radius:calc(10 * var(--fluid-size-unit));padding:calc(12 * var(--fluid-size-unit)) calc(13 * var(--fluid-size-unit));font:inherit;color:#2a1720;background:#fff;outline:none}
              .mm-modal-fields input:focus{border-color:#b51c45;box-shadow:0 0 0 calc(3 * var(--fluid-size-unit)) rgba(181,28,69,.1)}
              .mm-modal-hint{font-size:calc(11 * var(--fluid-size-unit));color:#8a7880;line-height:1.5;margin:calc(14 * var(--fluid-size-unit)) 0 0}
              .mm-modal-actions{display:flex;justify-content:flex-end;gap:calc(10 * var(--fluid-size-unit));margin-top:calc(23 * var(--fluid-size-unit));flex-wrap:wrap}
              .mm-modal-actions button{min-height:calc(42 * var(--fluid-size-unit));padding:0 calc(17 * var(--fluid-size-unit));border-radius:calc(10 * var(--fluid-size-unit));font-weight:700;cursor:pointer}
              .mm-modal-cancel{border:calc(1 * var(--fluid-size-unit)) solid #e6d8dd;background:#fff;color:#624d56}
              .mm-modal-confirm{border:calc(1 * var(--fluid-size-unit)) solid #a60e37;background:#a60e37;color:#fff}
              .mm-modal-confirm:disabled,.mm-modal-cancel:disabled{opacity:.55;cursor:not-allowed}
              .mm-modal-danger{background:#fff7f8;border:calc(1 * var(--fluid-size-unit)) solid #f1d8df;border-radius:calc(12 * var(--fluid-size-unit));padding:calc(14 * var(--fluid-size-unit));color:#6d263b;font-size:calc(13 * var(--fluid-size-unit));line-height:1.6}
              .mm-modal-danger strong{color:#8f1235}
              .theme-dark .mm-modal{background:#182536;border-color:#2a3a50;color:#edf2f8}
              .theme-dark .mm-modal-top{border-color:#2a3a50}
              .theme-dark .mm-modal-logo{background:#202e41;border-color:#304158}
              .theme-dark .mm-modal-brand{color:#ff8296}
              .theme-dark .mm-modal-heading,.theme-dark .mm-modal-product strong,.theme-dark .mm-modal-danger strong{color:#edf2f8}
              .theme-dark .mm-modal-description{color:#b8c5d6}
              .theme-dark .mm-modal-product,.theme-dark .mm-modal-danger{background:#202e41;border-color:#304158;color:#d3deea}
              .theme-dark .mm-modal-product span,.theme-dark .mm-modal-hint{color:#9cacc1}
              .theme-dark .mm-modal-fields label{color:#d3deea}
              .theme-dark .mm-modal-fields input{background:#1a283b;border-color:#304158;color:#edf2f8}
              .theme-dark .mm-modal-cancel{background:#202e41;border-color:#43556d;color:#edf2f8}
              .theme-dark .mm-modal-confirm{background:#c83d59;border-color:#c83d59}
              @media(max-width:520px){
                .mm-modal-backdrop{align-items:flex-start;overflow-y:auto;padding:calc(12 * var(--fluid-size-unit))}
                .mm-modal{max-height:calc(100dvh - calc(24 * var(--fluid-size-unit)));margin:auto 0;border-radius:calc(16 * var(--fluid-size-unit))}
                .mm-modal-top{padding:calc(14 * var(--fluid-size-unit)) calc(16 * var(--fluid-size-unit)) calc(12 * var(--fluid-size-unit));gap:calc(10 * var(--fluid-size-unit))}
                .mm-modal-logo{width:calc(36 * var(--fluid-size-unit));height:calc(36 * var(--fluid-size-unit));flex:0 0 calc(36 * var(--fluid-size-unit))}
                .mm-modal-heading{font-size:calc(16 * var(--fluid-size-unit))}
                .mm-modal-body{padding:calc(15 * var(--fluid-size-unit)) calc(16 * var(--fluid-size-unit)) calc(17 * var(--fluid-size-unit))}
                .mm-modal-description{margin-bottom:calc(13 * var(--fluid-size-unit));font-size:calc(12 * var(--fluid-size-unit));line-height:1.5}
                .mm-modal-product{margin-bottom:calc(12 * var(--fluid-size-unit));padding:calc(11 * var(--fluid-size-unit)) calc(12 * var(--fluid-size-unit))}
                .mm-modal-product strong{font-size:calc(12 * var(--fluid-size-unit))}
                .mm-modal-product span{font-size:calc(10 * var(--fluid-size-unit))}
                .mm-modal-fields{grid-template-columns:1fr;gap:calc(10 * var(--fluid-size-unit))}
                .mm-modal-fields label{margin-bottom:calc(5 * var(--fluid-size-unit));font-size:calc(11 * var(--fluid-size-unit))}
                .mm-modal-fields input{min-height:calc(40 * var(--fluid-size-unit));padding:calc(9 * var(--fluid-size-unit)) calc(10 * var(--fluid-size-unit));font-size:calc(12 * var(--fluid-size-unit))}
                .mm-modal-hint{margin-top:calc(10 * var(--fluid-size-unit));font-size:calc(10 * var(--fluid-size-unit))}
                .mm-modal-danger{padding:calc(11 * var(--fluid-size-unit));font-size:calc(11 * var(--fluid-size-unit));line-height:1.5}
                .mm-modal-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:calc(8 * var(--fluid-size-unit));margin-top:calc(16 * var(--fluid-size-unit))}
                .mm-modal-actions button{width:100%;min-height:calc(38 * var(--fluid-size-unit));padding:0 calc(8 * var(--fluid-size-unit));border-radius:calc(9 * var(--fluid-size-unit));font-size:calc(10 * var(--fluid-size-unit))}
              }
              @media(max-width:360px){.mm-modal-actions{grid-template-columns:1fr}}
            `}</style>

            {restockTarget && (
              <section className="mm-modal" role="dialog" aria-modal="true" aria-labelledby="mm-restock-title">
                <div className="mm-modal-top">
                  <div className="mm-modal-logo" aria-hidden="true">
                    <img src={theme === "dark" ? darkLogo : lightLogo} alt="" draggable="false" />
                  </div>
                  <div><div className="mm-modal-brand">MARGINTRIX</div><h2 className="mm-modal-heading" id="mm-restock-title">Restock product</h2></div>
                </div>
                <form className="mm-modal-body" onSubmit={submitRestock}>
                  <p className="mm-modal-description">Record new units received. Your stock balance and stock movement history will be updated together.</p>
                  <div className="mm-modal-product"><strong>{restockTarget.product_name}</strong><span>Current stock: {restockTarget.quantity} units</span></div>
                  <div className="mm-modal-fields">
                    <div><label htmlFor="mm-restock-quantity">Quantity received</label><input id="mm-restock-quantity" type="number" min="1" step="1" value={restockQuantity} onChange={(event) => setRestockQuantity(event.target.value)} placeholder="e.g. 20" required autoFocus /></div>
                    <div><label htmlFor="mm-restock-cost">Buying cost per unit (₦)</label><input id="mm-restock-cost" type="number" min="0" step="0.01" value={restockUnitCost} onChange={(event) => setRestockUnitCost(event.target.value)} placeholder="Optional" /></div>
                  </div>
                  <p className="mm-modal-hint">Leave the buying cost empty if you do not have it. If entered, Margintrix will update the product's average cost.</p>
                  <div className="mm-modal-actions"><button type="button" className="mm-modal-cancel" onClick={() => setRestockTarget(null)} disabled={saving}>Cancel</button><button type="submit" className="mm-modal-confirm" disabled={saving}>{saving ? "Saving stock..." : "Confirm restock"}</button></div>
                </form>
              </section>
            )}

            {removeTarget && (
              <section className="mm-modal" role="alertdialog" aria-modal="true" aria-labelledby="mm-remove-title">
                <div className="mm-modal-top">
                  <div className="mm-modal-logo" aria-hidden="true">
                    <img src={theme === "dark" ? darkLogo : lightLogo} alt="" draggable="false" />
                  </div>
                  <div><div className="mm-modal-brand">MARGINTRIX · INVENTORY</div><h2 className="mm-modal-heading" id="mm-remove-title">Remove this product?</h2></div>
                </div>
                <div className="mm-modal-body">
                  <p className="mm-modal-description">Are you sure you no longer sell this product and want to remove it from your active inventory?</p>
                  <div className="mm-modal-product"><strong>{removeTarget.product_name}</strong><span>{removeTarget.quantity} units currently recorded · {money(Number(removeTarget.quantity) * Number(removeTarget.selling_price))} stock selling value</span></div>
                  <div className="mm-modal-danger"><strong>Your records will be protected.</strong> The product will disappear from active inventory and sales selection, but previous receipts and stock history will be kept. This action does not erase past business records.</div>
                  <div className="mm-modal-actions"><button type="button" className="mm-modal-cancel" onClick={() => setRemoveTarget(null)} disabled={saving}>Keep product</button><button type="button" className="mm-modal-confirm" onClick={() => deleteInventoryItem(removeTarget)} disabled={saving}>{saving ? "Removing..." : "Yes, remove product"}</button></div>
                </div>
              </section>
            )}
          </div>
        )}

        <footer className="app-footer">
          <strong>Financial clarity for confident business decisions</strong>
          <span>Your business records remain private to your account.</span>
        </footer>
        {["customers", "finance", "suppliers", "people", "payroll", "operations", "enterprise", "integrations", "settings"].includes(page) && (
          <section className="module-preview-page">
            <div className="module-preview-heading"><span className="module-preview-icon">✦</span><div><p className="eyebrow">MARGINTRIX WORKSPACE</p><h1>{allNavItems.find(([id]) => id === page)?.[2] || "Business module"}</h1><p>{modulePreviewContent[page]?.intro}</p></div></div>
            {page === "settings" ? (
              <section className="panel appearance-settings-panel">
                <form className="settings-workspace-form" onSubmit={saveBusinessProfile}>
                  <div><label htmlFor="settings-business-name">Workspace name</label><input id="settings-business-name" value={profileForm.business_name} maxLength={120} onChange={(event) => setProfileForm((previous) => ({ ...previous, business_name: event.target.value }))} required /><small>Shown across your MarginTrix workspace.</small></div>
                  <button type="submit" className="primary-button" disabled={saving}>{saving ? "Saving..." : "Save workspace name"}</button>
                </form>
                <div className="appearance-brand-preview">
                  <img src={theme === "dark" ? darkLogo : lightLogo} alt="MarginTrix logo" />
                  <div><strong>MarginTrix</strong><span>Workspace appearance</span></div>
                </div>
                <div className="appearance-theme-row">
                  <div>
                    <strong>Dark mode</strong>
                    <span>{theme === "dark" ? "On · Easier on the eyes in low light" : "Off · Use the light workspace"}</span>
                  </div>
                  <button
                    type="button"
                    className={`theme-setting-toggle ${theme === "dark" ? "is-dark" : ""}`}
                    role="switch"
                    aria-checked={theme === "dark"}
                    aria-label="Toggle dark mode"
                    onClick={() => setTheme((current) => current === "light" ? "dark" : "light")}
                  >
                    <span />
                  </button>
                </div>
              </section>
            ) : (
              <>
                <div className="module-preview-banner"><div><strong>Module interface preview</strong><p>This dedicated module layout defines its main work areas. Live records, forms, database schema, permissions, approvals and integrations will be connected in the implementation phase.</p></div><span>PREVIEW · NOT LIVE</span></div>
                <div className="module-preview-grid">{(modulePreviewContent[page]?.cards || []).map(([heading, description], index) => <article className="panel" key={heading}><span>{String(index + 1).padStart(2, "0")}</span><h2>{heading}</h2><p>{description}</p></article>)}</div>
                <section className="panel module-preview-next"><div><h2>Implementation status</h2><p>Interface structure prepared. This module is not yet connected to production data.</p></div><span>Database + workflows pending</span></section>
              </>
            )}
          </section>
        )}

      </main>
    </div>
  );
}

function TransactionTable({ items, onDelete }) {
  if (!items.length) {
    return (
      <EmptyState text="No transactions in this period yet. Add your first income or expense entry to get started." />
    );
  }

  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>Date</th>
            <th>Description</th>
            <th>Category</th>
            <th>Type</th>
            <th>Amount</th>
            <th>Audit action</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id}>
              <td>{dateLabel(item.transaction_date)}</td>
              <td><strong>{item.description}</strong></td>
              <td>{item.category || "General"}</td>
              <td>
                <span className={`type-badge ${item.transaction_type}`}>
                  {item.transaction_type === "income" ? "Income" : "Expense"}
                </span>
              </td>
              <td className={item.transaction_type === "income" ? "income-value" : "expense-value"}>
                {item.transaction_type === "income" ? "+" : "−"}
                {money(item.amount)}
              </td>
              <td>
                <button
                  type="button"
                  className="outline-button"
                  onClick={() => onDelete(item.id)}
                  aria-label={`Record a reversal for ${item.description}`}
                >
                  Reverse
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ReportMetrics({ totals }) {
  return (
    <div className="metrics report-metrics">
      <article className="metric-card">
        <span>Revenue</span>
        <h2>{money(totals.revenue)}</h2>
      </article>
      <article className="metric-card">
        <span>Expenses</span>
        <h2>{money(totals.expenses)}</h2>
      </article>
      <article className="metric-card">
        <span>Profit / loss</span>
        <h2 className={totals.profit < 0 ? "negative" : ""}>
          {money(totals.profit)}
        </h2>
      </article>
      <article className="metric-card">
        <span>Profit margin</span>
        <h2>{totals.margin.toFixed(2)}%</h2>
      </article>
    </div>
  );
}

function EmptyState({ text }) {
  return <div className="empty-state">{text}</div>;
}

export default App;