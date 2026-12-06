import { Router } from 'express';
import { botRuntime } from '../bot/client.ts';
import { requireAuth } from '../middleware/auth.ts';
import { listConnectedGuildMetadata } from '../services/communityService.ts';
import {
  addAutoResponder,
  clearAfkStatus,
  createReminder,
  deleteAutoResponder,
  deleteConfession,
  deleteReminder,
  deleteSuggestion,
  getConfessionConfig,
  getSuggestionConfig,
  getVerifyConfig,
  listAfkUsers,
  listAutoResponders,
  listConfessions,
  listReminders,
  listSuggestions,
  parseDurationToMs,
  postConfessionPanel,
  postVerifyPanel,
  reviewConfession,
  setServerVerificationLock,
  toggleAutoResponder,
  toggleReminder,
  updateConfessionConfig,
  updateSuggestionConfig,
  updateSuggestionStatus,
  updateVerifyConfig,
} from '../services/extrasService.ts';

const router = Router();
router.use(requireAuth);

router.get('/overview', (_req, res) => {
  res.json({
    guilds: listConnectedGuildMetadata(botRuntime.client),
    confessionConfig: getConfessionConfig(),
    confessions: listConfessions(40),
    afkUsers: listAfkUsers(),
    autoResponders: listAutoResponders(),
    verifyConfig: getVerifyConfig(),
    suggestionConfig: getSuggestionConfig(),
    suggestions: listSuggestions(40),
    reminders: listReminders(),
  });
});

// 1. Confessions
router.put('/confessions/config', (req, res) => {
  res.json({ confessionConfig: updateConfessionConfig(req.body || {}) });
});

router.post('/confessions/post-panel', async (req, res) => {
  try {
    const channelId = String(req.body?.channel_id || '');
    res.json(await postConfessionPanel(botRuntime.client, channelId));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to post confession panel.' });
  }
});

router.post('/confessions/:id/review', async (req, res) => {
  try {
    const decision = req.body?.decision === 'rejected' ? 'rejected' : 'approved';
    const confessions = await reviewConfession(botRuntime.client, req.params.id, decision);
    res.json({ confessions, confessionConfig: getConfessionConfig() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to review confession.' });
  }
});

router.delete('/confessions/:id', (req, res) => {
  res.json({ confessions: deleteConfession(req.params.id) });
});

// 2. AFK Users
router.delete('/afk/:guildId/:userId', (req, res) => {
  clearAfkStatus(req.params.guildId, req.params.userId);
  res.json({ afkUsers: listAfkUsers() });
});

// 3. Auto-Responders
router.post('/autoresponders', (req, res) => {
  try {
    res.json({ autoResponders: addAutoResponder(req.body || {}) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to add auto-responder.' });
  }
});

router.patch('/autoresponders/:id', (req, res) => {
  const enabled = Boolean(req.body?.enabled);
  res.json({ autoResponders: toggleAutoResponder(Number(req.params.id), enabled) });
});

router.delete('/autoresponders/:id', (req, res) => {
  res.json({ autoResponders: deleteAutoResponder(Number(req.params.id)) });
});

// 4. Verification Gate
router.put('/verify/config', (req, res) => {
  res.json({ verifyConfig: updateVerifyConfig(req.body || {}, botRuntime.client) });
});

router.post('/verify/post-panel', async (req, res) => {
  try {
    const channelId = String(req.body?.channel_id || '');
    res.json(await postVerifyPanel(botRuntime.client, channelId));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to post verification panel.' });
  }
});

router.post('/verify/lock', async (req, res) => {
  try {
    const channelId = String(req.body?.channel_id || '');
    const lock = Boolean(req.body?.lock);
    res.json(await setServerVerificationLock(botRuntime.client, channelId, lock));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update channel lock state.' });
  }
});

// 5. Suggestion Box
router.put('/suggestions/config', (req, res) => {
  res.json({ suggestionConfig: updateSuggestionConfig(req.body || {}) });
});

router.post('/suggestions/:id/status', async (req, res) => {
  try {
    const raw = String(req.body?.status || 'open');
    const status =
      raw === 'approved' || raw === 'denied' || raw === 'implemented' ? raw : 'open';
    const note = typeof req.body?.staff_note === 'string' ? req.body.staff_note : undefined;
    const suggestions = await updateSuggestionStatus(botRuntime.client, req.params.id, status, note);
    res.json({ suggestions });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update suggestion.' });
  }
});

router.delete('/suggestions/:id', (req, res) => {
  res.json({ suggestions: deleteSuggestion(req.params.id) });
});

// 6. Scheduled Announcements & Reminders
router.post('/reminders', (req, res) => {
  try {
    const body = req.body || {};
    let delayMs: number | undefined;
    if (typeof body.delay === 'string' && body.delay.trim()) {
      const parsed = parseDurationToMs(body.delay);
      if (!parsed) {
        res.status(400).json({ error: 'Invalid delay format. Use e.g. 5m, 1h, 1d.' });
        return;
      }
      delayMs = parsed;
    } else if (body.delay_minutes) {
      delayMs = Number(body.delay_minutes) * 60_000;
    }

    createReminder({
      guild_id: body.guild_id,
      channel_id: body.channel_id,
      user_id: body.user_id,
      user_tag: body.user_tag || 'Server Owner',
      target_type: body.target_type === 'dm' ? 'dm' : 'channel',
      title: body.title,
      message: body.message,
      delay_ms: delayMs,
      run_at: body.run_at || undefined,
      interval_minutes: body.interval_minutes ? Number(body.interval_minutes) : 0,
    });
    res.json({ reminders: listReminders() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create reminder.' });
  }
});

router.patch('/reminders/:id', (req, res) => {
  res.json({ reminders: toggleReminder(req.params.id, Boolean(req.body?.enabled)) });
});

router.delete('/reminders/:id', (req, res) => {
  deleteReminder(req.params.id);
  res.json({ reminders: listReminders() });
});

export default router;
