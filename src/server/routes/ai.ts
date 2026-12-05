import { Router } from 'express';
import { db } from '../config/database.ts';
import { requireAuth } from '../middleware/auth.ts';
import { isNonEmptyString } from '../middleware/validation.ts';
import {
  generateAIReply,
  getOrCreateConversation,
  listProvidersSafe,
  testProviderConnection,
  updateProviderConfig,
} from '../services/aiService.ts';

const router = Router();
router.use(requireAuth);

router.get('/providers', (_req, res) => {
  res.json({ providers: listProvidersSafe() });
});

router.put('/providers/:key', (req, res) => {
  try {
    const updated = updateProviderConfig(req.params.key, req.body || {});
    res.json({ provider: updated });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update AI provider.' });
  }
});

router.post('/providers/:key/test', async (req, res) => {
  try {
    const result = await testProviderConnection(req.params.key);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Provider connection test failed.' });
  }
});

router.get('/conversations', (req, res) => {
  const source = req.query.source === 'discord' ? 'discord' : 'web';
  const rows = db
    .prepare(
      `SELECT c.id, c.title, c.source, c.channel_or_user_id, c.created_at, c.updated_at,
              (SELECT content FROM messages m WHERE m.conversation_id = c.id ORDER BY rowid DESC LIMIT 1) as last_message,
              (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) as message_count
       FROM conversations c
       WHERE c.source = ?
       ORDER BY datetime(c.updated_at) DESC, rowid DESC`
    )
    .all(source);
  res.json({ conversations: rows });
});

router.post('/conversations', (req, res) => {
  const { title } = req.body || {};
  const conv = getOrCreateConversation({
    source: 'web',
    title: typeof title === 'string' && title.trim() ? title.trim() : 'New Conversation',
  });
  res.status(201).json({ conversation: conv });
});

router.get('/conversations/:id/messages', (req, res) => {
  const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(req.params.id);
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  const messages = db
    .prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY rowid ASC')
    .all(req.params.id);
  res.json({ conversation: conv, messages });
});

router.post('/conversations/:id/clear', (req, res) => {
  db.prepare('DELETE FROM messages WHERE conversation_id = ?').run(req.params.id);
  db.prepare(`UPDATE conversations SET updated_at = datetime('now') WHERE id = ?`).run(req.params.id);
  res.json({ ok: true });
});

router.delete('/conversations/:id', (req, res) => {
  db.prepare('DELETE FROM conversations WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

router.post('/chat', async (req, res) => {
  const { conversationId, prompt, provider, images } = req.body || {};
  const cleanPrompt = typeof prompt === 'string' ? prompt.trim() : '';
  const validImages = Array.isArray(images)
    ? images
        .filter((img) => img && (typeof img.base64 === 'string' || typeof img.url === 'string'))
        .slice(0, 3)
    : [];

  if (!cleanPrompt && validImages.length === 0) {
    res.status(400).json({ error: 'Message prompt or an image attachment is required.' });
    return;
  }
  if (cleanPrompt.length > 12000) {
    res.status(400).json({ error: 'Message prompt exceeds 12,000 characters.' });
    return;
  }

  try {
    const result = await generateAIReply({
      conversationId: typeof conversationId === 'string' ? conversationId : undefined,
      source: 'web',
      prompt: cleanPrompt || 'Identify and describe everything visible in this attached image clearly.',
      images: validImages,
      providerOverride: typeof provider === 'string' && provider.trim() ? provider.trim() : undefined,
    });
    res.json(result);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'AI request failed.' });
  }
});

export default router;
