import { Router } from 'express';
import { requireAuth } from '../middleware/auth.ts';
import { botRuntime } from '../bot/client.ts';
import { listConnectedGuildMetadata } from '../services/communityService.ts';
import {
  deleteApplication,
  deleteReport,
  deleteVouch,
  getSuiteConfig,
  getVoiceTimeLeaderboard,
  getVouchLeaderboard,
  listApplications,
  listRecentVouches,
  listReports,
  postApplyPanel,
  resolveMemberReport,
  reviewStaffApplication,
  sendTestBoosterAlert,
  toggleChannelRule,
  updateSuiteConfig,
} from '../services/communitySuiteService.ts';

const router = Router();
router.use(requireAuth);

router.get('/overview', (_req, res) => {
  res.json({
    guilds: listConnectedGuildMetadata(botRuntime.client),
    config: getSuiteConfig(),
    reports: listReports(50),
    applications: listApplications(50),
    vouchLeaderboard: getVouchLeaderboard(undefined, 15),
    recentVouches: listRecentVouches(30),
    voiceLeaderboard: getVoiceTimeLeaderboard(undefined, 15),
  });
});

router.put('/config', (req, res) => {
  res.json({ config: updateSuiteConfig(req.body || {}) });
});

router.post('/channel-rule', (req, res) => {
  const mode = req.body?.mode === 'auto_thread' ? 'auto_thread' : 'media_only';
  const channelId = String(req.body?.channel_id || '').trim();
  if (!channelId) {
    res.status(400).json({ error: 'Please select a channel.' });
    return;
  }
  const forceState = typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined;
  const result = toggleChannelRule(mode, channelId, forceState);
  res.json({ ...result, config: getSuiteConfig() });
});

router.post('/reports/:id/resolve', async (req, res) => {
  try {
    const raw = String(req.body?.action || 'dismissed');
    const action = raw === 'warned' || raw === 'muted' ? raw : 'dismissed';
    const result = await resolveMemberReport(botRuntime.client, req.params.id, action, 'Dashboard Admin');
    res.json({ ...result, reports: listReports(50) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to resolve report.' });
  }
});

router.delete('/reports/:id', (req, res) => {
  res.json({ reports: deleteReport(req.params.id) });
});

router.post('/applications/post-panel', async (req, res) => {
  try {
    const channelId = String(req.body?.channel_id || '');
    res.json(await postApplyPanel(botRuntime.client, channelId));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to post panel.' });
  }
});

router.post('/applications/:id/review', async (req, res) => {
  try {
    const decision = req.body?.decision === 'accepted' ? 'accepted' : 'rejected';
    const result = await reviewStaffApplication(botRuntime.client, req.params.id, decision, 'Dashboard Admin');
    res.json({ ...result, applications: listApplications(50) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to review application.' });
  }
});

router.delete('/applications/:id', (req, res) => {
  res.json({ applications: deleteApplication(req.params.id) });
});

router.delete('/vouches/:id', (req, res) => {
  res.json({
    recentVouches: deleteVouch(Number(req.params.id)),
    vouchLeaderboard: getVouchLeaderboard(undefined, 15),
  });
});

router.post('/counting/reset', (_req, res) => {
  const config = updateSuiteConfig({ counting_current: 0, counting_last_user_id: '' });
  res.json({ config });
});

router.post('/booster/test', async (req, res) => {
  try {
    const channelId = String(req.body?.channel_id || '');
    res.json(await sendTestBoosterAlert(botRuntime.client, channelId));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to send test alert.' });
  }
});

export default router;
