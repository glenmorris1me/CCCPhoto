\
require("dotenv").config();

const path = require("path");
const fs = require("fs");
const express = require("express");
const session = require("express-session");
const SQLiteStore = require("connect-sqlite3")(session);
const helmet = require("helmet");
const multer = require("multer");
const bcrypt = require("bcrypt");
const Database = require("better-sqlite3");
const Stripe = require("stripe");

const app = express();
const db = new Database(path.join(__dirname, "data", "club.db"));
const stripe = process.env.STRIPE_SECRET_KEY ? Stripe(process.env.STRIPE_SECRET_KEY) : null;

const UPLOAD_DIR = path.join(__dirname, "public", "uploads");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(path.join(__dirname, "data"), { recursive: true });

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      ...helmet.contentSecurityPolicy.getDefaultDirectives(),
      "img-src": ["'self'", "data:", "blob:"],
      "script-src": ["'self'", "https://js.stripe.com"],
      "frame-src": ["https://js.stripe.com", "https://hooks.stripe.com"]
    }
  }
}));
app.use(express.urlencoded({ extended: true }));
app.use(express.json({
  verify: (req, res, buf) => { req.rawBody = buf; }
}));
app.use(express.static(path.join(__dirname, "public")));

app.use(session({
  store: new SQLiteStore({ db: "sessions.sqlite", dir: path.join(__dirname, "data") }),
  secret: process.env.SESSION_SECRET || "dev-only-change-me",
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax" }
}));

const allowedMimeTypes = new Set([
  "image/jpeg", "image/png", "image/gif", "image/webp", "image/bmp", "image/tiff",
  "image/heic", "image/heif", "image/svg+xml"
]);

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const safe = file.originalname.replace(/[^a-z0-9.\-_]/gi, "_").toLowerCase();
    cb(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}-${safe}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (!allowedMimeTypes.has(file.mimetype)) return cb(new Error("Unsupported image format."));
    cb(null, true);
  }
});

function currentUser(req) {
  if (!req.session.userId) return null;
  return db.prepare("SELECT id, name, email, is_paid, paid_until, is_admin FROM users WHERE id = ?")
    .get(req.session.userId);
}

function requireLogin(req, res, next) {
  const user = currentUser(req);
  if (!user) return res.redirect("/login");
  req.user = user;
  next();
}

function requirePaid(req, res, next) {
  const today = new Date().toISOString().slice(0, 10);
  if (!req.user.is_paid || !req.user.paid_until || req.user.paid_until < today) {
    return res.redirect("/dues");
  }
  next();
}

app.use((req, res, next) => {
  res.locals.user = currentUser(req);
  res.locals.flash = req.session.flash;
  delete req.session.flash;
  next();
});

app.get("/", (req, res) => {
  const photos = db.prepare(`
    SELECT photos.*, users.name AS member_name
    FROM photos JOIN users ON users.id = photos.user_id
    ORDER BY photos.created_at DESC LIMIT 12
  `).all();
  res.render("home", { photos });
});

app.get("/register", (req, res) => res.render("register"));

app.post("/register", async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password || password.length < 8) {
    req.session.flash = "Please provide a name, email, and password of at least 8 characters.";
    return res.redirect("/register");
  }

  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email.toLowerCase());
  if (existing) {
    req.session.flash = "An account already exists for that email.";
    return res.redirect("/login");
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const result = db.prepare(`
    INSERT INTO users (name, email, password_hash, is_paid, paid_until, created_at)
    VALUES (?, ?, ?, 0, NULL, datetime('now'))
  `).run(name.trim(), email.toLowerCase().trim(), passwordHash);

  req.session.userId = result.lastInsertRowid;
  res.redirect("/dues");
});

app.get("/login", (req, res) => res.render("login"));

app.post("/login", async (req, res) => {
  const user = db.prepare("SELECT * FROM users WHERE email = ?").get((req.body.email || "").toLowerCase());
  if (!user || !(await bcrypt.compare(req.body.password || "", user.password_hash))) {
    req.session.flash = "Incorrect email or password.";
    return res.redirect("/login");
  }
  req.session.userId = user.id;
  res.redirect("/gallery");
});

app.post("/logout", (req, res) => {
  req.session.destroy(() => res.redirect("/"));
});

app.get("/dues", requireLogin, (req, res) => {
  res.render("dues", { stripeEnabled: Boolean(stripe && process.env.STRIPE_PRICE_ID) });
});

app.post("/dues/demo-paid", requireLogin, (req, res) => {
  const paidUntil = new Date();
  paidUntil.setFullYear(paidUntil.getFullYear() + 1);
  db.prepare("UPDATE users SET is_paid = 1, paid_until = ? WHERE id = ?")
    .run(paidUntil.toISOString().slice(0, 10), req.user.id);
  req.session.flash = "Demo payment recorded. For production, configure Stripe.";
  res.redirect("/gallery");
});

app.post("/create-checkout-session", requireLogin, async (req, res) => {
  if (!stripe || !process.env.STRIPE_PRICE_ID) return res.status(400).send("Stripe is not configured.");

  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    line_items: [{ price: process.env.STRIPE_PRICE_ID, quantity: 1 }],
    customer_email: req.user.email,
    success_url: `${process.env.BASE_URL}/payment-success`,
    cancel_url: `${process.env.BASE_URL}/dues`,
    metadata: { userId: String(req.user.id) }
  });
  res.redirect(303, session.url);
});

app.get("/payment-success", requireLogin, (req, res) => {
  req.session.flash = "Thanks! Your payment may take a moment to confirm.";
  res.redirect("/gallery");
});

app.post("/stripe-webhook", express.raw({ type: "application/json" }), (req, res) => {
  if (!stripe || !process.env.STRIPE_WEBHOOK_SECRET) return res.sendStatus(200);

  let event;
  try {
    event = stripe.webhooks.constructEvent(req.rawBody, req.headers["stripe-signature"], process.env.STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  if (event.type === "checkout.session.completed") {
    const checkout = event.data.object;
    const userId = Number(checkout.metadata.userId);
    const paidUntil = new Date();
    paidUntil.setFullYear(paidUntil.getFullYear() + 1);
    db.prepare("UPDATE users SET is_paid = 1, paid_until = ? WHERE id = ?")
      .run(paidUntil.toISOString().slice(0, 10), userId);
  }

  res.sendStatus(200);
});

app.get("/gallery", requireLogin, requirePaid, (req, res) => {
  const photos = db.prepare(`
    SELECT photos.*, users.name AS member_name
    FROM photos JOIN users ON users.id = photos.user_id
    ORDER BY photos.created_at DESC
  `).all();
  res.render("gallery", { photos });
});

app.get("/upload", requireLogin, requirePaid, (req, res) => res.render("upload"));

app.post("/upload", requireLogin, requirePaid, upload.single("photo"), (req, res) => {
  if (!req.file) {
    req.session.flash = "Choose a photo to upload.";
    return res.redirect("/upload");
  }
  db.prepare(`
    INSERT INTO photos (user_id, title, caption, filename, original_name, mime_type, created_at)
    VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
  `).run(
    req.user.id,
    req.body.title || req.file.originalname,
    req.body.caption || "",
    req.file.filename,
    req.file.originalname,
    req.file.mimetype
  );
  res.redirect("/gallery");
});

app.post("/photos/:id/delete", requireLogin, requirePaid, (req, res) => {
  const photo = db.prepare("SELECT * FROM photos WHERE id = ?").get(req.params.id);
  if (!photo) return res.redirect("/gallery");
  if (photo.user_id !== req.user.id && !req.user.is_admin) return res.status(403).send("Not allowed.");

  db.prepare("DELETE FROM photos WHERE id = ?").run(photo.id);
  try { fs.unlinkSync(path.join(UPLOAD_DIR, photo.filename)); } catch {}
  res.redirect("/gallery");
});

app.use((err, req, res, next) => {
  req.session.flash = err.message || "Something went wrong.";
  res.redirect("back");
});

app.listen(process.env.PORT || 3000, () => {
  console.log(`Cheltenham Camera Club running at http://localhost:${process.env.PORT || 3000}`);
});
