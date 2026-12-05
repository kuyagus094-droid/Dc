import { Router } from 'express';
import { resyncSlashCommandsIfReady } from '../bot/events.ts';
import {
  deleteCommandFile,
  getPublicCommandSummaries,
  loadCommands,
  readCommandSource,
  saveCommandSource,
  setCommandAdminOnly,
  setCommandEnabled,
} from '../bot/loader.ts';
import { emitBotStatus } from '../bot/lifecycle.ts';
import { requireAuth } from '../middleware/auth.ts';
import { isNonEmptyString, isValidCommandFilename } from '../middleware/validation.ts';
import {
  formatGeneratorError,
  generateCommandFromPrompt,
} from '../services/commandGeneratorService.ts';

const router = Router();
router.use(requireAuth);

router.get('/', (_req, res) => {
  res.json({ commands: getPublicCommandSummaries() });
});

router.post('/reload', async (_req, res) => {
  await loadCommands();
  await resyncSlashCommandsIfReady();
  emitBotStatus();
  res.json({ commands: getPublicCommandSummaries() });
});

router.post('/generate', async (req, res) => {
  try {
    const { prompt, currentCode, provider } = req.body || {};
    if (!isNonEmptyString(prompt, 2000)) {
      res.status(400).json({ error: 'Please describe the command you want to build (1–2000 characters).' });
      return;
    }
    const generated = await generateCommandFromPrompt({
      prompt,
      currentCode: typeof currentCode === 'string' ? currentCode : undefined,
      providerKey: typeof provider === 'string' ? provider : undefined,
    });
    res.json({ generated });
  } catch (err) {
    res.status(400).json({ error: formatGeneratorError(err) });
  }
});

router.patch('/:name/toggle', async (req, res) => {
  const { name } = req.params;
  const { enabled } = req.body || {};
  if (typeof enabled !== 'boolean') {
    res.status(400).json({ error: 'Boolean `enabled` field is required.' });
    return;
  }
  const ok = setCommandEnabled(name, enabled);
  if (!ok) {
    res.status(404).json({ error: `Command '${name}' not found.` });
    return;
  }
  await resyncSlashCommandsIfReady();
  emitBotStatus();
  res.json({ commands: getPublicCommandSummaries() });
});

router.patch('/:name/admin-only', (req, res) => {
  const { name } = req.params;
  const { admin_only } = req.body || {};
  if (typeof admin_only !== 'boolean') {
    res.status(400).json({ error: 'Boolean `admin_only` field is required.' });
    return;
  }
  const ok = setCommandAdminOnly(name, admin_only);
  if (!ok) {
    res.status(404).json({ error: `Command '${name}' not found.` });
    return;
  }
  emitBotStatus();
  res.json({ commands: getPublicCommandSummaries() });
});

router.get('/:filename/source', (req, res) => {
  try {
    const code = readCommandSource(req.params.filename);
    res.json({ filename: req.params.filename, code });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to read command file.' });
  }
});

router.put('/:filename/source', async (req, res) => {
  try {
    const { code } = req.body || {};
    if (!isNonEmptyString(code, 50000)) {
      res.status(400).json({ error: 'Valid command source code is required.' });
      return;
    }
    await saveCommandSource(req.params.filename, code);
    await resyncSlashCommandsIfReady();
    emitBotStatus();
    res.json({ commands: getPublicCommandSummaries() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to save command file.' });
  }
});

router.post('/', async (req, res) => {
  try {
    const { filename, code, admin_only } = req.body || {};
    if (!isNonEmptyString(filename, 40) || !isValidCommandFilename(filename)) {
      res.status(400).json({
        error: 'Filename must be lowercase letters, numbers, dashes, or underscores ending in .js (e.g. quote.js).',
      });
      return;
    }
    if (!isNonEmptyString(code, 50000)) {
      res.status(400).json({ error: 'Command source code is required.' });
      return;
    }
    const loaded = await saveCommandSource(filename, code);
    if (typeof admin_only === 'boolean') {
      const target = loaded.find((c) => c.filename === filename);
      if (target) {
        setCommandAdminOnly(target.name, admin_only);
      }
    }
    await resyncSlashCommandsIfReady();
    emitBotStatus();
    res.status(201).json({ commands: getPublicCommandSummaries() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to create command file.' });
  }
});

router.delete('/:filename', async (req, res) => {
  try {
    await deleteCommandFile(req.params.filename);
    await resyncSlashCommandsIfReady();
    emitBotStatus();
    res.json({ commands: getPublicCommandSummaries() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to delete command file.' });
  }
});

export default router;
