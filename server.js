const express = require('express');
const app = express();
app.use(express.json({ limit: '5mb' }));

// CORS
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', 'Content-Type');
  res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});

// ─── Upstash Redis REST API ───────────────────────────────────────────────────
const REDIS_URL   = process.env.UPSTASH_REDIS_REST_URL;
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;

async function redisSet(key, value, exSeconds) {
  await fetch(`${REDIS_URL}/set/${encodeURIComponent(key)}/${encodeURIComponent(JSON.stringify(value))}/ex/${exSeconds}`, {
    headers: { Authorization: `Bearer ${REDIS_TOKEN}` }
  });
}

async function redisGet(key) {
  const res = await fetch(`${REDIS_URL}/get/${encodeURIComponent(key)}`, {
    headers: { Authorization: `Bearer ${REDIS_TOKEN}` }
  });
  const data = await res.json();
  return data.result ? JSON.parse(decodeURIComponent(data.result)) : null;
}

async function redisDel(key) {
  await fetch(`${REDIS_URL}/del/${encodeURIComponent(key)}`, {
    headers: { Authorization: `Bearer ${REDIS_TOKEN}` }
  });
}

// ─── STAFF ENDPOINTS ──────────────────────────────────────────────────────────

// Crear sesión
app.post('/session', async (req, res) => {
  const { sessionId, code, game } = req.body;
  if (!sessionId || !code) return res.status(400).json({ error: 'Faltan datos' });

  await redisSet(`session:${sessionId}`, {
    code,
    game: game || 'fivem',
    createdAt: Date.now(),
    results: null,
    status: 'waiting'
  }, 60 * 60); // expira en 1 hora

  res.json({ ok: true });
});

// Consultar resultados (staff hace polling)
app.get('/results/:sessionId', async (req, res) => {
  const session = await redisGet(`session:${req.params.sessionId}`);
  if (!session) return res.status(404).json({ error: 'Sesión no encontrada' });

  if (!session.results) return res.json({ status: 'waiting' });
  res.json({ status: 'complete', data: session.results });
});

// ─── CLIENT ENDPOINTS ─────────────────────────────────────────────────────────

// Verificar código
app.post('/verify', async (req, res) => {
  const { code, sessionId } = req.body;
  const session = await redisGet(`session:${sessionId}`);

  if (!session) return res.json({ valid: false, reason: 'Sesión expirada o inválida' });

  // Expirar sesiones de más de 30 minutos
  if (Date.now() - session.createdAt > 30 * 60 * 1000) {
    await redisDel(`session:${sessionId}`);
    return res.json({ valid: false, reason: 'Sesión expirada' });
  }

  if (session.code !== code) {
    return res.json({ valid: false, reason: 'Código incorrecto' });
  }

  res.json({ valid: true });
});

// Recibir resultados del escaneo
app.post('/submit/:sessionId', async (req, res) => {
  const session = await redisGet(`session:${req.params.sessionId}`);
  if (!session) return res.status(404).json({ error: 'Sesión no encontrada' });

  session.results = req.body;
  session.status = 'complete';
  await redisSet(`session:${req.params.sessionId}`, session, 60 * 60);

  res.json({ ok: true });
});

// Health check
app.get('/', (req, res) => res.json({ status: 'KMR Relay OK', redis: !!REDIS_URL }));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`KMR Relay corriendo en puerto ${PORT}`));
