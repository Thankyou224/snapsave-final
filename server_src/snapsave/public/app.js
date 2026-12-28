// SnapSave front-end (plain JavaScript).
// It talks to the server with fetch() (HTTP + JSON), and, only inside Electron,
// to the desktop features through window.electronAPI (IPC).

let token = null; // login token from the server, sent in every request
let username = null;
let editingId = null; // id of the expense being edited, null = adding a new one
let currentExpenses = []; // expenses shown for the selected month (used by Export CSV)
let currentBudget = null; // last budget info, used to see if a new expense crosses 80% / 100%
let lastData = ''; // last data drawn on the page, so we only redraw when something changed
const OLD_ANSWER = new Error('old answer'); // thrown when an answer arrives after a logout, and then ignored
let offline = false; // true while the 2-second refresh cannot reach the server

const isElectron = !!window.electronAPI; // preload.js creates window.electronAPI only in Electron
const $ = (id) => document.getElementById(id);

// ---------- Talking to the server ----------
// Send one HTTP request and return the "data" part, or throw an error with the server's message.
async function api(method, url, body) {
  const startToken = token; // to see if the user logged out while we were waiting
  const options = { method, headers: {} };
  if (token) options.headers.Authorization = 'Bearer ' + token;
  if (body) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(url, options);
  } catch {
    if (token !== startToken) throw OLD_ANSWER;
    throw new Error('Cannot reach the server. Run "npm start" in server_src/snapsave and open http://127.0.0.1:3000');
  }
  const json = await res.json();
  if (token !== startToken) throw OLD_ANSWER; // before the 401 check: it must not log out the next user
  if (res.status === 401 && token) showLogin(); // the server restarted and forgot our token
  if (!json.success) throw new Error(json.error);
  return json.data;
}

// Show a message bar at the top of the page (we don't use alert(): its buttons follow the browser's language).
function showMessage(text, isError) {
  $('message').textContent = text;
  $('message').className = isError ? 'error' : 'info';
  $('message').hidden = !text;
}

// Run an action and show any error in the message bar.
async function run(action) {
  showMessage('');
  try {
    await action();
  } catch (err) {
    if (err !== OLD_ANSWER) showMessage(err.message, true);
  }
}

// Write one line to the Electron log file (does nothing in a normal browser).
function log(...parts) {
  if (isElectron) window.electronAPI.writeLog(['user=' + username, ...parts]);
}

// Make user text safe to put inside HTML (stops <script> in a store name from running).
function esc(text) {
  const div = document.createElement('div');
  div.textContent = text ?? '';
  return div.innerHTML;
}

// 1090 -> "NT$1,090"
function money(n) {
  return 'NT$' + n.toLocaleString('en-US');
}

// "2026-12-22" -> "22 Dec"
function shortDate(date) {
  return new Date(date + 'T00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

// ---------- Login / register / logout ----------
function showLogin() {
  token = null;
  // The next user must not see anything of this user.
  resetForm();
  currentExpenses = [];
  currentBudget = null;
  lastData = '';
  $('expenseRows').innerHTML = '';
  $('spent').textContent = '';
  $('budgetText').textContent = '';
  $('budgetBar').style.width = '0';
  $('budgetForm').hidden = true;
  $('logBox').hidden = true;
  $('appBox').hidden = true;
  $('loginBox').hidden = false;
}

async function login() {
  const data = await api('POST', '/api/auth/login', { username: $('username').value, password: $('password').value });
  token = data.token;
  username = data.username;
  log('LOGIN');
  $('password').value = '';
  $('loginBox').hidden = true;
  $('appBox').hidden = false;
  await loadAll();
}

$('loginForm').onsubmit = (e) => {
  e.preventDefault(); // stop the browser from reloading the page
  run(login);
};

$('registerBtn').onclick = () =>
  run(async () => {
    const data = await api('POST', '/api/auth/register', { username: $('username').value, password: $('password').value });
    username = data.username; // log() writes this name
    log('REGISTER');
    await login(); // log in right after registering
  });

$('logoutBtn').onclick = () =>
  run(async () => {
    log('LOGOUT');
    const request = api('POST', '/api/auth/logout'); // sent with the old token
    showLogin(); // do not wait for the answer: the server may be down
    await request;
  });

// ---------- Load and show data for the selected month ----------
async function loadAll() {
  const month = $('month').value;
  // Two requests at the same time.
  const [expenses, budget] = await Promise.all([
    api('GET', '/api/expenses?month=' + month),
    api('GET', '/api/budget?month=' + month),
  ]);
  if (month !== $('month').value) return; // the user picked another month while we were waiting

  const data = JSON.stringify([expenses, budget]);
  if (data === lastData) return; // nothing changed
  lastData = data;
  currentExpenses = expenses;
  currentBudget = budget;
  showBudget(budget);
  showExpenses(expenses);
}

// Every 2 seconds, get changes made in the other clients. This never touches the form being typed in.
setInterval(async () => {
  if (!token) return;
  try {
    await loadAll();
    if (offline) showMessage(''); // the server is back
    offline = false;
  } catch (err) {
    if (err === OLD_ANSWER) return;
    offline = true;
    showMessage(err.message, true);
  }
}, 2000);

function showBudget(b) {
  $('spent').textContent = money(b.spent);
  $('budgetText').textContent = !b.budget
    ? 'No budget set'
    : b.remaining >= 0
      ? `${money(b.remaining)} left of ${money(b.budget)} budget`
      : `${money(-b.remaining)} over ${money(b.budget)} budget`;
  $('budgetBar').style.width = Math.min(b.percentUsed, 100) + '%';
  $('budgetBar').classList.toggle('over', b.remaining < 0);
}

function showExpenses(expenses) {
  $('expenseRows').innerHTML = expenses
    .map(
      (e) => `<li>
        <div class="row"><b>${esc(e.store)}</b><b>${money(e.total)}</b></div>
        <div class="row">
          <span class="details">${shortDate(e.date)}, ${e.category}: ${esc(e.items.map((item) => item.name).join(', '))}</span>
          <span>
            <button class="link" onclick="editExpense(${e.id})">Edit</button>
            <button class="link" onclick="deleteExpense(${e.id}, this)">Delete</button>
          </span>
        </div>
      </li>`
    )
    .join('') || '<li class="details">No expenses this month yet</li>';
}

$('month').onchange = () => {
  $('budgetForm').hidden = true; // it was opened for the other month
  run(loadAll);
};

// ---------- Budget ----------
$('editBudgetBtn').onclick = () => {
  $('budgetForm').hidden = !$('budgetForm').hidden;
  $('budgetAmount').value = currentBudget?.budget || '';
  $('budgetAmount').focus();
};

$('budgetForm').onsubmit = (e) => {
  e.preventDefault();
  run(async () => {
    const saved = await api('PUT', '/api/budget', { month: $('month').value, amount: Number($('budgetAmount').value) });
    log('SET_BUDGET', 'month=' + saved.month, saved.budget + ' NTD');
    $('budgetForm').hidden = true;
    await loadAll();
  });
};

// ---------- Expense form ----------
// Add one item row (name + price) to the form.
function addItemRow(name = '', price = '') {
  const row = document.createElement('div');
  row.className = 'item';
  row.innerHTML = `
    <input class="field" placeholder="Item" aria-label="Item name">
    <input class="field" type="number" min="0.01" step="0.01" placeholder="Price" aria-label="Item price">
    <button class="link" type="button" aria-label="Remove item">✕</button>`;
  row.children[0].value = name;
  row.children[1].value = price;
  row.children[2].onclick = () => {
    row.remove();
    if (!$('items').children.length) addItemRow(); // always keep one row to type in
    updateForm();
  };
  $('items').append(row);
}
$('addItemBtn').onclick = () => {
  addItemRow();
  $('items').lastChild.children[0].focus();
};

// Read the item rows. Empty rows are skipped.
function readItems() {
  return [...$('items').children]
    .map((row) => ({ name: row.children[0].value.trim(), price: Number(row.children[1].value) }))
    .filter((item) => item.name || item.price);
}

// Show the picked date and the total so far. (Only a preview: the server calculates the real total.)
function updateForm() {
  $('dateText').textContent = $('date').value ? shortDate($('date').value) : 'Pick a date';
  const total = readItems().reduce((sum, item) => sum + item.price, 0);
  $('saveBtn').textContent = 'Save · ' + money(Math.round(total * 100) / 100);
}
$('expenseForm').oninput = updateForm;
$('date').onclick = () => $('date').showPicker(); // open the calendar from anywhere on the pill

// ---------- Add / edit / delete expense ----------
$('expenseForm').onsubmit = async (e) => {
  e.preventDefault();
  $('saveBtn').disabled = true; // a double click must not save twice
  await run(async () => {
    const body = {
      store: $('store').value,
      category: $('expenseForm').category.value,
      date: $('date').value,
      items: readItems(),
    };
    const isAdd = !editingId; // resetForm() clears editingId
    const before = currentBudget?.spent;
    const sameMonth = $('month').value === body.date.slice(0, 7);
    let saved;
    if (editingId) {
      saved = await api('PUT', '/api/expenses/' + editingId, body);
      log('EDIT_EXPENSE', 'id=' + saved.id, saved.total + ' NTD', saved.category);
    } else {
      saved = await api('POST', '/api/expenses', body);
      log('ADD_EXPENSE', 'id=' + saved.id, saved.total + ' NTD', saved.category);
    }
    resetForm(); // it is saved: if loadAll() fails, saving again must not make a duplicate
    const savedMonth = saved.date.slice(0, 7);
    if ($('month').value !== savedMonth) $('budgetForm').hidden = true; // it was opened for the other month
    $('month').value = savedMonth; // show the month of this expense, so the user sees it in the list
    await loadAll();
    if (isAdd && sameMonth) checkBudgetAlert(before, currentBudget);
  });
  $('saveBtn').disabled = false;
};

// Show a desktop notification when this expense made spending reach 80% of the budget, or go over the budget.
// "before" is the amount spent before this expense. We compare amounts, because percentUsed is rounded.
// We do not use budget * 0.8, because 3 * 0.8 is 2.4000000000000004 in JavaScript.
function checkBudgetAlert(before, { spent, budget }) {
  if (!isElectron || !budget) return;
  const text = `You spent ${spent} of ${budget} NTD.`;
  if (before <= budget && spent > budget) {
    window.electronAPI.notifyBudget('SnapSave: over budget!', text);
  } else if (Math.round(before * 100) < Math.round(budget * 80) && Math.round(spent * 100) >= Math.round(budget * 80)) {
    window.electronAPI.notifyBudget('SnapSave: 80% of budget used', text);
  }
}

// Called by the Edit button: copy the expense into the form and switch to "edit" mode.
function editExpense(id) {
  const e = currentExpenses.find((x) => x.id === id);
  editingId = id;
  $('store').value = e.store;
  $('expenseForm').category.value = e.category;
  $('date').value = e.date;
  $('items').innerHTML = '';
  e.items.forEach((item) => addItemRow(item.name, item.price));
  updateForm();
  $('formTitle').textContent = 'Edit expense';
  $('cancelEditBtn').hidden = false;
  $('store').focus();
}

function resetForm() {
  editingId = null;
  $('expenseForm').reset();
  $('items').innerHTML = '';
  addItemRow();
  $('date').value = today();
  $('formTitle').textContent = 'Add expense';
  $('cancelEditBtn').hidden = true;
  updateForm();
}
$('cancelEditBtn').onclick = resetForm;

// First click turns the button into "Sure?", second click deletes (instead of confirm(), which isn't always English).
function deleteExpense(id, button) {
  if (button.textContent !== 'Sure?') {
    button.textContent = 'Sure?';
    setTimeout(() => (button.textContent = 'Delete'), 3000); // not clicked again: change it back
    return;
  }
  run(async () => {
    await api('DELETE', '/api/expenses/' + id);
    log('DELETE_EXPENSE', 'id=' + id);
    if (id === editingId) resetForm(); // it was open in the form
    await loadAll();
  });
}

// ---------- Electron-only features (IPC) ----------
$('exportBtn').onclick = () =>
  run(async () => {
    const savedPath = await window.electronAPI.exportCsv($('month').value, currentExpenses);
    if (!savedPath) return; // user cancelled the save dialog
    log('EXPORT_CSV', 'month=' + $('month').value, currentExpenses.length + ' rows');
    showMessage('Saved to ' + savedPath, false);
  });

$('viewLogBtn').onclick = () =>
  run(async () => {
    const allLines = (await window.electronAPI.readLog()).split('\n');
    // The log file is shared by everyone on this computer; show only the current user's lines.
    const myLines = allLines.filter((line) => line.includes('| user=' + username + ' |'));
    $('logText').textContent = myLines.join('\n') || '(no actions yet for ' + username + ')';
    $('logBox').hidden = false;
    $('logBox').scrollIntoView();
  });

// ---------- Start ----------
// Local date as "YYYY-MM-DD" (sv-SE locale happens to use this format).
function today() {
  return new Date().toLocaleDateString('sv-SE');
}

// Fill the month dropdown (last year to next year) with English names, e.g. value "2026-12", text "December 2026".
// We don't use <input type="month">: the browser shows it in its own language.
const year = new Date().getFullYear();
for (let y = year - 1; y <= year + 1; y++) {
  for (let m = 1; m <= 12; m++) {
    const value = `${y}-${String(m).padStart(2, '0')}`;
    const text = new Date(y, m - 1).toLocaleString('en-US', { month: 'long', year: 'numeric' });
    $('month').add(new Option(text, value));
  }
}
$('month').value = today().slice(0, 7); // select the current month "YYYY-MM"
$('date').min = `${year - 1}-01-01`; // only dates that the month list can show
$('date').max = `${year + 1}-12-31`;
resetForm();
if (isElectron) document.querySelectorAll('.electron-only').forEach((el) => (el.hidden = false));
