import { Router } from 'express';
import {
  changeOwnerPassword,
  extractBearerToken,
  getAuthStatus,
  requireAuth,
  revokeOtherSessions,
  revokeSessionToken,
  setupInitialPassword,
  validateSessionToken,
  verifyOwnerLogin,
} from '../middleware/auth.ts';
import { isNonEmptyString } from '../middleware/validation.ts';
import {
  flushDatabaseToPostgres,
  getDatabaseSyncStatus,
  resetDatabaseData,
} from '../config/database.ts';

const router = Router();

router.get('/status', (req, res) => {
  const status = getAuthStatus();
  const token = extractBearerToken(req.headers.authorization);
  const authenticated = validateSessionToken(token);
  res.json({
    ...status,
    authenticated,
  });
});

router.post('/setup', async (req, res) => {
  const { password } = req.body || {};
  if (!isNonEmptyString(password, 128)) {
    res.status(400).json({ error: 'A valid password (minimum 8 characters) is required.' });
    return;
  }
  const result = setupInitialPassword(password);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  if (getDatabaseSyncStatus().mode === 'postgresql') {
    await flushDatabaseToPostgres(true);
  }
  res.json({ token: result.token });
});

router.post('/login', async (req, res) => {
  const { password } = req.body || {};
  if (!isNonEmptyString(password, 128)) {
    res.status(400).json({ error: 'Password is required.' });
    return;
  }
  const result = verifyOwnerLogin(password);
  if (!result.ok) {
    res.status(401).json({ error: result.error });
    return;
  }
  if (getDatabaseSyncStatus().mode === 'postgresql') {
    await flushDatabaseToPostgres(true);
  }
  res.json({ token: result.token });
});

router.post('/change-password', requireAuth, (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!isNonEmptyString(currentPassword, 128) || !isNonEmptyString(newPassword, 128)) {
    res.status(400).json({ error: 'Both current and new passcodes are required.' });
    return;
  }
  const result = changeOwnerPassword(currentPassword, newPassword);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.json({ ok: true });
});

router.post('/revoke-sessions', requireAuth, (req, res) => {
  const token = extractBearerToken(req.headers.authorization);
  const revoked = revokeOtherSessions(token);
  res.json({ ok: true, revoked });
});

router.get('/db-status', requireAuth, (_req, res) => {
  res.json(getDatabaseSyncStatus());
});

router.post('/sync-db', requireAuth, async (_req, res) => {
  const result = await flushDatabaseToPostgres(true);
  if (!result.ok) {
    res.status(400).json({ error: result.error || 'Sync failed.', status: getDatabaseSyncStatus() });
    return;
  }
  res.json({ ...result, status: getDatabaseSyncStatus() });
});

router.post('/reset-db', requireAuth, async (req, res) => {
  const includePanelsAndRewards = Boolean(req.body?.includePanelsAndRewards);
  try {
    const cleared = resetDatabaseData({ includePanelsAndRewards });
    const syncStatus = getDatabaseSyncStatus();
    if (syncStatus.mode === 'postgresql') {
      await flushDatabaseToPostgres(true);
    }
    res.json({ ok: true, cleared, dbStatus: getDatabaseSyncStatus() });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to reset database.',
    });
  }
});

router.post('/logout', requireAuth, async (req, res) => {
  const token = extractBearerToken(req.headers.authorization);
  revokeSessionToken(token);
  if (getDatabaseSyncStatus().mode === 'postgresql') {
    await flushDatabaseToPostgres(true);
  }
  res.json({ ok: true });
});

export default router;
