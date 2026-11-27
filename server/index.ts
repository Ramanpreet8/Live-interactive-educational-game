import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import { GameManager } from './game.js';
import { Quiz } from '../shared/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
});

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3001;

app.get('/api/quizzes', (_req, res) => {
  const quizzesPath = path.join(__dirname, 'quizzes');
  const quizzes = fs.readdirSync(quizzesPath)
    .filter((file) => file.endsWith('.json'))
    .flatMap((file) => {
      try {
        const quiz = JSON.parse(fs.readFileSync(path.join(quizzesPath, file), 'utf-8')) as Quiz;
        return [{
          id: quiz.id,
          title: quiz.title,
          description: quiz.description,
          questionCount: quiz.questions.length,
        }];
      } catch (error) {
        console.error(`Failed to parse quiz file ${file}:`, error);
        return [];
      }
    });

  res.json(quizzes);
});

// Production: serve built client from dist/
const distPath = path.resolve(__dirname, '../dist');
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/socket.io')) return next();
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

const gameManager = new GameManager(io);
gameManager.init();

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`Live Quiz Game server listening on http://0.0.0.0:${PORT}`);
});
