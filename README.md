# Sacred Discord AI Platform

A full-stack Discord AI bot management platform featuring a Messenger-inspired real-time dashboard, encrypted SQLite credential storage, dynamic modular commands, and multi-provider AI orchestration.

## Architecture

- **Backend**: Node.js, Express.js, Discord.js v14, Socket.IO, Better-SQLite3
- **Modular Commands**: `/commands/*.js` (`ai.js`, `help.js`, `ping.js`, `info.js`, `clear.js`, `status.js`, `uptime.js`, `settings.js`)
- **Modular AI Providers**: `/providers/*.js` (`gemini.js`, `openai.js`, `anthropic.js`, `grok.js`, `custom.js`)
- **Security**: `scrypt` owner password hashing, AES-256-GCM encrypted token/key vault in SQLite, Bearer token session verification, Helmet headers, rate limiting, SSRF URL validation, secret redaction in logs

---

## Step-by-Step Installation & Setup Guide

### 1. Install Node.js
Install Node.js v20 LTS or newer:
```bash
node -v
npm -v
```

### 2. Create a Discord Application
1. Visit the [Discord Developer Portal](https://discord.com/developers/applications).
2. Click **New Application**, name it (e.g., `Sacred AI`), and confirm.
3. Copy the **Application ID** from **General Information**.

### 3. Create a Discord Bot & Copy Token
1. In the left sidebar, open **Bot**.
2. Click **Reset Token** and copy your **Bot Token** safely. Never share this token or commit it to Git.

### 4. Enable Required Gateway Intents
In the **Bot** settings page, scroll to **Privileged Gateway Intents** and enable:
- **Message Content Intent** (required for prefix commands such as `!ai` and `!ping`)
- **Server Members Intent** (optional, enables full member counts)

Save changes.

### 5. Invite the Bot to Your Server (OAuth2)
1. Open **OAuth2 → URL Generator**.
2. Select scopes: `bot` and `applications.commands`.
3. Under **Bot Permissions**, select:
   - `Send Messages`
   - `Send Messages in Threads`
   - `Embed Links`
   - `Read Message History`
   - `View Channels`
4. Open the generated URL in your browser and authorize the bot for your server. (You can also enter your Application ID in **Bot Settings** inside the Sacred dashboard to auto-generate this link.)

### 6. Start the Web Application
Install dependencies and start the server:
```bash
npm install
npm run dev
```
For production:
```bash
npm run build
npm start
```

### 7. Open the Dashboard
Open `http://localhost:3000` in your browser.
- On first launch, create an **Owner Passcode** (minimum 8 characters) to claim the dashboard, or set `ADMIN_PASSWORD` in your environment.

### 8. Configure the Bot Token Securely
1. Navigate to **Bot Settings** in the sidebar.
2. Paste your **Discord Bot Token**, **Application ID**, **Bot Name**, and **Bot Prefix** (`!`).
3. Click **Save Configuration**. The token is transmitted over HTTPS/localhost to the Node.js server, encrypted with AES-256-GCM, and never exposed back to the browser.

### 9. Configure an AI Provider & API Key
1. Navigate to **AI Configuration**.
2. Select a provider (`Google Gemini`, `OpenAI`, `Anthropic Claude`, `xAI Grok`, or `Custom OpenAI-Compatible`).
3. Enter your model name, system prompt, temperature, max tokens, and server-side API key (for Gemini, `GEMINI_API_KEY` from environment secrets is supported automatically).
4. Click **Save Provider** and **Test Connection** to verify live API connectivity.

### 10. Connect the Bot
In **Dashboard** or **Bot Settings**, click **Connect Bot** / **Start Bot**. Real-time Discord gateway state, ping latency, server count, and connection events stream immediately via Socket.IO.

### 11. Test Discord Commands
In a Discord server channel where your bot has permissions, test:
- `!ping` or `/ping`
- `!help` or `/help`
- `!status` or `/status`
- `!uptime`
- `!info`
- `!settings`
- `!ai Summarize how Discord WebSocket heartbeats work`
- `!clear` (clears your Discord AI history without affecting Web Messenger threads)

### 12. Use the Messenger Interface
Open **Messenger** in the sidebar to chat with your configured AI assistant in a split-pane interface with conversation threads, typing animation, Markdown & code block rendering, copy buttons, and persistent SQLite history.

### 13. Add Custom Modular Commands
Add a `.js` file inside `commands/` or click **New Command** inside **Bot Commands**:
```js
export default {
  name: 'echo',
  description: 'Echoes back your text.',
  aliases: ['say'],
  usage: '!echo <text>',
  category: 'custom',
  async execute(ctx) {
    const msg = ctx.args.join(' ').trim();
    await ctx.reply(msg || 'Nothing to echo.');
  },
};
```
Saving via the dashboard hot-reloads `/commands` immediately without restarting the server.

### 14. Troubleshooting Common Errors
- **Used disallowed intents**: Enable **Message Content Intent** under **Bot → Privileged Gateway Intents** in the Discord Developer Portal.
- **An invalid token was provided**: Regenerate your bot token in the Discord Developer Portal and re-save it in **Bot Settings**.
- **AI request failed (401 / 403)**: Check your API key in **AI Configuration** or environment secrets (`GEMINI_API_KEY`).

### 15. Deploy to a VPS
1. Provision a Linux VPS with Node.js 20+ and Nginx or Caddy for HTTPS termination.
2. Clone the repository and configure environment variables:
   ```bash
   export NODE_ENV=production
   export PORT=3000
   export ADMIN_PASSWORD="your-strong-owner-password"
   export ENCRYPTION_KEY="your-long-random-encryption-secret"
   export GEMINI_API_KEY="your-gemini-key"
   ```
3. Build and start with PM2:
   ```bash
   npm install
   npm run build
   pm2 start "npm start" --name sacred-discord
   ```
4. Proxy HTTPS traffic (including `/socket.io/` WebSocket upgrades) to `127.0.0.1:3000`.
