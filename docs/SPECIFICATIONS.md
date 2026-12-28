# SnapSave Specifications

Contents: [1. Architecture](#1-architecture) · [2. Functional requirements](#2-functional-requirements) · [3. API](#3-api) · [4. Synchronization](#4-synchronization) · [5. Electron IPC](#5-electron-ipc) · [6. Data storage](#6-data-storage) · [7. Security](#7-security) · [8. Changes since the first specification](#8-changes-since-the-first-specification)

## 1. Architecture

SnapSave is a client-server system. The server owns all data. The clients ask the server for it over HTTP, get JSON back, and do not store it on disk. The only exception is Electron: it saves an action log and the CSV files that the user exports.

```mermaid
flowchart LR
  B["Browser"] -- "HTTP 127.0.0.1:3000" --> S["Server<br/>Node.js + Express"]
  E["Electron app"] -- "HTTP 127.0.0.1:3000" --> S
  A["Android app<br/>(emulator)"] -- "HTTP 10.0.2.2:3000" --> S
  S --> D[("data.json")]
  E -- "IPC" --> L["Local files:<br/>CSV, action log"]
```

| Part | Technology | Source |
|---|---|---|
| Server | Node.js 24, Express 5 | `server_src/snapsave/server.js` |
| Browser client | HTML, CSS, plain JavaScript, served by the server | `server_src/snapsave/public/` |
| Electron client | Electron 45, loads the same page from the server | `electron_src/snapsave/` |
| Android client | Kotlin with Android views, `HttpURLConnection`, no extra libraries | `android_src/SnapSave/` |

The server listens on `127.0.0.1` only. Inside the Android emulator, `127.0.0.1` is the phone itself, and `10.0.2.2` is the PC that runs the emulator. Android blocks plain HTTP by default, so `res/xml/network_security_config.xml` allows it for `10.0.2.2` only.

## 2. Functional requirements

| # | Function | Browser | Electron | Android |
|---|---|:-:|:-:|:-:|
| F1 | Create an account, log in, log out | ✓ | ✓ | ✓ |
| F2 | Add an expense: store, category, date and one or more items (name, price) | ✓ | ✓ | ✓ |
| F3 | Edit an expense | ✓ | ✓ | ✓ |
| F4 | Delete an expense, after a confirmation | ✓ | ✓ | ✓ |
| F5 | List the expenses of one month, newest first | ✓ | ✓ | ✓ |
| F6 | Show the total of the month | ✓ | ✓ | ✓ |
| F7 | Set a monthly budget and show how much is left | ✓ | ✓ | ✓ |
| F8 | Show changes made in the other clients within about 2 seconds | ✓ | ✓ | ✓ |
| F9 | Export the month to a CSV file | | ✓ | |
| F10 | Write each register, login, logout, add, edit, delete, set budget and export to a log file on the computer, and show it | | ✓ | |
| F11 | Desktop notification when an added expense makes the month reach 80% of the budget, or go over the budget | | ✓ | |

Rules:

- The categories are Food, Drinks, Transport, Groceries, Shopping and Other.
- The server calculates the total of an expense from its items. The total next to the Save button is only a preview.
- Prices are in New Taiwan dollars (NT$).
- A refresh never changes the form that the user is typing in.
- A user can only see and change their own expenses and budgets.

## 3. API

Base URL: `http://127.0.0.1:3000` (from the Android emulator: `http://10.0.2.2:3000`)

### 3.1 Common rules

- Request and response bodies are JSON (`Content-Type: application/json`).
- Every endpoint except register and login needs the header `Authorization: Bearer <token>`. The token comes from the login.
- Every response has one of two shapes:

```json
{ "success": true, "data": {} }
```
```json
{ "success": false, "error": "store is required" }
```

| Status | Meaning |
|---|---|
| 200 | OK |
| 201 | Created |
| 400 | A field is missing or wrong |
| 401 | Wrong username or password, or missing or invalid token |
| 404 | Not found, or it belongs to another user |
| 409 | The username is already taken |
| 500 | Unexpected server error |

### 3.2 Endpoints

| # | Method and path | Parameters | Success: `data` |
|---|---|---|---|
| 1 | `POST /api/auth/register` | body: `username`, `password` | 201: `{ userId, username }` |
| 2 | `POST /api/auth/login` | body: `username`, `password` | 200: `{ token, username }` |
| 3 | `POST /api/auth/logout` | | 200: `{ message }` |
| 4 | `GET /api/expenses` | query, both optional: `month` (YYYY-MM), `category` | 200: array of expenses, newest first |
| 5 | `GET /api/expenses/:id` | | 200: the expense |
| 6 | `POST /api/expenses` | body: `store`, `category`, `date`, `items` | 201: the new expense |
| 7 | `PUT /api/expenses/:id` | body: same as 6, all fields | 200: the changed expense |
| 8 | `DELETE /api/expenses/:id` | | 200: `{ deletedId }` |
| 9 | `GET /api/budget` | query: `month` (YYYY-MM) | 200: `{ month, budget, spent, remaining, percentUsed }` |
| 10 | `PUT /api/budget` | body: `month` (YYYY-MM), `amount` (0 to 1,000,000,000) | 200: `{ month, budget }` |

The server also serves the web page: `GET /` and `GET /app.js`.

### 3.3 Fields of an expense

| Field | Type | Rule |
|---|---|---|
| `id` | number | Set by the server |
| `store` | string | Required |
| `category` | string | One of the six categories |
| `date` | string | YYYY-MM-DD |
| `items` | array of `{ name, price }` | At least one. `name` is required, `price` is rounded to 2 decimals and must be from 0.01 to 10,000,000 |
| `total` | number | Calculated by the server. If a client sends it, it is ignored |

### 3.4 Example: add an expense

Request:

```http
POST /api/expenses HTTP/1.1
Host: 127.0.0.1:3000
Authorization: Bearer <token>
Content-Type: application/json

{
  "store": "全家",
  "category": "Food",
  "date": "2026-12-22",
  "items": [
    { "name": "鮪魚飯糰", "price": 35 },
    { "name": "綠茶", "price": 25 }
  ]
}
```

Response, status 201:

```json
{
  "success": true,
  "data": {
    "id": 1,
    "store": "全家",
    "category": "Food",
    "date": "2026-12-22",
    "items": [
      { "name": "鮪魚飯糰", "price": 35 },
      { "name": "綠茶", "price": 25 }
    ],
    "total": 60
  }
}
```

### 3.5 Example: read the budget

`GET /api/budget?month=2026-12`, status 200:

```json
{
  "success": true,
  "data": {
    "month": "2026-12",
    "budget": 10000,
    "spent": 60,
    "remaining": 9940,
    "percentUsed": 1
  }
}
```

If no budget is set, `budget` is 0.

## 4. Synchronization

We use **polling**: every 2 seconds, each client that is logged in asks the server for the expenses and the budget of the month on the screen (endpoints 4 and 9).

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as Server
  participant A as Android
  B->>S: POST /api/expenses
  S->>S: check, calculate total, save data.json
  S-->>B: 201, new expense
  loop every 2 seconds
    A->>S: GET /api/expenses and GET /api/budget
    S-->>A: current data
  end
  Note over A: data changed, so redraw the list
```

- A client redraws only when the data is different from the last answer.
- The form is separate from the list, so half-typed text stays.
- If two clients edit the same expense, the last save wins.
- If the server is down, the client shows a message and keeps trying.
- After a server restart the old tokens are gone. The clients get status 401 and show the login screen.
- The Android app stops polling while it is in the background.

We chose polling over WebSocket because it is short, easy to explain, and works the same way in all three clients. The cost is a delay of up to about 2 seconds and requests even when nothing changed. For one PC that is fine.

## 5. Electron IPC

The web page inside Electron cannot access files. It calls `window.electronAPI`, which `preload.js` provides. That sends a message to the main process (`main.js`), which does the work and returns the result.

```
app.js  ->  window.electronAPI (preload.js)  ->  ipcRenderer.invoke  ->  ipcMain.handle (main.js)
```

| Channel | Started by | What the main process does |
|---|---|---|
| `file:exportCsv` | Export CSV button | Opens a save dialog and writes the month to a CSV file |
| `log:write` | Every register, login, logout, add, edit, delete, set budget and export | Adds one line to `snapsave-log.txt` |
| `log:read` | View log button | Returns the text of the log file |
| `notify:budget` | Adding an expense that makes the amount spent reach 80% of the budget, or go over the budget | Shows a desktop notification |

In a normal browser `window.electronAPI` does not exist, so these buttons stay hidden.

The log file is in Electron's user data folder: `~/Library/Application Support/snapsave-electron/` on macOS, `%APPDATA%\snapsave-electron\` on Windows. Example line:

```
2026-12-22 16:25:16 | user=thanks | ADD_EXPENSE | id=9 | 25 NTD | Food
```

CSV columns: `id, date, store, category, items, total`. All items of an expense are in one cell, for example `Coffee 45; Sandwich 75`.

## 6. Data storage

All data is in one file, `server_src/snapsave/data.json`. The server reads it at the start and writes it again after every change. If the file is missing, the server creates it. It is not in the repository, because it holds passwords.

| List | Fields |
|---|---|
| `users` | `id`, `username`, `password` |
| `expenses` | `id`, `userId`, `store`, `category`, `date`, `items`, `total` |
| `budgets` | `userId`, `month`, `amount` |

`nextUserId` and `nextExpenseId` hold the next free ids. Login tokens are kept in memory only.

## 7. Security

- Every request for data needs a random token, and the server returns only data of the user who owns that token.
- The server checks every field again, even if the client has checked it.
- User text is escaped before it is shown on the web page, so it cannot run as code.
- The server accepts connections from the same PC only.

Not done, because this is a course project on one PC: passwords are stored as plain text, HTTP is not encrypted, and tokens do not expire until logout or a server restart.

## 8. Changes since the first specification

| Change | Reason |
|---|---|
| Added the Android client | Required for the final project |
| An expense has a list of items instead of one amount and a note | Shows what was bought, not only how much was paid |
| The server calculates the total | All clients get the same, correct number |
| Clients refresh every 2 seconds | Synchronization between the three clients |
| Removed receipt photos (`POST /api/expenses/:id/receipt`, `dialog:openImage`) | Keeps the three clients simple and equal |
| Removed the summary by category (`GET /api/summary`) | The month total and the budget answer the main question: how much is left? |
| `localhost` became `127.0.0.1` | Required by the submission guidelines |
