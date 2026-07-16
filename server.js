const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PUBLIC_DIR = path.join(__dirname, 'public');
const DEFAULT_SETTINGS = Object.freeze({
  roundDuration: 60,
  rounds: 3,
  longWordLength: 8,
  letterSet: 'friendly',
  endWhenSubmitted: false,
});
const FRIENDLY_LETTERS = 'ABCDEFGHILMNOPRSTUW';
const ALL_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const PLAYER_COLORS = ['#ff6b4a', '#7b61ff', '#00a878', '#e7a919', '#d94b9b', '#2787d9'];

function makeCode(rooms) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code;
  do {
    code = Array.from({ length: 4 }, () => alphabet[crypto.randomInt(alphabet.length)]).join('');
  } while (rooms.has(code));
  return code;
}

function tokenize(sentence) {
  return String(sentence || '').match(/[A-Za-z]+(?:['’][A-Za-z]+)*/g) || [];
}

function scoreSentence(sentence, forbiddenLetter, longWordLength = 8) {
  const words = tokenize(sentence);
  const seen = new Set();
  const forbidden = forbiddenLetter.toLowerCase();
  const invalidWords = [];
  const validWords = [];
  let basePoints = 0;
  let bonusPoints = 0;
  let duplicateCount = 0;

  for (const original of words) {
    const word = original.toLowerCase();
    if (word.includes(forbidden)) {
      invalidWords.push(original);
      continue;
    }
    if (seen.has(word)) {
      duplicateCount += 1;
      continue;
    }
    seen.add(word);
    validWords.push(original);
    basePoints += 10;
    if (word.length >= longWordLength) {
      bonusPoints += 5 + (word.length - longWordLength) * 2;
    }
  }

  const penaltyPoints = invalidWords.length * 15;
  return {
    score: Math.max(0, basePoints + bonusPoints - penaltyPoints),
    wordCount: validWords.length,
    longWordCount: validWords.filter((word) => word.length >= longWordLength).length,
    invalidWords,
    duplicateCount,
    basePoints,
    bonusPoints,
    penaltyPoints,
  };
}

function createGameServer() {
  const rooms = new Map();
  const streams = new Map();

  function publicState(room, viewerId) {
    const showSentences = room.status === 'results' || room.status === 'finished';
    const players = [...room.players.values()]
      .map((player) => ({
        id: player.id,
        name: player.name,
        color: player.color,
        connected: player.connected,
        totalScore: player.totalScore,
        roundScore: player.roundScore,
        submitted: player.submitted,
        wordCount: player.wordCount,
        longWordCount: player.longWordCount,
        sentence: showSentences ? player.sentence : undefined,
        breakdown: showSentences ? player.breakdown : undefined,
      }))
      .sort((a, b) => b.totalScore - a.totalScore || b.roundScore - a.roundScore);

    return {
      code: room.code,
      status: room.status,
      hostId: room.hostId,
      meId: viewerId,
      isHost: viewerId === room.hostId,
      settings: room.settings,
      round: room.round,
      forbiddenLetter: room.forbiddenLetter,
      phaseEndsAt: room.phaseEndsAt,
      serverNow: Date.now(),
      isFinalRound: room.round >= room.settings.rounds,
      players,
    };
  }

  function sendState(room) {
    const roomStreams = streams.get(room.code);
    if (!roomStreams) return;
    for (const stream of roomStreams) {
      stream.res.write(`data: ${JSON.stringify(publicState(room, stream.playerId))}\n\n`);
    }
  }

  function chooseLetter(room) {
    const source = room.settings.letterSet === 'all' ? ALL_LETTERS : FRIENDLY_LETTERS;
    let letter;
    do {
      letter = source[crypto.randomInt(source.length)];
    } while (source.length > 1 && letter === room.forbiddenLetter);
    return letter;
  }

  function clearRoomTimer(room) {
    if (room.timer) clearTimeout(room.timer);
    room.timer = null;
  }

  function finishRound(room) {
    if (room.status !== 'playing') return;
    clearRoomTimer(room);
    for (const player of room.players.values()) {
      if (!player.submitted) {
        player.submitted = true;
        player.sentence = '';
        player.roundScore = 0;
        player.wordCount = 0;
        player.longWordCount = 0;
        player.breakdown = scoreSentence('', room.forbiddenLetter, room.settings.longWordLength);
      }
    }
    room.status = 'results';
    room.phaseEndsAt = null;
    sendState(room);
  }

  function beginWriting(room) {
    if (room.status !== 'countdown') return;
    room.status = 'playing';
    room.phaseEndsAt = Date.now() + room.settings.roundDuration * 1000;
    sendState(room);
    room.timer = setTimeout(() => finishRound(room), room.settings.roundDuration * 1000);
  }

  function startRound(room) {
    clearRoomTimer(room);
    room.round += 1;
    room.forbiddenLetter = chooseLetter(room);
    room.status = 'countdown';
    room.phaseEndsAt = Date.now() + 3000;
    for (const player of room.players.values()) {
      player.submitted = false;
      player.roundScore = 0;
      player.wordCount = 0;
      player.longWordCount = 0;
      player.sentence = '';
      player.breakdown = null;
    }
    sendState(room);
    room.timer = setTimeout(() => beginWriting(room), 3000);
  }

  function json(res, status, body) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(body));
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
        if (body.length > 100_000) reject(new Error('Request too large'));
      });
      req.on('end', () => {
        try {
          resolve(body ? JSON.parse(body) : {});
        } catch {
          reject(new Error('Invalid JSON'));
        }
      });
      req.on('error', reject);
    });
  }

  function cleanName(value) {
    return String(value || '').trim().replace(/\s+/g, ' ').slice(0, 18);
  }

  function addPlayer(room, name) {
    const player = {
      id: crypto.randomUUID(),
      name,
      color: PLAYER_COLORS[room.players.size % PLAYER_COLORS.length],
      connected: true,
      totalScore: 0,
      roundScore: 0,
      submitted: false,
      wordCount: 0,
      longWordCount: 0,
      sentence: '',
      breakdown: null,
    };
    room.players.set(player.id, player);
    return player;
  }

  function getRoomAndPlayer(code, playerId) {
    const room = rooms.get(String(code || '').toUpperCase());
    const player = room?.players.get(playerId);
    return { room, player };
  }

  async function handleApi(req, res, url) {
    const parts = url.pathname.split('/').filter(Boolean);

    if (req.method === 'POST' && url.pathname === '/api/rooms') {
      const body = await readBody(req);
      const name = cleanName(body.name);
      if (!name) return json(res, 400, { error: 'Please enter your name.' });
      const code = makeCode(rooms);
      const room = {
        code,
        hostId: null,
        status: 'lobby',
        settings: { ...DEFAULT_SETTINGS },
        round: 0,
        forbiddenLetter: '',
        phaseEndsAt: null,
        players: new Map(),
        timer: null,
      };
      const host = addPlayer(room, name);
      room.hostId = host.id;
      rooms.set(code, room);
      return json(res, 201, { code, playerId: host.id });
    }

    if (req.method === 'POST' && parts[0] === 'api' && parts[1] === 'rooms' && parts[3] === 'join') {
      const code = String(parts[2] || '').toUpperCase();
      const room = rooms.get(code);
      if (!room) return json(res, 404, { error: 'That room could not be found.' });
      if (room.status !== 'lobby') return json(res, 409, { error: 'That game has already started.' });
      if (room.players.size >= 8) return json(res, 409, { error: 'That room is full.' });
      const body = await readBody(req);
      const name = cleanName(body.name);
      if (!name) return json(res, 400, { error: 'Please enter your name.' });
      if ([...room.players.values()].some((player) => player.name.toLowerCase() === name.toLowerCase())) {
        return json(res, 409, { error: 'Someone in that room already has that name.' });
      }
      const player = addPlayer(room, name);
      sendState(room);
      return json(res, 201, { code, playerId: player.id });
    }

    if (req.method === 'GET' && parts[0] === 'api' && parts[1] === 'rooms' && parts.length === 3) {
      const playerId = url.searchParams.get('playerId');
      const { room, player } = getRoomAndPlayer(parts[2], playerId);
      if (!room || !player) return json(res, 404, { error: 'Your game session has expired.' });
      return json(res, 200, publicState(room, playerId));
    }

    if (req.method === 'GET' && parts[0] === 'api' && parts[1] === 'rooms' && parts[3] === 'events') {
      const playerId = url.searchParams.get('playerId');
      const { room, player } = getRoomAndPlayer(parts[2], playerId);
      if (!room || !player) return json(res, 404, { error: 'Your game session has expired.' });
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      res.write(`data: ${JSON.stringify(publicState(room, playerId))}\n\n`);
      player.connected = true;
      const stream = { res, playerId };
      if (!streams.has(room.code)) streams.set(room.code, new Set());
      streams.get(room.code).add(stream);
      req.on('close', () => {
        streams.get(room.code)?.delete(stream);
        const hasAnotherStream = [...(streams.get(room.code) || [])].some((item) => item.playerId === playerId);
        if (!hasAnotherStream && room.players.has(playerId)) {
          player.connected = false;
          sendState(room);
        }
      });
      return;
    }

    if (req.method === 'PATCH' && parts[0] === 'api' && parts[1] === 'rooms' && parts[3] === 'settings') {
      const body = await readBody(req);
      const { room, player } = getRoomAndPlayer(parts[2], body.playerId);
      if (!room || !player) return json(res, 404, { error: 'Room not found.' });
      if (room.hostId !== player.id) return json(res, 403, { error: 'Only the host can change settings.' });
      if (room.status !== 'lobby') return json(res, 409, { error: 'Settings are locked after the game starts.' });
      const next = body.settings || {};
      const durationOptions = [30, 45, 60, 90, 120];
      const roundOptions = [1, 3, 5, 7];
      const lengthOptions = [7, 8, 9, 10];
      room.settings = {
        roundDuration: durationOptions.includes(Number(next.roundDuration)) ? Number(next.roundDuration) : room.settings.roundDuration,
        rounds: roundOptions.includes(Number(next.rounds)) ? Number(next.rounds) : room.settings.rounds,
        longWordLength: lengthOptions.includes(Number(next.longWordLength)) ? Number(next.longWordLength) : room.settings.longWordLength,
        letterSet: ['friendly', 'all'].includes(next.letterSet) ? next.letterSet : room.settings.letterSet,
        endWhenSubmitted: Boolean(next.endWhenSubmitted),
      };
      sendState(room);
      return json(res, 200, { ok: true });
    }

    if (req.method === 'POST' && parts[0] === 'api' && parts[1] === 'rooms' && parts[3] === 'start') {
      const body = await readBody(req);
      const { room, player } = getRoomAndPlayer(parts[2], body.playerId);
      if (!room || !player) return json(res, 404, { error: 'Room not found.' });
      if (room.hostId !== player.id) return json(res, 403, { error: 'Only the host can start.' });
      if (room.status !== 'lobby') return json(res, 409, { error: 'The game has already started.' });
      startRound(room);
      return json(res, 200, { ok: true });
    }

    if (req.method === 'POST' && parts[0] === 'api' && parts[1] === 'rooms' && parts[3] === 'submit') {
      const body = await readBody(req);
      const { room, player } = getRoomAndPlayer(parts[2], body.playerId);
      if (!room || !player) return json(res, 404, { error: 'Room not found.' });
      if (room.status !== 'playing') return json(res, 409, { error: 'This round is not accepting answers.' });
      if (player.submitted) return json(res, 409, { error: 'You already locked in your answer.' });
      const sentence = String(body.sentence || '').trim().slice(0, 1000);
      const breakdown = scoreSentence(sentence, room.forbiddenLetter, room.settings.longWordLength);
      player.sentence = sentence;
      player.breakdown = breakdown;
      player.roundScore = breakdown.score;
      player.wordCount = breakdown.wordCount;
      player.longWordCount = breakdown.longWordCount;
      player.totalScore += breakdown.score;
      player.submitted = true;
      sendState(room);
      const activePlayers = [...room.players.values()].filter((item) => item.connected);
      if (room.settings.endWhenSubmitted && activePlayers.length && activePlayers.every((item) => item.submitted)) {
        finishRound(room);
      }
      return json(res, 200, { score: breakdown.score });
    }

    if (req.method === 'POST' && parts[0] === 'api' && parts[1] === 'rooms' && parts[3] === 'next') {
      const body = await readBody(req);
      const { room, player } = getRoomAndPlayer(parts[2], body.playerId);
      if (!room || !player) return json(res, 404, { error: 'Room not found.' });
      if (room.hostId !== player.id) return json(res, 403, { error: 'Only the host can continue.' });
      if (room.status !== 'results') return json(res, 409, { error: 'The round is not finished.' });
      if (room.round < room.settings.rounds) startRound(room);
      else {
        room.status = 'finished';
        sendState(room);
      }
      return json(res, 200, { ok: true });
    }

    if (req.method === 'POST' && parts[0] === 'api' && parts[1] === 'rooms' && parts[3] === 'rematch') {
      const body = await readBody(req);
      const { room, player } = getRoomAndPlayer(parts[2], body.playerId);
      if (!room || !player) return json(res, 404, { error: 'Room not found.' });
      if (room.hostId !== player.id) return json(res, 403, { error: 'Only the host can set up a rematch.' });
      if (room.status !== 'finished') return json(res, 409, { error: 'Finish this game first.' });
      room.status = 'lobby';
      room.round = 0;
      room.forbiddenLetter = '';
      room.phaseEndsAt = null;
      for (const item of room.players.values()) {
        item.totalScore = 0;
        item.roundScore = 0;
        item.submitted = false;
        item.wordCount = 0;
        item.longWordCount = 0;
        item.sentence = '';
        item.breakdown = null;
      }
      sendState(room);
      return json(res, 200, { ok: true });
    }

    return json(res, 404, { error: 'Not found.' });
  }

  function serveStatic(req, res, url) {
    const requestPath = url.pathname === '/' ? '/index.html' : url.pathname;
    const filePath = path.normalize(path.join(PUBLIC_DIR, requestPath));
    if (!filePath.startsWith(PUBLIC_DIR)) {
      res.writeHead(403);
      return res.end('Forbidden');
    }
    fs.readFile(filePath, (error, data) => {
      if (error) {
        if (!path.extname(requestPath)) {
          return fs.readFile(path.join(PUBLIC_DIR, 'index.html'), (indexError, indexData) => {
            if (indexError) {
              res.writeHead(404);
              return res.end('Not found');
            }
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(indexData);
          });
        }
        res.writeHead(404);
        return res.end('Not found');
      }
      const extension = path.extname(filePath);
      const contentTypes = {
        '.html': 'text/html; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.js': 'text/javascript; charset=utf-8',
        '.svg': 'image/svg+xml',
      };
      res.writeHead(200, { 'Content-Type': contentTypes[extension] || 'application/octet-stream' });
      res.end(data);
    });
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    try {
      if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
      else serveStatic(req, res, url);
    } catch (error) {
      json(res, error.message === 'Invalid JSON' ? 400 : 500, { error: error.message || 'Something went wrong.' });
    }
  });

  server.on('close', () => {
    for (const room of rooms.values()) clearRoomTimer(room);
  });
  return { server, rooms };
}

const { server } = createGameServer();

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  server.listen(port, () => {
    console.log(`Lipogram is ready at http://localhost:${port}`);
  });
}

server.createGameServer = createGameServer;
server.scoreSentence = scoreSentence;
server.tokenize = tokenize;

module.exports = server;
