# SnapSave: A Simple Expense and Budget Tracker for Students

Term project for Network Programming (115netprg). One server, three clients: **web browser**, **Electron desktop app** and **Android app**. A change made in one client shows up in the other two within about 2 seconds.

## Presentation Video

<!-- TODO: replace VIDEO_ID with the real link, and docs/video-thumbnail.png with a real thumbnail -->
[![Watch the SnapSave presentation video](docs/video-thumbnail.png)](https://youtu.be/VIDEO_ID)

## Project Overview

**Problem.** Many university students, especially international students, live on a fixed monthly allowance. Tracking expenses is tedious, so they stop doing it and run out of money before the end of the month.

**Motivation.** We buy things while we are out with a phone, and look at our spending later on a computer. The same data should be on every device, without copying anything by hand.

**Goal.** Make it quick to record what we bought, and always show how much of this month's budget is left.

**What it does**

- Create an account, log in and log out. Each user sees only their own data.
- Add, edit and delete expenses. Each expense has a store, a category, a date and a list of items with prices.
- Set a monthly budget and see the total spent and the amount left.
- Keep the browser, Electron and Android clients in sync through the server.
- Electron only: export a month to a CSV file, keep a log of actions on the computer, and show a notification when spending reaches 80% of the budget and when it goes over the budget.

See [docs/SPECIFICATIONS.md](docs/SPECIFICATIONS.md) for the functions and the API.

## Project Members

| Student ID | Name |
|---|---|
| 413855536 | 潘楊坤 |
| 413854745 | 王軒 |
| 413854760 | 王銘元 |
| 413855809 | 鄧瀟瀟 |
| 413855247 | 陳建瑆 |

## Prerequisites & Build Tools

| Tool | Used for |
|---|---|
| Node.js v24 (with npm) | Server and Electron client |
| Android Studio **Panda 3 (2025.3.3) Patch 1 or newer**, with **Android SDK Platform 37** and an emulator (Android 8.0 or newer) | Android client |

No other tools are needed: no database, no external API and no accounts. If SDK Platform 37 is missing, install it in Android Studio under **Settings > Languages & Frameworks > Android SDK**.

These libraries are downloaded by the build, so the first build needs an internet connection:

- **Express 5**: the web server (`npm install` in `server_src`)
- **Electron 45**: the desktop window (`npm install` in `electron_src/snapsave`)
- **Gradle 9.6 and the Android Gradle Plugin 9.1**: build the Android app (downloaded by Android Studio)
- **JDK 25**: runs Gradle. If it is missing, Gradle downloads it by itself on the first build

## How to Build & Run

Start the server first and keep it running. All clients need it.

### 1. Server

```bash
cd server_src
npm install
npm start
```

It prints `SnapSave server running at http://127.0.0.1:3000`. The data file `server_src/data.json` is created on the first start. Port 3000 must be free.

### 2. Browser client

Open <http://127.0.0.1:3000>, type a username and password, and click **Create account**. Use the same account in the other two clients.

### 3. Electron client

In a second terminal:

```bash
cd electron_src/snapsave
npm install
npm start
```

The first start downloads Electron, so it can take a minute or more before the window opens.

### 4. Android client

1. In Android Studio, choose **File > Open** and select the folder **`android_src/SnapSave`**. (Do not open the whole repository: Android Studio would not find the app.)
2. Wait until the Gradle sync is finished.
3. Select an emulator and click **Run**.
4. Log in with the same account.

The app connects to `http://10.0.2.2:3000`. Inside the emulator, this address means the PC that runs the emulator. It does not work on a real phone.

### 5. Check the synchronization

1. Log in with the same account in all three clients, and show the same month.
2. Add an expense in the browser. It appears in Electron and Android within about 2 seconds.
3. Edit it in Electron, then delete it on Android. The other clients follow each time.

### Optional: test the API

With the server running, in macOS, Linux or Git Bash:

```bash
cd server_src
bash test-api.sh
```

It checks every endpoint and prints 25 `PASS` lines. It adds one test user to `data.json`.

### If something does not work

| Problem | Solution |
|---|---|
| "Cannot reach the server" | Start the server (step 1) and keep its terminal open. |
| All clients are back at the login screen | The server was restarted. Log in again; the data is still there. |
| `EADDRINUSE` when starting the server | Another program uses port 3000. Close it and start again. |
| Android Studio shows "Add Configuration" and no Run button | Open the folder `android_src/SnapSave`, not the repository. |
| Start again with no data | Stop the server, delete `server_src/data.json`, and start the server. |

## Folder Structure

```
README.md
docs/
  SPECIFICATIONS.md         functions, architecture and API
  snapsave-slides.pdf       presentation slides
  video-thumbnail.png       picture for the video link above
server_src/
  server.js                 REST API, and serves the web page
  public/index.html         the web page (also shown inside Electron)
  public/app.js             the code of the web page
  test-api.sh               API tests
electron_src/snapsave/
  main.js                   opens the window, handles IPC (CSV, log, notifications)
  preload.js                the bridge between the web page and main.js
android_src/SnapSave/       Android Studio project
  app/src/main/java/com/snapsave/
    Api.kt                  sends HTTP requests to the server
    MainActivity.kt         the code of the screen
  app/src/main/res/layout/  the views of the screen
```

There is no `web_src` folder, because the server serves the web page itself.

## Known Limits

This is a course project for one PC. Passwords are stored as plain text in `data.json` and the traffic is plain HTTP, so **please use a made-up password**.
