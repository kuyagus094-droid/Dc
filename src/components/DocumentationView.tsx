import React from 'react';

const SETUP_SECTIONS = [
  {
    title: '01. Install Node.js & Dependencies',
    body: 'Install Node.js v20 LTS or newer, then run `npm install` in the project directory to install Express, Discord.js, Socket.IO, Better-SQLite3, and the AI SDK.',
  },
  {
    title: '02. Create a Discord Application & Bot',
    body: 'Open the Discord Developer Portal, click New Application, open the Bot section, click Reset Token to generate your Bot Token, and copy the Application ID from General Information.',
  },
  {
    title: '03. Enable Required Gateway Intents',
    body: 'In the Bot tab on the Discord Developer Portal, enable Message Content Intent (for prefix commands and channel recaps) and Server Members Intent (for automatic welcome cards when new users join).',
  },
  {
    title: '04. Invite the Bot to Your Discord Server',
    body: 'Enter your Application ID in Bot Settings to automatically generate an OAuth2 invite URL with bot + applications.commands scopes, or use OAuth2 URL Generator in the Developer Portal with Send Messages and Read Message History permissions.',
  },
  {
    title: '05. Configure Secrets & AI Provider',
    body: 'Paste your Discord Bot Token in Bot Settings (encrypted server-side with AES-256-GCM) and configure your AI provider (Sacred AI / Google Gemini or GPT) in AI Configuration.',
  },
  {
    title: '06. Connect & Test Commands',
    body: 'Click Start Bot in Dashboard or Bot Settings. Test AI commands (`/gpt`, `/sacred`, `/clear`), community tools (`/welcome`, `/poll`, `/announce`, `/avatar`), and utilities (`/translate`, `/summarize`, `/help`) in Discord.',
  },
  {
    title: '07. Add Modular Commands',
    body: 'Add `.js` command modules inside `/commands/` (or use Add Command in the Bot Commands tab). Each module exports `{ name, description, aliases, usage, category, slashOptions?, execute(ctx) }` and hot-reloads without restarting the server.',
  },
  {
    title: '08. Deploy to a VPS',
    body: 'Set `NODE_ENV=production`, `ADMIN_PASSWORD`, and `ENCRYPTION_KEY` in environment variables, run `npm run build`, and run `npm start` behind PM2 or systemd with an HTTPS reverse proxy (Nginx or Caddy).',
  },
];

export const DocumentationView: React.FC = () => {
  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4 sm:p-6">
        <h2 className="font-display font-bold text-lg sm:text-xl">Sacred Discord AI Platform Guide</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1.5 max-w-3xl leading-relaxed">
          Complete setup, security model, modular command development, and VPS deployment reference. Full installation instructions are also available in <code className="font-mono text-xs text-zinc-900 dark:text-zinc-200">README.md</code>.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
        {SETUP_SECTIONS.map((sec) => (
          <article
            key={sec.title}
            className="bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4 sm:p-5 space-y-2 min-w-0"
          >
            <h3 className="font-display font-semibold text-base">{sec.title}</h3>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed break-words">{sec.body}</p>
          </article>
        ))}
      </div>
    </div>
  );
};
