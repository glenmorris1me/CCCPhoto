\
const path = require("path");
const fs = require("fs");
const Database = require("better-sqlite3");
const bcrypt = require("bcrypt");

fs.mkdirSync(path.join(__dirname, "..", "data"), { recursive: true });
const db = new Database(path.join(__dirname, "..", "data", "club.db"));

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  is_paid INTEGER NOT NULL DEFAULT 0,
  paid_until TEXT,
  is_admin INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  caption TEXT,
  filename TEXT NOT NULL,
  original_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY(user_id) REFERENCES users(id)
);
`);

(async () => {
  const adminEmail = "admin@cheltenhamcameraclub.org";
  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(adminEmail);
  if (!existing) {
    const hash = await bcrypt.hash("ChangeThisPassword123!", 12);
    const paidUntil = new Date();
    paidUntil.setFullYear(paidUntil.getFullYear() + 10);
    db.prepare(`
      INSERT INTO users (name, email, password_hash, is_paid, paid_until, is_admin, created_at)
      VALUES (?, ?, ?, 1, ?, 1, datetime('now'))
    `).run("Club Admin", adminEmail, hash, paidUntil.toISOString().slice(0, 10));
    console.log("Created admin user:");
    console.log("  email: admin@cheltenhamcameraclub.org");
    console.log("  password: ChangeThisPassword123!");
  }
  console.log("Database initialized.");
})();
