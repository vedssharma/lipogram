const test = require('node:test');
const assert = require('node:assert/strict');
const { createGameServer, scoreSentence, tokenize } = require('../server');

test('tokenize supports contractions and punctuation', () => {
  assert.deepEqual(tokenize("Bright stars, can't wait!"), ['Bright', 'stars', "can't", 'wait']);
});

test('scoring rewards unique words and long words', () => {
  const result = scoreSentence('Bright stars drift silently bright', 'o', 8);
  assert.equal(result.wordCount, 4);
  assert.equal(result.duplicateCount, 1);
  assert.equal(result.longWordCount, 1);
  assert.equal(result.basePoints, 40);
  assert.equal(result.bonusPoints, 5);
  assert.equal(result.score, 45);
});

test('scoring penalizes every word containing the forbidden letter', () => {
  const result = scoreSentence('soft clouds drift above hills', 'o', 8);
  assert.deepEqual(result.invalidWords, ['soft', 'clouds', 'above']);
  assert.equal(result.penaltyPoints, 45);
  assert.equal(result.score, 0);
});

test('players can create, join, and update a room', async (t) => {
  const { server } = createGameServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;

  const createdResponse = await fetch(`${base}/api/rooms`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Ada' }),
  });
  assert.equal(createdResponse.status, 201);
  const created = await createdResponse.json();
  assert.match(created.code, /^[A-Z]{4}$/);

  const joinedResponse = await fetch(`${base}/api/rooms/${created.code}/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Lin' }),
  });
  assert.equal(joinedResponse.status, 201);

  const settingsResponse = await fetch(`${base}/api/rooms/${created.code}/settings`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      playerId: created.playerId,
      settings: { roundDuration: 45, rounds: 5, longWordLength: 9, letterSet: 'all', endWhenSubmitted: true },
    }),
  });
  assert.equal(settingsResponse.status, 200);

  const stateResponse = await fetch(`${base}/api/rooms/${created.code}?playerId=${created.playerId}`);
  const state = await stateResponse.json();
  assert.equal(state.players.length, 2);
  assert.deepEqual(state.settings, { roundDuration: 45, rounds: 5, longWordLength: 9, letterSet: 'all', endWhenSubmitted: true });
});
