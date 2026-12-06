const express = require('express');
const app = express();
app.use(express.json({ limit: '5mb' }));

// CORS para todo
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', 'Content-Type');
  res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});

// Almacenamiento en memoria (se limpia al reiniciar el server)
// Para producción usar Redis o una DB
const sessions = new Map(); // sessionId -> { code, createdAt, results }

// ==========================================
// ENDPOINTS PARA LA APP DEL STAFF
// ==========================================

// Crear sesión (el staff genera link)
app.post('/session', (req, res) => {
  const { sessionId, code } = req.body;
  if (!sessionId || !code) return res.status(400).json({ error: 'Faltan datos' });

  sessions.set(sessionId, {
    code,
    createdAt: Date.now(),
    results: null,
    status: 'waiting' // waiting | complete
  });

  // Limpiar después de 1 hora
  setTimeout(() => sessions.delete(sessionId), 60 * 60 * 1000);

  res.json({ ok: true });
});

// Consultar resultados (staff hace polling)
app.get('/results/:sessionId', (req, res) => {
  const session = sessions.get(req.params.sessionId);
  if (!session) return res.status(404).json({ error: 'Sesión no encontrada' });

  if (!session.results) {
    return res.json({ status: 'waiting' });
  }

  res.json({ status: 'complete', data: session.results });
});

// ==========================================
// ENDPOINTS PARA EL CLIENTE (.EXE del usuario)
// ==========================================

// Verificar código
app.post('/verify', (req, res) => {
  const { code, sessionId } = req.body;
  const session = sessions.get(sessionId);

  if (!session) return res.json({ valid: false, reason: 'Sesión expirada o inválida' });

  // Expirar sesiones de más de 30 minutos
  if (Date.now() - session.createdAt > 30 * 60 * 1000) {
    sessions.delete(sessionId);
    return res.json({ valid: false, reason: 'Sesión expirada' });
  }

  if (session.code !== code) {
    return res.json({ valid: false, reason: 'Código incorrecto' });
  }

  res.json({ valid: true });
});

// Recibir resultados del escaneo
app.post('/submit/:sessionId', (req, res) => {
  const session = sessions.get(req.params.sessionId);
  if (!session) return res.status(404).json({ error: 'Sesión no encontrada' });

  session.results = req.body;
  session.status = 'complete';

  res.json({ ok: true });
});

// Health check
app.get('/', (req, res) => res.json({ status: 'KMR Relay OK', sessions: sessions.size }));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`KMR Relay corriendo en puerto ${PORT}`));
