import { Router } from 'express';
import {
  connectBot,
  disconnectBot,
  getBotStatus,
  listConnectedTextChannels,
  restartBot,
  sendTestWelcomeMessage,
  updateBotConfig,
} from '../bot/lifecycle.ts';
import { requireAuth } from '../middleware/auth.ts';

const router = Router();
router.use(requireAuth);

router.get('/status', (_req, res) => {
  res.json(getBotStatus());
});

router.get('/channels', (_req, res) => {
  res.json({ channels: listConnectedTextChannels() });
});

router.post('/welcome/test', async (req, res) => {
  try {
    const { channel_id } = req.body || {};
    const result = await sendTestWelcomeMessage(typeof channel_id === 'string' ? channel_id : undefined);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to send test welcome message.' });
  }
});

router.put('/config', (req, res) => {
  try {
    const status = updateBotConfig(req.body || {});
    res.json(status);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update configuration.' });
  }
});

router.post('/connect', async (req, res) => {
  try {
    const { token } = req.body || {};
    const status = await connectBot(typeof token === 'string' ? token : undefined);
    res.json(status);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to connect Discord bot.' });
  }
});

router.post('/disconnect', async (_req, res) => {
  try {
    const status = await disconnectBot();
    res.json(status);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to disconnect bot.' });
  }
});

router.post('/restart', async (_req, res) => {
  try {
    const status = await restartBot();
    res.json(status);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to restart bot.' });
  }
});

export default router;
