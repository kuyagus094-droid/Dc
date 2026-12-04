import { Router } from 'express';
import { requireAuth } from '../middleware/auth.ts';
import { clearAllLogs, queryLogs } from '../services/logService.ts';

const router = Router();
router.use(requireAuth);

router.get('/', (req, res) => {
  const logs = queryLogs({
    search: typeof req.query.search === 'string' ? req.query.search : undefined,
    level: typeof req.query.level === 'string' ? req.query.level : undefined,
    category: typeof req.query.category === 'string' ? req.query.category : undefined,
    limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : 150,
  });
  res.json({ logs });
});

router.delete('/', (_req, res) => {
  clearAllLogs();
  res.json({ ok: true });
});

export default router;
