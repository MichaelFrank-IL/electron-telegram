# Electron Telegram Client

A local desktop Telegram client built with Electron and GramJS (MTProto API).

## Prerequisites

- [Node.js](https://nodejs.org) v18 or higher
- A Telegram account
- Telegram API credentials (free — see below)

---

## Step 1 — Get your Telegram API credentials

1. Go to https://my.telegram.org
2. Log in with your phone number
3. Click **API development tools**
4. Create a new application (name/platform don't matter)
5. Copy your **App api_id** and **App api_hash**

---

## Step 2 — Configure the app

General app settings live in `config/app.config.json`.

Local secrets live in `config/secrets.local.json`, which is gitignored. Create it by copying `config/secrets.example.json` and filling in your Telegram credentials:

```json
{
  "telegram": {
    "apiId": 12345678,
    "apiHash": "abcdef1234567890abcdef1234567890"
  }
}
```

`config/app.config.json` contains checked-in app parameters.
`config/secrets.example.json` shows the expected secret shape.
`config/secrets.local.json` is your local gitignored credentials file.

---

## Step 3 — Install and run

Open a terminal (or VS Code terminal) in the project folder and run:

```bash
npm install
npm start
```

The repo now uses `config/app.config.json` for checked-in parameters and `config/secrets.local.json` for local credentials. The old `.env` file is deprecated and no longer used by the app.

---

## First launch

1. Enter your phone number (with country code, e.g. `+1 555 123 4567`)
2. Enter the code Telegram sends to your phone/app
3. If you have 2FA enabled, enter your password
4. Your session is saved locally — you won't need to log in again

---

## Features

- View your chat list
- Read message history and channel comments
- Download photos and files — saved to the `downloads/` folder

---

## Project structure

```
electron-telegram/
├── main.js              # Electron main process
├── preload.js           # Secure IPC bridge
├── .env                 # Your API credentials (keep secret!)
├── session.json         # Auto-created after login (keep secret!)
├── downloads/           # Auto-created when you download media
├── telegram/
│   └── client.js        # GramJS MTProto client
└── renderer/
    ├── index.html
    ├── app.js           # UI logic
    └── styles/
        └── main.css
```

---

## Opening in VS Code

1. Open VS Code
2. **File → Open Folder** → select the `electron-telegram` folder
3. Recommended extensions: ESLint, Prettier, ES7+ React/Redux Snippets

---

## Security notes

- Never share your `config/secrets.local.json` or `session.json` files
- Both are excluded from git via `.gitignore`
