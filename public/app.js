const app = document.querySelector('#app');
const toast = document.querySelector('#toast');
const SESSION_KEY = 'lipogram-session';

let game = null;
let session = readSession();
let stream = null;
let clockOffset = 0;
let tickTimer = null;
let landingError = '';
let busy = false;
const drafts = new Map();

const icons = {
  arrow: '<svg class="button-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  copy: '<svg class="button-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="11" height="11" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></svg>',
  check: '<svg class="button-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 4 4L19 6"/></svg>',
  exit: '<svg class="button-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 17l5-5-5-5M15 12H3M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/></svg>',
  bolt: '<svg class="inline-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m13 2-9 12h8l-1 8 9-12h-8l1-8Z"/></svg>',
  trophy: '<svg width="76" height="76" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4Z"/><path d="M7 6H4v2a4 4 0 0 0 4 4M17 6h3v2a4 4 0 0 1-4 4"/></svg>',
};

function readSession() {
  try {
    return JSON.parse(sessionStorage.getItem(SESSION_KEY)) || null;
  } catch {
    return null;
  }
}

function saveSession(value) {
  session = value;
  if (value) sessionStorage.setItem(SESSION_KEY, JSON.stringify(value));
  else sessionStorage.removeItem(SESSION_KEY);
}

function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function initials(name) {
  return name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('');
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove('show'), 2200);
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  let data;
  try {
    data = await response.json();
  } catch {
    data = {};
  }
  if (!response.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}

function header(inRoom = false) {
  return `
    <header class="site-header">
      <a class="brand" href="#" data-action="home" aria-label="Lipogram home">
        <span class="brand-mark"><span>L</span></span>
        LIPOGRAM
      </a>
      ${inRoom ? `
        <div class="header-actions">
          <span class="room-chip"><span class="online-dot"></span> Room <strong>${esc(game.code)}</strong></span>
          <button class="ghost-button" type="button" data-action="leave">${icons.exit}<span>Leave</span></button>
        </div>
      ` : '<span class="status-pill room-chip"><span class="online-dot"></span> Live multiplayer</span>'}
    </header>
  `;
}

function renderLanding() {
  const roomParam = new URLSearchParams(location.search).get('room')?.toUpperCase().slice(0, 4) || '';
  app.innerHTML = `
    <div class="app-shell landing">
      ${header(false)}
      <main>
        <section class="hero">
          <div class="hero-copy">
            <span class="eyebrow"><span class="spark">✦</span> A game of clever words</span>
            <h1>Say more.<br><span class="accent">Use less.</span></h1>
            <p class="hero-subtitle">Race your friends to write the longest sentence — with one very important letter completely off limits.</p>
            <div class="entry-card">
              <div class="name-row">
                <input id="player-name" maxlength="18" autocomplete="name" placeholder="What should we call you?" aria-label="Your name" />
                <button class="primary-button" type="button" data-action="create">Create a game ${icons.arrow}</button>
              </div>
              <div class="entry-divider">or join friends</div>
              <div class="join-row">
                <input id="room-code" value="${esc(roomParam)}" maxlength="4" autocomplete="off" placeholder="ROOM CODE" aria-label="Room code" />
                <button class="secondary-button" type="button" data-action="join">Join room</button>
              </div>
              <div class="form-error" role="alert">${esc(landingError)}</div>
            </div>
            <div class="trust-line">
              <div class="avatars-stack">
                <span style="background:#ff6b4a">M</span><span style="background:#6954e8">J</span><span style="background:#0f9f73">R</span>
              </div>
              2–8 players · no account needed
            </div>
          </div>

          <div class="hero-demo-wrap" aria-label="Example Lipogram round">
            <span class="doodle-star">✦</span><span class="doodle-dots">···</span><span class="doodle-loop"></span>
            <div class="demo-card">
              <div class="demo-topbar">
                <span class="demo-round">Round 2 of 3</span>
                <span class="demo-timer">◷ 00:42</span>
              </div>
              <div class="demo-letter-zone">
                <div class="demo-letter">O</div>
                <div><small>Forbidden letter</small><strong>Write without using it!</strong></div>
              </div>
              <div class="demo-writing"><p>Bright stars fill the midnight sky as playful winds drift gently past silent trees<span class="cursor"></span></p></div>
              <div class="demo-stats"><span class="mini-pill">13 words</span><span class="mini-pill bonus">✦ 2 long-word bonuses</span></div>
            </div>
          </div>
        </section>

        <section class="how-strip" aria-label="How it works">
          <article class="how-card"><span class="how-number">01</span><div><h3>Get your letter</h3><p>Every round reveals one letter nobody can use.</p></div></article>
          <article class="how-card"><span class="how-number">02</span><div><h3>Write against time</h3><p>Build the longest sentence before the clock runs out.</p></div></article>
          <article class="how-card"><span class="how-number">03</span><div><h3>Outsmart your friends</h3><p>Score for unique words and earn bonuses for long ones.</p></div></article>
        </section>
      </main>
    </div>
  `;
}

function renderLobby() {
  const playerCards = game.players.map((player) => `
    <div class="player-card">
      <span class="avatar" style="background:${player.color}">${esc(initials(player.name))}</span>
      <span class="player-meta"><strong>${esc(player.name)}${player.id === game.meId ? ' (you)' : ''}</strong><small>${player.connected ? 'Ready to play' : 'Reconnecting…'}</small></span>
      ${player.id === game.hostId ? '<span class="host-tag">Host</span>' : ''}
    </div>
  `).join('');
  const waitingSlots = Array.from({ length: Math.max(0, Math.min(2, 8 - game.players.length)) }, () => '<div class="waiting-slot">+ Waiting for a player</div>').join('');
  const s = game.settings;
  app.innerHTML = `
    <div class="app-shell">
      ${header(true)}
      <main class="room-main">
        <div class="page-intro">
          <div><span class="eyebrow"><span class="spark">✦</span> Game room</span><h1>Gather your wordsmiths.</h1><p>Share the room code, tune the rules, then let the linguistic chaos begin.</p></div>
          <button class="secondary-button" type="button" data-action="copy-link">${icons.copy} Invite friends</button>
        </div>
        <div class="lobby-layout">
          <section class="panel">
            <div class="panel-header"><h2>Players</h2><span class="count-badge">${game.players.length} / 8</span></div>
            <div class="player-list">${playerCards}${waitingSlots}</div>
            <div class="share-box"><div><small>Room code</small><div class="share-code">${esc(game.code)}</div></div><button class="copy-button" type="button" data-action="copy-code">${icons.copy} Copy code</button></div>
          </section>
          <section class="panel">
            <div class="panel-header"><h2>Game settings</h2>${game.isHost ? '<span class="host-tag">Host controls</span>' : ''}</div>
            <div class="settings-list">
              ${settingSelect('Round timer', 'Time to write each sentence', 'roundDuration', [[30,'30 seconds'],[45,'45 seconds'],[60,'1 minute'],[90,'90 seconds'],[120,'2 minutes']], s.roundDuration)}
              ${settingSelect('Number of rounds', 'Most total points wins the game', 'rounds', [[1,'1 round'],[3,'3 rounds'],[5,'5 rounds'],[7,'7 rounds']], s.rounds)}
              ${settingSelect('Long word bonus', 'Extra points start at this length', 'longWordLength', [[7,'7+ letters'],[8,'8+ letters'],[9,'9+ letters'],[10,'10+ letters']], s.longWordLength)}
              ${settingSelect('Letter mix', 'Friendly skips the trickiest letters', 'letterSet', [['friendly','Friendly'],['all','All letters']], s.letterSet)}
              <div class="setting-row"><div class="setting-copy"><strong>Finish when everyone submits</strong><small>Skip the remaining timer once all answers are locked</small></div><div class="setting-control"><label class="toggle"><input type="checkbox" data-setting="endWhenSubmitted" ${s.endWhenSubmitted ? 'checked' : ''} ${game.isHost ? '' : 'disabled'}><span></span></label></div></div>
            </div>
            ${game.isHost ? `<div class="lobby-cta"><button class="primary-button coral large" type="button" data-action="start" ${busy ? 'disabled' : ''}>Start the game ${icons.arrow}</button></div>` : '<div class="host-waiting"><span><strong>The host is choosing the rules.</strong><br>Hang tight — you’re all set.</span></div>'}
          </section>
        </div>
      </main>
    </div>
  `;
}

function settingSelect(title, help, key, options, value) {
  return `<div class="setting-row"><div class="setting-copy"><strong>${title}</strong><small>${help}</small></div><div class="setting-control"><select data-setting="${key}" ${game.isHost ? '' : 'disabled'}>${options.map(([optionValue, label]) => `<option value="${optionValue}" ${String(optionValue) === String(value) ? 'selected' : ''}>${label}</option>`).join('')}</select></div></div>`;
}

function roundDots() {
  return Array.from({ length: game.settings.rounds }, (_, index) => `<i class="${index < game.round ? 'done' : ''}"></i>`).join('');
}

function playerSidebar() {
  return `
    <aside class="panel player-sidebar">
      <div class="sidebar-heading"><h3>Players</h3><span class="count-badge">${game.players.filter((p) => p.submitted).length}/${game.players.length} in</span></div>
      <div class="sidebar-players">
        ${game.players.map((player) => `
          <div class="sidebar-player ${player.id === game.meId ? 'me' : ''}">
            <span class="avatar" style="background:${player.color}">${esc(initials(player.name))}</span>
            <strong>${esc(player.name)}${player.id === game.meId ? ' · you' : ''}</strong>
            <span class="player-state ${player.submitted ? 'ready' : ''}">${player.submitted ? '✓ Locked' : 'Writing…'}</span>
          </div>
        `).join('')}
      </div>
      <div class="score-tip"><strong>${icons.bolt} Scoring tip</strong><p>Every unique word is 10 points. Words with ${game.settings.longWordLength}+ letters earn a bonus. Forbidden words cost 15.</p></div>
    </aside>
  `;
}

function renderGame() {
  const me = game.players.find((player) => player.id === game.meId);
  const draft = drafts.get(game.round) || '';
  const isSubmitted = me?.submitted;
  app.innerHTML = `
    <div class="app-shell">
      ${header(true)}
      <main class="game-main">
        <div class="game-statusbar">
          <div><div class="round-label">Round ${game.round} of ${game.settings.rounds}</div><div class="round-dots">${roundDots()}</div></div>
          <div class="forbidden-badge"><span class="letter">${esc(game.forbiddenLetter)}</span><span><small>Forbidden</small><strong>No “${esc(game.forbiddenLetter)}” allowed</strong></span></div>
          <div class="timer-wrap"><div class="timer-ring" id="timer-ring"><span class="timer-text" id="timer-text">01:00</span></div></div>
        </div>
        <div class="game-layout">
          ${isSubmitted ? `
            <section class="panel submitted-card"><div><span class="submitted-icon">${icons.check}</span><h2>Answer locked in!</h2><p>You’re done for this round. The reveal begins when time is up${game.settings.endWhenSubmitted ? ' or everyone submits' : ''}.</p><span class="locked-score"><strong>${me.roundScore}</strong> points</span></div></section>
          ` : `
            <section class="panel writing-panel">
              <div class="writing-head"><h2>Your sentence</h2><span class="autosave"><span class="online-dot"></span> Draft saved here</span></div>
              <div class="writing-area"><textarea id="sentence" maxlength="1000" spellcheck="true" autofocus placeholder="Start writing…" aria-label="Your lipogram sentence">${esc(draft)}</textarea></div>
              <div class="writing-footer">
                <div class="live-stats" id="live-stats"></div>
                <button class="primary-button large" type="button" data-action="submit" ${busy ? 'disabled' : ''}>Lock it in ${icons.check}</button>
              </div>
            </section>
          `}
          ${playerSidebar()}
        </div>
      </main>
      ${game.status === 'countdown' ? `
        <div class="countdown-screen">
          <div class="countdown-content"><span class="label">Your forbidden letter</span><div class="countdown-letter">${esc(game.forbiddenLetter)}</div><h1>Write without “${esc(game.forbiddenLetter)}”</h1><div class="countdown-number" id="countdown-number">3</div></div>
        </div>
      ` : ''}
    </div>
  `;
  if (!isSubmitted) updateLiveStats();
  updateClock();
}

function updateLiveStats() {
  const field = document.querySelector('#sentence');
  const stats = document.querySelector('#live-stats');
  if (!field || !stats || !game) return;
  const words = field.value.match(/[A-Za-z]+(?:['’][A-Za-z]+)*/g) || [];
  const uniqueValid = new Set(words.filter((word) => !word.toLowerCase().includes(game.forbiddenLetter.toLowerCase())).map((word) => word.toLowerCase()));
  const longWords = [...uniqueValid].filter((word) => word.length >= game.settings.longWordLength).length;
  const invalid = words.filter((word) => word.toLowerCase().includes(game.forbiddenLetter.toLowerCase())).length;
  stats.innerHTML = `<span class="stat-chip"><strong>${uniqueValid.size}</strong> unique words</span><span class="stat-chip"><strong>${longWords}</strong> long bonuses</span>${invalid ? `<span class="stat-chip danger">⚠ ${invalid} forbidden</span>` : '<span class="stat-chip">✓ Letter-safe</span>'}`;
}

function renderResults() {
  const ranked = [...game.players].sort((a, b) => b.roundScore - a.roundScore || b.wordCount - a.wordCount);
  const winner = ranked[0];
  app.innerHTML = `
    <div class="app-shell">
      ${header(true)}
      <main class="results-main">
        <section class="results-hero">
          <span class="eyebrow">✦ Round ${game.round} complete</span>
          <h1 class="results-title">${winner.roundScore > 0 ? 'A fine display of verbal gymnastics.' : 'That letter fought back.'}</h1>
          <div class="winner-line"><span class="avatar" style="background:${winner.color}">${esc(initials(winner.name))}</span><div><strong>${esc(winner.name)} ${winner.roundScore > 0 ? 'wins the round!' : 'takes the top spot'}</strong><span>${winner.roundScore} points · ${winner.wordCount} unique words · ${winner.longWordCount} bonus${winner.longWordCount === 1 ? '' : 'es'}</span></div></div>
        </section>
        <div class="results-grid">
          <section class="panel">
            <div class="panel-header"><h2>Round leaderboard</h2><span class="count-badge">Letter ${esc(game.forbiddenLetter)}</span></div>
            <div class="leaderboard-list">${ranked.map((player, index) => leaderRow(player, index, false)).join('')}</div>
          </section>
          <section class="panel">
            <div class="panel-header"><h2>What everyone wrote</h2></div>
            <div class="answer-list">${ranked.map(answerCard).join('')}</div>
          </section>
        </div>
        <div class="results-actions">
          <p>${game.isHost ? (game.isFinalRound ? 'Ready to crown the overall champion?' : `Scores are added up. ${game.settings.rounds - game.round} round${game.settings.rounds - game.round === 1 ? '' : 's'} left.`) : 'Waiting for the host to continue…'}</p>
          ${game.isHost ? `<button class="primary-button large" type="button" data-action="next" ${busy ? 'disabled' : ''}>${game.isFinalRound ? 'See final standings' : 'Next round'} ${icons.arrow}</button>` : ''}
        </div>
      </main>
    </div>
  `;
}

function leaderRow(player, index, final) {
  const score = final ? player.totalScore : player.roundScore;
  return `<div class="leader-row"><span class="rank">${index === 0 ? '♛' : index + 1}</span><span class="avatar" style="background:${player.color}">${esc(initials(player.name))}</span><span class="player-meta"><strong>${esc(player.name)}${player.id === game.meId ? ' (you)' : ''}</strong><span class="leader-stats">${final ? `${game.settings.rounds} round${game.settings.rounds === 1 ? '' : 's'} played` : `${player.wordCount} words · ${player.longWordCount} long bonus${player.longWordCount === 1 ? '' : 'es'}`}</span></span><span class="leader-score"><strong>${score}</strong><span>points</span></span></div>`;
}

function answerCard(player) {
  const invalid = player.breakdown?.invalidWords || [];
  return `<article class="answer-card"><div class="answer-card-head"><strong>${esc(player.name)}</strong><span>${player.roundScore} pts</span></div>${player.sentence ? `<p>“${esc(player.sentence)}”</p>` : '<p class="answer-empty">No answer submitted</p>'}${invalid.length ? `<span class="penalty-note">−${player.breakdown.penaltyPoints} for: ${esc(invalid.join(', '))}</span>` : ''}</article>`;
}

function renderFinished() {
  const ranked = [...game.players].sort((a, b) => b.totalScore - a.totalScore);
  const winner = ranked[0];
  app.innerHTML = `
    <div class="app-shell">
      ${header(true)}
      <main class="final-main">
        <section class="final-hero">
          <div><span class="eyebrow">Game complete</span><h1 class="final-title">${esc(winner.name)} is the<br>master of less.</h1><div class="winner-line"><span class="avatar" style="background:${winner.color}">${esc(initials(winner.name))}</span><div><strong>${winner.totalScore} points</strong><span>Across ${game.settings.rounds} round${game.settings.rounds === 1 ? '' : 's'}</span></div></div></div>
          <div class="trophy">${icons.trophy}</div>
        </section>
        <section class="panel final-board">
          <div class="panel-header"><h2>Final standings</h2><span class="count-badge">${game.players.length} players</span></div>
          <div class="leaderboard-list">${ranked.map((player, index) => leaderRow(player, index, true)).join('')}</div>
        </section>
        <div class="final-actions">${game.isHost ? `<button class="primary-button large" type="button" data-action="rematch" ${busy ? 'disabled' : ''}>Set up a rematch ${icons.arrow}</button>` : '<span class="room-chip">Waiting for the host to start a rematch</span>'}</div>
      </main>
    </div>
  `;
}

function render() {
  clearInterval(tickTimer);
  if (!game) return renderLanding();
  if (game.status === 'lobby') renderLobby();
  else if (game.status === 'countdown' || game.status === 'playing') renderGame();
  else if (game.status === 'results') renderResults();
  else if (game.status === 'finished') renderFinished();
  if (game?.phaseEndsAt) tickTimer = setInterval(updateClock, 100);
}

function updateClock() {
  if (!game?.phaseEndsAt) return;
  const remaining = Math.max(0, game.phaseEndsAt - (Date.now() + clockOffset));
  if (game.status === 'countdown') {
    const number = document.querySelector('#countdown-number');
    if (number) number.textContent = remaining > 0 ? Math.ceil(remaining / 1000) : 'GO!';
  }
  if (game.status === 'playing') {
    const seconds = Math.ceil(remaining / 1000);
    const text = document.querySelector('#timer-text');
    const ring = document.querySelector('#timer-ring');
    if (text) text.textContent = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    if (ring) ring.style.setProperty('--progress', Math.max(0, remaining / (game.settings.roundDuration * 1000)));
  }
}

function connectStream() {
  stream?.close();
  if (!session) return;
  stream = new EventSource(`/api/rooms/${encodeURIComponent(session.code)}/events?playerId=${encodeURIComponent(session.playerId)}`);
  stream.onmessage = (event) => {
    const active = document.activeElement;
    const wasWriting = active?.id === 'sentence';
    const cursor = wasWriting ? [active.selectionStart, active.selectionEnd] : null;
    game = JSON.parse(event.data);
    busy = false;
    clockOffset = game.serverNow - Date.now();
    render();
    if (wasWriting) {
      const next = document.querySelector('#sentence');
      if (next) {
        next.focus();
        next.setSelectionRange(...cursor);
      }
    }
  };
  stream.onerror = () => {
    // EventSource reconnects automatically. The server keeps the room alive.
  };
}

async function enterRoom(payload) {
  saveSession(payload);
  history.replaceState({}, '', `${location.pathname}?room=${payload.code}`);
  const state = await api(`/api/rooms/${payload.code}?playerId=${encodeURIComponent(payload.playerId)}`);
  game = state;
  clockOffset = game.serverNow - Date.now();
  render();
  connectStream();
}

async function createRoom() {
  const name = document.querySelector('#player-name')?.value.trim();
  if (!name) return setLandingError('Add your name before creating a game.');
  setBusy(true);
  try {
    const payload = await api('/api/rooms', { method: 'POST', body: JSON.stringify({ name }) });
    await enterRoom(payload);
  } catch (error) {
    setLandingError(error.message);
  } finally {
    setBusy(false, false);
  }
}

async function joinRoom() {
  const name = document.querySelector('#player-name')?.value.trim();
  const code = document.querySelector('#room-code')?.value.trim().toUpperCase();
  if (!name) return setLandingError('Add your name before joining a room.');
  if (code?.length !== 4) return setLandingError('Enter the 4-letter room code.');
  setBusy(true);
  try {
    const payload = await api(`/api/rooms/${encodeURIComponent(code)}/join`, { method: 'POST', body: JSON.stringify({ name }) });
    await enterRoom(payload);
  } catch (error) {
    setLandingError(error.message);
  } finally {
    setBusy(false, false);
  }
}

function setLandingError(message) {
  landingError = message;
  const error = document.querySelector('.form-error');
  if (error) error.textContent = message;
}

function setBusy(value, rerender = true) {
  busy = value;
  if (rerender && game) render();
}

async function updateSetting(target) {
  if (!game?.isHost) return;
  const settings = { ...game.settings };
  settings[target.dataset.setting] = target.type === 'checkbox' ? target.checked : target.value;
  try {
    await api(`/api/rooms/${game.code}/settings`, { method: 'PATCH', body: JSON.stringify({ playerId: session.playerId, settings }) });
  } catch (error) {
    showToast(error.message);
  }
}

async function roomAction(action) {
  if (busy) return;
  setBusy(true);
  try {
    await api(`/api/rooms/${game.code}/${action}`, { method: 'POST', body: JSON.stringify({ playerId: session.playerId }) });
  } catch (error) {
    showToast(error.message);
    setBusy(false);
  }
}

async function submitAnswer() {
  if (busy) return;
  const sentence = document.querySelector('#sentence')?.value.trim() || '';
  if (!sentence) return showToast('Write something before locking it in.');
  setBusy(true, false);
  const button = document.querySelector('[data-action="submit"]');
  if (button) button.disabled = true;
  try {
    await api(`/api/rooms/${game.code}/submit`, { method: 'POST', body: JSON.stringify({ playerId: session.playerId, sentence }) });
  } catch (error) {
    showToast(error.message);
    if (button) button.disabled = false;
    setBusy(false, false);
  }
}

function copyText(text, success) {
  navigator.clipboard?.writeText(text).then(() => showToast(success)).catch(() => showToast(text));
}

function leaveRoom() {
  stream?.close();
  stream = null;
  saveSession(null);
  game = null;
  drafts.clear();
  history.replaceState({}, '', location.pathname);
  render();
}

app.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const action = button.dataset.action;
  if (action === 'create') createRoom();
  else if (action === 'join') joinRoom();
  else if (action === 'start') roomAction('start');
  else if (action === 'next') roomAction('next');
  else if (action === 'rematch') roomAction('rematch');
  else if (action === 'submit') submitAnswer();
  else if (action === 'copy-code') copyText(game.code, 'Room code copied!');
  else if (action === 'copy-link') copyText(`${location.origin}${location.pathname}?room=${game.code}`, 'Invite link copied!');
  else if (action === 'leave' || action === 'home') {
    event.preventDefault();
    if (game) leaveRoom();
  }
});

app.addEventListener('input', (event) => {
  if (event.target.id === 'room-code') event.target.value = event.target.value.replace(/[^a-z]/gi, '').toUpperCase().slice(0, 4);
  if (event.target.id === 'sentence') {
    drafts.set(game.round, event.target.value);
    updateLiveStats();
  }
});

app.addEventListener('change', (event) => {
  if (event.target.matches('[data-setting]')) updateSetting(event.target);
});

app.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || game) return;
  if (event.target.id === 'room-code') joinRoom();
  else if (event.target.id === 'player-name' && document.querySelector('#room-code')?.value) joinRoom();
  else if (event.target.id === 'player-name') createRoom();
});

async function init() {
  if (!session) return renderLanding();
  app.innerHTML = '<div class="loading-screen"><div class="loader" aria-label="Loading game"></div></div>';
  try {
    game = await api(`/api/rooms/${encodeURIComponent(session.code)}?playerId=${encodeURIComponent(session.playerId)}`);
    clockOffset = game.serverNow - Date.now();
    render();
    connectStream();
  } catch {
    saveSession(null);
    game = null;
    renderLanding();
  }
}

init();
