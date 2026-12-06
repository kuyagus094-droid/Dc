import 'dotenv/config';
import http from 'http';
import path from 'path';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { Server as SocketIOServer } from 'socket.io';
import { closeDatabaseGracefully, initializeDatabase } from './src/server/config/database.ts';
import { loadCommands } from './src/server/bot/loader.ts';
import { attachLifecycleSocket, getBotStatus } from './src/server/bot/lifecycle.ts';
import { validateSessionToken } from './src/server/middleware/auth.ts';
import { generateAIReply } from './src/server/services/aiService.ts';
import { attachLogSocket, logActivity } from './src/server/services/logService.ts';
import { attachModerationSocket } from './src/server/services/moderationService.ts';
import authRoutes from './src/server/routes/auth.ts';
import botRoutes from './src/server/routes/bot.ts';
import commandRoutes from './src/server/routes/commands.ts';
import aiRoutes from './src/server/routes/ai.ts';
import logRoutes from './src/server/routes/logs.ts';
import { botRuntime } from './src/server/bot/client.ts';
import { startGiveawayScheduler } from './src/server/services/communityService.ts';
import moderationRoutes from './src/server/routes/moderation.ts';
import communityRoutes from './src/server/routes/community.ts';
import extrasRoutes from './src/server/routes/extras.ts';
import suiteRoutes from './src/server/routes/suite.ts';
import toolsRoutes from './src/server/routes/tools.ts';
import { startExtrasScheduler } from './src/server/services/extrasService.ts';

async function bootstrap() {
  await initializeDatabase();
  await loadCommands();
  startGiveawayScheduler(() => botRuntime.client);
  startExtrasScheduler(() => botRuntime.client);

  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      frameguard: false,
    })
  );

  app.use('/api/moderation/test-image', express.json({ limit: '12mb' }));
  app.use('/api/ai/chat', express.json({ limit: '15mb' }));
  app.use(express.json({ limit: '1mb' }));

  const authLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication attempts. Please wait a minute.' },
  });

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 240,
    standardHeaders: true,
    legacyHeaders: false,
  });

  app.use('/api/auth', authLimiter, authRoutes);
  app.use('/api/bot', apiLimiter, botRoutes);
  app.use('/api/commands', apiLimiter, commandRoutes);
  app.use('/api/ai', apiLimiter, aiRoutes);
  app.use('/api/logs', apiLimiter, logRoutes);
  app.use('/api/moderation', apiLimiter, moderationRoutes);
  app.use('/api/community', apiLimiter, communityRoutes);
  app.use('/api/extras', apiLimiter, extrasRoutes);
  app.use('/api/suite', apiLimiter, suiteRoutes);
  app.use('/api/tools', apiLimiter, toolsRoutes);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'sacred-discord-ai-platform' });
  });

  const server = http.createServer(app);

  const io = new SocketIOServer(server, {
    path: '/socket.io',
    maxHttpBufferSize: 15 * 1024 * 1024,
    cors: {
      origin: false,
    },
  });

  io.use((socket, next) => {
    const token = typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : '';
    if (!validateSessionToken(token)) {
      next(new Error('Unauthorized'));
      return;
    }
    next();
  });

  io.on('connection', (socket) => {
    socket.join('authenticated');
    socket.emit('bot:status', getBotStatus());

    socket.on(
      'chat:send',
      async (
        payload: {
          conversationId?: string;
          prompt?: string;
          provider?: string;
          images?: Array<{ base64?: string; url?: string; mimeType?: string; filename?: string }>;
        },
        ack
      ) => {
        try {
          const cleanPrompt = typeof payload?.prompt === 'string' ? payload.prompt.trim() : '';
          const validImages = Array.isArray(payload?.images)
            ? payload.images
                .filter((img) => img && (typeof img.base64 === 'string' || typeof img.url === 'string'))
                .slice(0, 3)
            : [];

          if (!cleanPrompt && validImages.length === 0) {
            if (typeof ack === 'function') ack({ error: 'Prompt or image attachment is required.' });
            return;
          }
          if (cleanPrompt.length > 12000) {
            if (typeof ack === 'function') ack({ error: 'Prompt exceeds 12,000 characters.' });
            return;
          }
          socket.emit('chat:typing', { conversationId: payload.conversationId || null, typing: true });
          const result = await generateAIReply({
            conversationId: typeof payload.conversationId === 'string' ? payload.conversationId : undefined,
            source: 'web',
            prompt: cleanPrompt || 'Identify and describe everything visible in this attached image clearly.',
            images: validImages,
            providerOverride: typeof payload.provider === 'string' && payload.provider.trim() ? payload.provider.trim() : undefined,
          });
          socket.emit('chat:typing', { conversationId: result.conversationId, typing: false });
          if (typeof ack === 'function') ack({ ok: true, result });
        } catch (err) {
          socket.emit('chat:typing', { conversationId: payload?.conversationId || null, typing: false });
          const msg = err instanceof Error ? err.message : 'AI request failed.';
          if (typeof ack === 'function') ack({ error: msg });
        }
      }
    );
  });

  attachLogSocket(io);
  attachLifecycleSocket(io);
  attachModerationSocket(io);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  server.listen(port, '0.0.0.0', () => {
    logActivity('info', 'system', `Sacred Discord AI Platform listening on port ${port}`);
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[Server] Received ${signal}. Flushing database and closing connections...`);
    try {
      await closeDatabaseGracefully();
    } catch (err) {
      console.error('[Server] Error during database shutdown:', err);
    }
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };

  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  process.once('SIGINT', () => void shutdown('SIGINT'));
}

bootstrap().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
