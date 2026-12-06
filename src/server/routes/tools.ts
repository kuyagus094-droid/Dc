import { Router } from 'express';
import { requireAuth } from '../middleware/auth.ts';
import { botRuntime } from '../bot/client.ts';
import { listConnectedGuildMetadata } from '../services/communityService.ts';
import {
  addModNote,
  clearGhostPingLogs,
  deleteModNote,
  getInviteLeaderboard,
  getServerToolsConfig,
  listGhostPingLogs,
  listModNotes,
  parseEmojiInput,
  removeAutoReactChannel,
  sendCustomEmbed,
  sendTestGoodbyeAlert,
  setAutoReactChannel,
  updateServerToolsConfig,
} from '../services/serverToolsService.ts';

const router = Router();
router.use(requireAuth);

router.get('/overview', (_req, res) => {
  res.json({
    guilds: listConnectedGuildMetadata(botRuntime.client),
    config: getServerToolsConfig(),
    ghostPings: listGhostPingLogs(40),
    inviteLeaderboard: getInviteLeaderboard(undefined, 20),
    modNotes: listModNotes(undefined, undefined, 60),
  });
});

router.put('/config', (req, res) => {
  res.json({ config: updateServerToolsConfig(req.body || {}, botRuntime.client) });
});

router.delete('/ghostpings', (_req, res) => {
  clearGhostPingLogs();
  res.json({ ghostPings: [] });
});

router.post('/goodbye/test', async (req, res) => {
  try {
    const channelId = String(req.body?.channel_id || '');
    res.json(await sendTestGoodbyeAlert(botRuntime.client, channelId));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to send test goodbye.' });
  }
});

router.post('/autoreact', (req, res) => {
  const channelId = String(req.body?.channel_id || '').trim();
  const emojis = Array.isArray(req.body?.emojis)
    ? req.body.emojis.map((e: unknown) => String(e).trim()).filter(Boolean)
    : parseEmojiInput(String(req.body?.emojis || ''));
  if (!channelId || emojis.length === 0) {
    res.status(400).json({ error: 'Select a channel and enter at least one emoji.' });
    return;
  }
  res.json({ config: setAutoReactChannel(channelId, emojis) });
});

router.delete('/autoreact/:channelId', (req, res) => {
  res.json({ config: removeAutoReactChannel(req.params.channelId) });
});

router.post('/embed/send', async (req, res) => {
  try {
    const result = await sendCustomEmbed(botRuntime.client, {
      channelId: String(req.body?.channel_id || ''),
      title: String(req.body?.title || ''),
      description: String(req.body?.description || ''),
      color: String(req.body?.color || '#5865F2'),
      footer: String(req.body?.footer || ''),
      imageUrl: String(req.body?.image_url || ''),
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to send custom embed.' });
  }
});

router.post('/modnotes', (req, res) => {
  try {
    const targetTag = String(req.body?.target_tag || '').trim();
    const targetId = String(req.body?.target_id || targetTag).trim();
    const note = String(req.body?.note || '').trim();
    if (!targetId || !note) {
      res.status(400).json({ error: 'Member name/ID and note are required.' });
      return;
    }
    const guildId = botRuntime.client?.guilds.cache.first()?.id || '';
    addModNote({
      guildId,
      targetId,
      targetTag: targetTag || targetId,
      authorId: 'dashboard',
      authorTag: 'Dashboard Admin',
      note,
    });
    res.json({ modNotes: listModNotes(undefined, undefined, 60) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to add note.' });
  }
});

router.delete('/modnotes/:id', (req, res) => {
  deleteModNote(Number(req.params.id));
  res.json({ modNotes: listModNotes(undefined, undefined, 60) });
});

export default router;
