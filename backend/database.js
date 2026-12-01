
const Database = require("better-sqlite3");
const path = require("path");

const databasePath = path.join(__dirname, "marginmind.db");
const db = new Database(databasePath);

db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

// Create the users table.
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL COLLATE NOCASE UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )
`);

// Create the financial records table if it doesn't exist.
db.exec(`
  CREATE TABLE IF NOT EXISTS financial_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    business_name TEXT NOT NULL,
    revenue REAL NOT NULL,
    expenses REAL NOT NULL,
    profit REAL NOT NULL,
    margin REAL NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )
`);

// Safely add user_id to an existing table if missing.
const columns = db.pragma("table_info(financial_records)");
const hasUserId = columns.some(
  (column) => column.name === "user_id"
);

if (!hasUserId) {
  db.exec(`
    ALTER TABLE financial_records
    ADD COLUMN user_id INTEGER REFERENCES users(id) ON DELETE CASCADE
  `);
}

console.log("MARGINTRIX database connected successfully!");

module.exports = db;
