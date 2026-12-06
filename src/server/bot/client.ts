import { Client, GatewayIntentBits, Partials } from 'discord.js';

export type BotConnectionState = 'offline' | 'connecting' | 'online' | 'reconnecting' | 'error';

interface BotRuntimeState {
  client: Client | null;
  status: BotConnectionState;
  lastError: string;
  connectedAt: number | null;
}

export const botRuntime: BotRuntimeState = {
  client: null,
  status: 'offline',
  lastError: '',
  connectedAt: null,
};

export function createDiscordClient(
  enableMessageContent = true,
  enableGuildMembers = false
): Client {
  const intents = [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildInvites,
  ];
  if (enableMessageContent) {
    intents.push(GatewayIntentBits.MessageContent);
  }
  if (enableGuildMembers) {
    intents.push(GatewayIntentBits.GuildMembers);
  }

  return new Client({
    intents,
    partials: [Partials.Channel],
  });
}
