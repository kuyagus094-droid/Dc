import express, { Router } from 'express';
import { ChannelType, PermissionsBitField, type TextBasedChannel } from 'discord.js';
import { botRuntime } from '../bot/client.ts';
import { getSafeBotConfig, resolveWelcomeChannelForGuild } from '../bot/events.ts';
import { requireAuth } from '../middleware/auth.ts';
import {
  buildRulesEmbedPayload,
  clearAllIncidents,
  clearAllStrikes,
  DEFAULT_BANNED_WORDS,
  detectProfanityWithSacredAI,
  getModerationRules,
  inspectBotGuildPermissions,
  listIncidents,
  listStrikes,
  resetUserStrike,
  scanImageBufferWithSacredAI,
  scanImageUrlWithSacredAI,
  updateModerationRules,
} from '../services/moderationService.ts';
import { logActivity } from '../services/logService.ts';

const router = Router();
router.use(requireAuth);

router.get('/', async (req, res) => {
  const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 150;
  const guildPermissions = await inspectBotGuildPermissions(botRuntime.client);
  res.json({
    rules: getModerationRules(),
    strikes: listStrikes(),
    incidents: listIncidents(limit),
    guildPermissions,
  });
});

router.put('/rules', (req, res) => {
  try {
    const updated = updateModerationRules(req.body || {});
    res.json({
      rules: updated,
      strikes: listStrikes(),
      incidents: listIncidents(150),
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update moderation rules.' });
  }
});

router.post('/rules/reset-words', (_req, res) => {
  const updated = updateModerationRules({ banned_words: [...DEFAULT_BANNED_WORDS] });
  res.json({ rules: updated });
});

router.post('/post-rules', async (req, res) => {
  try {
    const client = botRuntime.client;
    if (!client || !client.isReady()) {
      res.status(400).json({ error: 'Connect your Discord bot first before posting rules to a channel.' });
      return;
    }

    const rules = getModerationRules();
    const cfg = getSafeBotConfig();
    const requestedChannelId =
      typeof req.body?.channel_id === 'string' && req.body.channel_id.trim()
        ? req.body.channel_id.trim()
        : rules.mod_log_channel_id;

    let targetGuild = client.guilds.cache.first() || null;
    let targetChannel: (TextBasedChannel & { send: (p: unknown) => Promise<unknown>; name?: string; id: string }) | null =
      null;

    if (requestedChannelId) {
      for (const guild of client.guilds.cache.values()) {
        const ch = guild.channels.cache.get(requestedChannelId);
        if (
          ch &&
          ch.isTextBased() &&
          ch.type !== ChannelType.GuildVoice &&
          ch.type !== ChannelType.GuildStageVoice
        ) {
          const me = guild.members.me;
          const perms = me && 'permissionsFor' in ch ? ch.permissionsFor(me) : null;
          if (!perms || perms.has(PermissionsBitField.Flags.SendMessages)) {
            targetGuild = guild;
            targetChannel = ch as TextBasedChannel & { send: (p: unknown) => Promise<unknown>; name?: string; id: string };
            break;
          }
        }
      }
    }

    if (!targetChannel && targetGuild) {
      targetChannel = resolveWelcomeChannelForGuild(targetGuild, requestedChannelId);
    }

    if (!targetChannel || !targetGuild) {
      res.status(400).json({
        error: 'No writable Discord text channel found. Ensure the bot is in a server with Send Messages permission.',
      });
      return;
    }

    const payload = buildRulesEmbedPayload(targetGuild.name, cfg.bot_name || 'Sacred AI');
    await targetChannel.send(payload);
    logActivity(
      'success',
      'bot',
      `Posted server moderation rules to #${targetChannel.name || targetChannel.id} in '${targetGuild.name}'`
    );

    res.json({
      ok: true,
      channelId: targetChannel.id,
      channelName: targetChannel.name || targetChannel.id,
      guildName: targetGuild.name,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to post rules to Discord.' });
  }
});

router.delete('/strikes/:guildId/:userId', async (req, res) => {
  const { guildId, userId } = req.params;
  const cleared = resetUserStrike(guildId, userId);

  // Also lift Discord timeout if bot is connected
  const client = botRuntime.client;
  if (client && client.isReady()) {
    const guild = client.guilds.cache.get(guildId);
    if (guild) {
      const member = await guild.members.fetch(userId).catch(() => null);
      if (member && member.isCommunicationDisabled()) {
        await member.timeout(null, 'Moderation warnings reset from Sacred Dashboard').catch(() => {});
      }
    }
  }

  res.json({ ok: cleared, strikes: listStrikes() });
});

router.delete('/strikes', (_req, res) => {
  const removed = clearAllStrikes();
  res.json({ ok: true, removed, strikes: [] });
});

router.delete('/incidents', (_req, res) => {
  const removed = clearAllIncidents();
  res.json({ ok: true, removed, incidents: [] });
});

router.post('/test-text', async (req, res) => {
  try {
    const text = typeof req.body?.text === 'string' ? req.body.text : '';
    const useAi = Boolean(req.body?.useAi);
    if (!text.trim()) {
      res.status(400).json({ error: 'Enter sample message text to test.' });
      return;
    }
    const rules = getModerationRules();
    const result = await detectProfanityWithSacredAI(text, rules.banned_words, useAi);
    res.json({
      ...result,
      policy: {
        max_warnings: rules.max_warnings,
        first_mute_minutes: rules.first_mute_minutes,
        repeat_mute_minutes: rules.repeat_mute_minutes,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Text moderation test failed.' });
  }
});

router.post('/test-image', express.json({ limit: '12mb' }), async (req, res) => {
  try {
    const imageUrl = typeof req.body?.imageUrl === 'string' ? req.body.imageUrl.trim() : '';
    const rawBase64 = typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64.trim() : '';
    const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim() : 'image/jpeg';

    if (!imageUrl && !rawBase64) {
      res.status(400).json({ error: 'Please paste a public image URL or upload an image to scan with HasData.' });
      return;
    }

    let verdict;
    if (imageUrl) {
      verdict = await scanImageUrlWithSacredAI(imageUrl);
    } else {
      const stripped = rawBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');
      const buffer = Buffer.from(stripped, 'base64');
      if (buffer.byteLength === 0 || buffer.byteLength > 10 * 1024 * 1024) {
        res.status(400).json({ error: 'Image must be non-empty and under 10 MB.' });
        return;
      }
      verdict = await scanImageBufferWithSacredAI(buffer, mimeType);
    }

    const rules = getModerationRules();
    res.json({
      ...verdict,
      configuredAction: rules.nsfw_action,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Sacred AI image scan failed.' });
  }
});

export default router;
