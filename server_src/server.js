// SnapSave server: a REST API (Express) + the web page, with all data kept in one JSON file.
const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const app = express();
const HOST = '127.0.0.1'; // the Android emulator reaches this address as 10.0.2.2
const PORT = 3000;
const DATA_FILE = path.join(__dirname, 'data.json');
const MAX_PRICE = 10000000; // highest price of one item
const MAX_BUDGET = 1000000000;
const CATEGORIES = ['Food', 'Drinks', 'Transport', 'Groceries', 'Shopping', 'Other'];

// ---------- Data storage (one JSON file) ----------
// Load the data when the server starts. The first time, start with empty lists.
let db = { users: [], expenses: [], budgets: [], nextUserId: 1, nextExpenseId: 1 };
if (fs.existsSync(DATA_FILE)) db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));

// Write the whole db back to the file after every change.
function save() {
  fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2));
}

if (!fs.existsSync(DATA_FILE)) save(); // create data.json if it is missing

// Login tokens: token -> userId. Kept in memory only, so after a server restart everyone logs in again.
const tokens = new Map();

// ---------- Response helpers ----------
// Every response has the same shape: { success: true, data } or { success: false, error }.
function ok(res, data, status = 200) {
  res.status(status).json({ success: true, data });
}
function fail(res, status, error) {
  res.status(status).json({ success: false, error });
}

// ---------- Small helpers ----------
const isMonth = (s) => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s); // "2026-12", month 01 to 12

// "2026-12-04". JavaScript turns 2026-02-31 into 2026-03-03, so a date is real only if it stays the same.
function isDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const date = new Date(s);
  return !isNaN(date) && date.toISOString().startsWith(s);
}

const round2 = (n) => Math.round(n * 100) / 100; // avoid 0.1 + 0.2 = 0.30000000000000004

// Accept a number or a text like "1000" (Android sends the budget as text). Anything else, like null, gives NaN.
function toNumber(x) {
  const isText = typeof x === 'string' && x.trim() !== '';
  return typeof x === 'number' || isText ? Number(x) : NaN;
}

// Hide the owner id: the client only sees { id, store, category, date, items, total }.
function toPublic(expense) {
  const { userId, ...rest } = expense;
  return rest;
}

// Find an expense by :id that belongs to the logged-in user (other users' expenses are "not found").
function findOwnExpense(req) {
  return db.expenses.find((e) => e.id === Number(req.params.id) && e.userId === req.userId);
}

// All expenses of one user in one month ("2026-12" matches dates "2026-12-xx").
function monthExpenses(userId, month) {
  return db.expenses.filter((e) => e.userId === userId && e.date.startsWith(month));
}

// Add up one number field of a list, e.g. sum(items, 'price') or sum(expenses, 'total').
function sum(list, field) {
  return round2(list.reduce((total, x) => total + x[field], 0));
}

function getBudget(userId, month) {
  const b = db.budgets.find((b) => b.userId === userId && b.month === month);
  return b ? b.amount : 0;
}

// Check the expense sent by a client. Returns an error text, or null if everything is fine.
function checkExpense(body) {
  if (typeof body.store !== 'string' || !body.store.trim()) return 'store is required';
  if (!CATEGORIES.includes(body.category)) return 'category must be one of: ' + CATEGORIES.join(', ');
  if (!isDate(body.date)) return 'date must be YYYY-MM-DD';
  if (!Array.isArray(body.items) || body.items.length === 0) return 'add at least one item';
  for (const item of body.items) {
    if (typeof item?.name !== 'string' || !item.name.trim()) return 'every item needs a name';
    const price = round2(toNumber(item.price));
    if (!(price > 0 && price <= MAX_PRICE)) return 'every item needs a price from 0.01 to 10,000,000';
  }
  return null;
}

// Pick the fields we store. The server calculates the total, so a client can never send a wrong one.
function readExpense(body) {
  const items = body.items.map((item) => ({ name: item.name.trim(), price: round2(toNumber(item.price)) }));
  return { store: body.store.trim(), category: body.category, date: body.date, items, total: sum(items, 'price') };
}

// ---------- Middleware ----------
app.use(express.json()); // turn a JSON request body into req.body
app.use(express.static(path.join(__dirname, 'public'))); // serve index.html and app.js

// Auth middleware: read "Authorization: Bearer <token>" and find the user.
function auth(req, res, next) {
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  if (!tokens.has(token)) return fail(res, 401, 'Not logged in (missing or invalid token)');
  req.userId = tokens.get(token);
  req.token = token;
  next();
}

// ---------- 1-3. Auth ----------
app.post('/api/auth/register', (req, res) => {
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string' || !username || !password)
    return fail(res, 400, 'username and password are required');
  if (db.users.some((u) => u.username === username)) return fail(res, 409, 'username already exists');

  const user = { id: db.nextUserId++, username, password }; // plain-text password: demo only!
  db.users.push(user);
  save();
  ok(res, { userId: user.id, username }, 201);
});

app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return fail(res, 400, 'username and password are required');
  const user = db.users.find((u) => u.username === username && u.password === password);
  if (!user) return fail(res, 401, 'wrong username or password');

  const token = crypto.randomBytes(16).toString('hex'); // random 32-character token
  tokens.set(token, user.id);
  ok(res, { token, username });
});

app.post('/api/auth/logout', auth, (req, res) => {
  tokens.delete(req.token);
  ok(res, { message: 'logged out' });
});

// ---------- 4-8. Expenses ----------
app.get('/api/expenses', auth, (req, res) => {
  const { month, category } = req.query;
  if (month !== undefined && !isMonth(month)) return fail(res, 400, 'month must be YYYY-MM');

  let list = db.expenses.filter((e) => e.userId === req.userId);
  if (month) list = list.filter((e) => e.date.startsWith(month));
  if (category) list = list.filter((e) => e.category === category);
  list.sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id); // newest first
  ok(res, list.map(toPublic));
});

app.get('/api/expenses/:id', auth, (req, res) => {
  const expense = findOwnExpense(req);
  if (!expense) return fail(res, 404, 'expense not found');
  ok(res, toPublic(expense));
});

app.post('/api/expenses', auth, (req, res) => {
  const body = req.body || {};
  const error = checkExpense(body);
  if (error) return fail(res, 400, error);

  const expense = { id: db.nextExpenseId++, userId: req.userId, ...readExpense(body) };
  db.expenses.push(expense);
  save();
  ok(res, toPublic(expense), 201);
});

app.put('/api/expenses/:id', auth, (req, res) => {
  const expense = findOwnExpense(req);
  if (!expense) return fail(res, 404, 'expense not found');
  const body = req.body || {};
  const error = checkExpense(body);
  if (error) return fail(res, 400, error);

  Object.assign(expense, readExpense(body)); // id and userId stay the same
  save();
  ok(res, toPublic(expense));
});

app.delete('/api/expenses/:id', auth, (req, res) => {
  const expense = findOwnExpense(req);
  if (!expense) return fail(res, 404, 'expense not found');

  db.expenses = db.expenses.filter((e) => e !== expense);
  save();
  ok(res, { deletedId: expense.id });
});

// ---------- 9-10. Budget ----------
app.get('/api/budget', auth, (req, res) => {
  const { month } = req.query;
  if (!isMonth(month)) return fail(res, 400, 'month must be YYYY-MM');

  const budget = getBudget(req.userId, month);
  const spent = sum(monthExpenses(req.userId, month), 'total');
  const percentUsed = budget > 0 ? Math.round((spent / budget) * 100) : 0;
  ok(res, { month, budget, spent, remaining: round2(budget - spent), percentUsed });
});

app.put('/api/budget', auth, (req, res) => {
  const { month, amount } = req.body || {};
  if (!isMonth(month)) return fail(res, 400, 'month must be YYYY-MM');
  const newBudget = toNumber(amount);
  if (!(newBudget >= 0 && newBudget <= MAX_BUDGET))
    return fail(res, 400, 'budget must be a number from 0 to 1,000,000,000');

  // Update this month's budget if it exists, otherwise add a new one.
  let b = db.budgets.find((b) => b.userId === req.userId && b.month === month);
  if (!b) {
    b = { userId: req.userId, month, amount: 0 };
    db.budgets.push(b);
  }
  b.amount = newBudget;
  save();
  ok(res, { month, budget: b.amount });
});

// ---------- Errors ----------
// Unknown /api route -> 404 in our JSON format.
app.use('/api', (req, res) => fail(res, 404, 'API route not found'));

// Any thrown error (for example a bad JSON body) -> JSON error instead of an HTML page.
app.use((err, req, res, next) => {
  fail(res, err.status || 500, err.message);
});

app.listen(PORT, HOST, () => console.log(`SnapSave server running at http://${HOST}:${PORT}`));
