
require("dotenv").config();

const jwt = require("jsonwebtoken");
const express = require("express");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const db = require("./database");

if (!process.env.JWT_SECRET) {
  throw new Error("JWT_SECRET is missing. Add it to backend/.env.");
}

const app = express();
const PORT = 5000;

app.use(cors());
app.use(express.json({ limit: "10kb" }));

// Home
app.get("/", (req, res) => {
  res.send("MARGINTRIX backend is running!");
});

// API health
app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    message: "MARGINTRIX API is working",
  });
});

// Register a new user
app.post("/api/auth/register", async (req, res) => {
  const { fullName, email, password } = req.body;

  if (
    typeof fullName !== "string" ||
    typeof email !== "string" ||
    typeof password !== "string"
  ) {
    return res.status(400).json({
      success: false,
      message: "Please provide your name, email, and password.",
    });
  }

  const name = fullName.trim();
  const normalizedEmail = email.trim().toLowerCase();

  if (name.length < 2 || name.length > 100) {
    return res.status(400).json({
      success: false,
      message: "Your name must be between 2 and 100 characters.",
    });
  }

  if (
    normalizedEmail.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)
  ) {
    return res.status(400).json({
      success: false,
      message: "Please enter a valid email address.",
    });
  }

  if (password.length < 8 || password.length > 72) {
    return res.status(400).json({
      success: false,
      message: "Your password must be between 8 and 72 characters.",
    });
  }

  try {
    const passwordHash = await bcrypt.hash(password, 12);

    const result = db.prepare(`
      INSERT INTO users (full_name, email, password_hash)
      VALUES (?, ?, ?)
    `).run(name, normalizedEmail, passwordHash);

    return res.status(201).json({
      success: true,
      message: "Account created successfully.",
      user: {
        id: result.lastInsertRowid,
        fullName: name,
        email: normalizedEmail,
      },
    });
  } catch (error) {
    if (error.code === "SQLITE_CONSTRAINT_UNIQUE") {
      return res.status(409).json({
        success: false,
        message: "An account with this email already exists.",
      });
    }

    console.error("Registration failed:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to create your account right now.",
    });
  }
});

// Authentication middleware
function authenticateToken(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({
      success: false,
      message: "Please log in to access your financial records.",
    });
  }

  const token = authHeader.split(" ")[1];

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET, {
      issuer: "margintrix-api",
      audience: "margintrix-app",
    });

    if (!Number.isSafeInteger(decoded.userId) || decoded.userId < 1) {
      return res.status(401).json({
        success: false,
        message: "Invalid login token. Please log in again.",
      });
    }

    req.userId = decoded.userId;
    next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: "Your login session is invalid or has expired. Please log in again.",
    });
  }
}

// Log in an existing user
app.post("/api/auth/login", async (req, res) => {
  const { email, password } = req.body;

  if (
    typeof email !== "string" ||
    typeof password !== "string" ||
    !email.trim() ||
    !password
  ) {
    return res.status(400).json({
      success: false,
      message: "Please enter your email and password.",
    });
  }

  try {
    const normalizedEmail = email.trim().toLowerCase();

    const user = db.prepare(`
      SELECT id, full_name, email, password_hash
      FROM users
      WHERE email = ?
    `).get(normalizedEmail);

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password.",
      });
    }

    const passwordMatches = await bcrypt.compare(
      password,
      user.password_hash
    );

    if (!passwordMatches) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password.",
      });
    }

    const token = jwt.sign(
      { userId: user.id },
      process.env.JWT_SECRET,
      {
        expiresIn: "2h",
        issuer: "margintrix-api",
        audience: "margintrix-app",
      }
    );

    return res.json({
      success: true,
      message: "Login successful.",
      token,
      user: {
        id: user.id,
        fullName: user.full_name,
        email: user.email,
      },
    });
  } catch (error) {
    console.error("Login failed:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to log in right now.",
    });
  }
});

// Calculate profit and profit margin
app.post("/api/calculate", (req, res) => {
  const { revenue, expenses } = req.body;

  if (
    typeof revenue !== "number" ||
    typeof expenses !== "number" ||
    !Number.isFinite(revenue) ||
    !Number.isFinite(expenses) ||
    revenue < 0 ||
    expenses < 0
  ) {
    return res.status(400).json({
      success: false,
      message: "Enter valid, non-negative numbers.",
    });
  }

  const profit = revenue - expenses;
  const margin = revenue > 0 ? (profit / revenue) * 100 : 0;

  return res.json({
    success: true,
    revenue,
    expenses,
    profit,
    margin: Number(margin.toFixed(2)),
  });
});

// Save a record for the authenticated user
app.post("/api/records", authenticateToken, (req, res) => {
  const { businessName, revenue, expenses } = req.body;

  if (
    typeof businessName !== "string" ||
    !businessName.trim() ||
    businessName.trim().length > 100 ||
    typeof revenue !== "number" ||
    typeof expenses !== "number" ||
    !Number.isFinite(revenue) ||
    !Number.isFinite(expenses) ||
    revenue < 0 ||
    expenses < 0
  ) {
    return res.status(400).json({
      success: false,
      message: "Enter a business name and valid, non-negative financial figures.",
    });
  }

  const profit = revenue - expenses;
  const margin = revenue > 0 ? (profit / revenue) * 100 : 0;

  try {
    const result = db.prepare(`
      INSERT INTO financial_records
        (user_id, business_name, revenue, expenses, profit, margin)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      req.userId,
      businessName.trim(),
      revenue,
      expenses,
      profit,
      Number(margin.toFixed(2))
    );

    const record = db.prepare(`
      SELECT *
      FROM financial_records
      WHERE id = ? AND user_id = ?
    `).get(result.lastInsertRowid, req.userId);

    return res.status(201).json({
      success: true,
      message: "Financial record saved successfully.",
      record,
    });
  } catch (error) {
    console.error("Failed to save financial record:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to save the financial record.",
    });
  }
});

// Retrieve only the authenticated user's records
app.get("/api/records", authenticateToken, (req, res) => {
  try {
    const records = db.prepare(`
      SELECT *
      FROM financial_records
      WHERE user_id = ?
      ORDER BY created_at DESC, id DESC
    `).all(req.userId);

    return res.json({
      success: true,
      count: records.length,
      records,
    });
  } catch (error) {
    console.error("Failed to retrieve financial records:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve financial records.",
    });
  }
});

// Start server
app.listen(PORT, () => {
  console.log(`MARGINTRIX server running on http://localhost:${PORT}`);
});
