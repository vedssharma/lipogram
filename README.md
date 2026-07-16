# Lipogram

A real-time multiplayer browser game where players write the longest sentence they can without using the round's forbidden letter.

## Run locally

Requires Node.js 18 or newer. There are no third-party dependencies.

```bash
npm start
```

Open [http://localhost:3000](http://localhost:3000). To test multiplayer, open the site in another browser tab or share the host machine's network address with devices on the same network.

## Game rules

- Each unique, letter-safe word earns 10 points.
- Words at or above the host's selected long-word length earn 5 bonus points, plus 2 more for every additional letter.
- Repeated words do not score again.
- Every word containing the forbidden letter costs 15 points.
- The highest total score after all rounds wins.

The host can set the round duration, number of rounds, long-word threshold, letter mix, and whether a round ends as soon as everyone submits.

## Development

```bash
npm run dev
npm test
```

The app uses a dependency-free Node HTTP server, Server-Sent Events for live room updates, and a vanilla HTML/CSS/JavaScript client.
