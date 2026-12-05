import { Router } from 'express';
import { botRuntime } from '../bot/client.ts';
import { requireAuth } from '../middleware/auth.ts';
import {
  addRoleReward,
  closeTicketFromDashboard,
  createAndPostRolePanel,
  createGiveaway,
  deleteGiveaway,
  deleteRolePanel,
  deleteRoleReward,
  deleteTicketRecord,
  endGiveaway,
  getLeaderboard,
  getLevelConfig,
  getSecurityShieldConfig,
  getTicketConfig,
  listConnectedGuildMetadata,
  listGiveaways,
  listRolePanels,
  listRoleRewards,
  listTickets,
  postTicketPanel,
  repostRolePanel,
  resetLeaderboard,
  updateLevelConfig,
  updateSecurityShieldConfig,
  updateTicketConfig,
} from '../services/communityService.ts';
import {
  endAllStrangerSessions,
  getStrangerConfig,
  getStrangerStats,
  postStrangerPanel,
  updateStrangerConfig,
} from '../services/strangerService.ts';

const router = Router();
router.use(requireAuth);

router.get('/overview', (_req, res) => {
  res.json({
    guilds: listConnectedGuildMetadata(botRuntime.client),
    levelConfig: getLevelConfig(),
    leaderboard: getLeaderboard(undefined, 50),
    roleRewards: listRoleRewards(),
    giveaways: listGiveaways(),
    rolePanels: listRolePanels(),
    ticketConfig: getTicketConfig(),
    tickets: listTickets(50),
    shield: getSecurityShieldConfig(),
    strangerConfig: getStrangerConfig(),
    strangerStats: getStrangerStats(),
  });
});

// Leveling & XP
router.put('/levels/config', (req, res) => {
  try {
    res.json({ levelConfig: updateLevelConfig(req.body || {}) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update level config.' });
  }
});

router.post('/levels/rewards', (req, res) => {
  try {
    const rewards = addRoleReward(req.body || {}, botRuntime.client);
    res.json({ roleRewards: rewards });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to add role reward.' });
  }
});

router.delete('/levels/rewards/:id', (req, res) => {
  const rewards = deleteRoleReward(Number(req.params.id));
  res.json({ roleRewards: rewards });
});

router.delete('/levels/leaderboard', (req, res) => {
  const guildId = typeof req.query.guildId === 'string' ? req.query.guildId.trim() : undefined;
  resetLeaderboard(guildId || undefined);
  res.json({ ok: true, leaderboard: [] });
});

// Giveaways
router.post('/giveaways', async (req, res) => {
  try {
    const created = await createGiveaway(botRuntime.client, req.body || {});
    res.json({ giveaway: created, giveaways: listGiveaways() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create giveaway.' });
  }
});

router.post('/giveaways/:id/end', async (req, res) => {
  try {
    const updated = await endGiveaway(botRuntime.client, req.params.id, false);
    res.json({ giveaway: updated, giveaways: listGiveaways() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to end giveaway.' });
  }
});

router.post('/giveaways/:id/reroll', async (req, res) => {
  try {
    const updated = await endGiveaway(botRuntime.client, req.params.id, true);
    res.json({ giveaway: updated, giveaways: listGiveaways() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to reroll giveaway.' });
  }
});

router.delete('/giveaways/:id', (req, res) => {
  deleteGiveaway(req.params.id);
  res.json({ ok: true, giveaways: listGiveaways() });
});

// Button Role Panels
router.post('/role-panels', async (req, res) => {
  try {
    const panels = await createAndPostRolePanel(botRuntime.client, req.body || {});
    res.json({ rolePanels: panels });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to post role panel.' });
  }
});

router.post('/role-panels/:id/repost', async (req, res) => {
  try {
    const channelId = typeof req.body?.channel_id === 'string' ? req.body.channel_id : undefined;
    const result = await repostRolePanel(botRuntime.client, req.params.id, channelId);
    res.json({ ...result, rolePanels: listRolePanels() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to repost role panel.' });
  }
});

router.delete('/role-panels/:id', (req, res) => {
  deleteRolePanel(req.params.id);
  res.json({ ok: true, rolePanels: listRolePanels() });
});

// Support Tickets
router.put('/tickets/config', (req, res) => {
  try {
    res.json({ ticketConfig: updateTicketConfig(req.body || {}) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update ticket settings.' });
  }
});

router.post('/tickets/post-panel', async (req, res) => {
  try {
    const channelId = typeof req.body?.channel_id === 'string' ? req.body.channel_id : '';
    const result = await postTicketPanel(botRuntime.client, channelId);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to post ticket panel.' });
  }
});

router.post('/tickets/:id/close', async (req, res) => {
  try {
    const tickets = await closeTicketFromDashboard(botRuntime.client, req.params.id);
    res.json({ ok: true, tickets });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to close ticket.' });
  }
});

router.delete('/tickets/:id', async (req, res) => {
  await deleteTicketRecord(req.params.id);
  res.json({ ok: true, tickets: listTickets(50) });
});

// Anti-Spam, Anti-Link & Raid Protection
router.put('/shield', (req, res) => {
  try {
    res.json({ shield: updateSecurityShieldConfig(req.body || {}) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update shield settings.' });
  }
});

// Anonymous Stranger Chat (Omegle-style text-only DM relay)
router.put('/stranger/config', (req, res) => {
  try {
    res.json({
      strangerConfig: updateStrangerConfig(req.body || {}),
      strangerStats: getStrangerStats(),
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update stranger chat settings.' });
  }
});

router.post('/stranger/post-panel', async (req, res) => {
  try {
    const channelId = typeof req.body?.channel_id === 'string' ? req.body.channel_id : '';
    const result = await postStrangerPanel(botRuntime.client, channelId);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to post stranger chat panel.' });
  }
});

router.post('/stranger/end-all', async (_req, res) => {
  try {
    const result = await endAllStrangerSessions(botRuntime.client);
    res.json({ ok: true, ...result, strangerStats: getStrangerStats() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to end active stranger chats.' });
  }
});

export default router;
