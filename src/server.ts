import express from 'express';
import path from 'node:path';
import { config, ROOT } from './config';
import './db';
import { api } from './routes/api';
import { ensureAdminSeed } from './services/auth';
import * as queue from './services/queue';

ensureAdminSeed();
queue.resume();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((_req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'SAMEORIGIN' });
  next();
});

app.use('/api', api);

const pub = path.join(ROOT, 'public');
app.use(express.static(pub, { index: false, maxAge: 0 }));
app.get('/invite/:code', (_req, res) => res.sendFile(path.join(pub, 'invite.html')));
app.get(['/', '/login', '/admin', '/admin/*'], (_req, res) => res.sendFile(path.join(pub, 'admin.html')));
app.use((_req, res) => res.status(404).sendFile(path.join(pub, '404.html')));

app.listen(config.port, () => {
  console.log(`YEP Guest Manager chạy tại ${config.appUrl}  (mail driver: ${config.mail.driver})`);
});
