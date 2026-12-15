# Skribbl Arena — Multiplayer Drawing & Guessing Game

A complete full-stack real-time multiplayer drawing and guessing web application built for the **Web3Task Full Stack Intern** technical assignment.

---

## Feature List

- **Public & Private Lobbies:** 6-character alphanumeric room codes (`[A-Z2-9]{6}`), live open public room browser (`room_list`), `Quick Join`, private rooms protected by cryptographic invitation tokens (`/?room=CODE&invite=TOKEN`), ready/unready sync, and host transfer/auto-promotion.
- **Configurable Room Settings:** Max players (`2–20`), rounds (`2–10`), draw time (`15–240s`), word choices (`1–5`), progressive hints (`0–5`), word categories (`general`, `animals`, `objects`, `food`, `places`, `actions`), game modes (`normal`, `hidden`, `combination`), spectator toggle (`allowSpectators`), and server-validated **Custom Words** (up to `100` words, profanity/duplicate/character validation, plus `Custom Only` mode).
- **Real-Time HTML5 Drawing Canvas:** High-DPI responsive canvas with `ResizeObserver`, pointer/touch normalization (`[0, 1]`), incremental stroke batching, 16-color palette, adjustable brush size (`2–40px`), **Brush**, **Flood Fill / Paint Bucket**, **Eraser**, **Undo**, **Redo**, and **Clear**, with late-join/reconnect snapshot sync (`canvas_state`).
- **Turn Engine & Word Privacy:** Strict server-side state machine (`LOBBY` → `STARTING` → `WORD_SELECTION` → `DRAWING` → `TURN_END` → `GAME_END`), fair drawer rotation skipping disconnected/spectator users, authoritative countdown timer (`timer_update`), progressive hints (`hint_update`), and zero secret-word exposure in non-drawer or spectator Socket.IO payloads.
- **Chat, Guessing & Deterministic Scoring:** Normalized exact & conservative close-guess evaluation (`WordMatcher`), secret-word chat leak suppression, deterministic speed-and-order point calculation (`ScoringService`), real-time tie-aware leaderboard, and early `all_guessed` turn completion.
- **Moderation & Safety:** Host **Kick**, **Ban / Unban** (ID + normalized username), and **Mute / Unmute**, majority-threshold **VoteKick** with self-vote/duplicate blocking and cooldowns, and private **Player Reports** accessible only to the room host.
- **Spectator Mode:** Read-only `WATCHING` viewers (`join_as_spectator`) excluded from drawer queues, scoring, and secret words.
- **Animated Drawing Replay:** Chronological completed-turn playback (`stroke`, `fill`, `undo`, `redo`, `clear`) on an isolated canvas (`ReplayViewer` + `ReplayControls`) with Play/Pause, Restart, `0.5x–4x` speed, timeline scrubbing, and round navigation.
- **Custom Avatars & Persistence:** Customizable SVG-style avatars (`color`, `eyes`, `mouth`, `accessory`) consistent across all screens and persisted via MongoDB + Mongoose (`PlayerProfile`, `GameRecord`, `PlayerBan`, `RoomModerationRecord`, `UserReport`, `RoundReplayRecord`) with non-crashing in-memory fallback when MongoDB is unavailable.

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, TypeScript, Vite 6, Tailwind CSS 4, HTML5 Canvas, Socket.IO Client |
| **Backend** | Node.js (`>=20.19`), Express.js, TypeScript, Socket.IO, Mongoose 9 |
| **Database** | MongoDB / MongoDB Atlas (`mongoose@^9.13.4`) |
| **Deployment Config** | Vercel (`frontend/vercel.json`) & Render (`render.yaml`) |

---

## Project Folder Structure

```text
skribbl/
├── frontend/
│   ├── src/
│   │   ├── components/       # Pages (Home, Lobby, Game), Canvas, Toolbar, Chat, Moderation, Replay, History UI
│   │   ├── config/env.ts     # VITE_API_URL & VITE_SOCKET_URL
│   │   ├── hooks/            # useRoomSession Socket.IO client state hook
│   │   ├── services/         # Socket.IO client singleton
│   │   ├── types/            # Frontend domain & Socket.IO contracts
│   │   └── utils/            # Canvas stroke & flood-fill rendering, session storage helpers
│   ├── vercel.json           # Vercel build & SPA routing rewrites
│   └── .env.example
├── backend/
│   ├── src/
│   │   ├── config/           # env validation & Mongoose connection + index initialization
│   │   ├── core/             # OOP domain classes: Player, Room, Game, MessageHandler
│   │   ├── managers/         # RoomManager registry, disconnect grace & votekick timers
│   │   ├── models/           # Mongoose schemas & indexes
│   │   ├── routes/           # REST endpoints: /health & /api/history/*
│   │   ├── services/         # WordService, WordMatcher, ScoringService, PersistenceService
│   │   ├── socket/           # Typed Socket.IO server event handlers
│   │   ├── types/            # Backend domain & Socket.IO contracts
│   │   ├── utils/            # Input validation & SocketRateLimiter
│   │   ├── app.ts            # Express app & CORS configuration
│   │   └── server.ts         # HTTP + Socket.IO server bootstrap & graceful shutdown
│   ├── tests/                # Phase 2–7 integration test suites (node:test + tsx)
│   └── .env.example
├── render.yaml               # Render Web Service deployment blueprint
├── package.json              # Workspace orchestration scripts
├── CODE_WALKTHROUGH.md       # Technical implementation walkthrough
├── REQUIREMENTS.md           # Full requirements & audit matrix
└── README.md
```

---

## Prerequisites & Local Setup

- **Node.js:** `>= 20.19.0` (verified on `v24.14.0`)
- **npm:** `>= 10` (verified on `11.6.0`)
- **MongoDB / MongoDB Atlas:** Optional for local development (runs in-memory cleanly if unset); required to persist match history, profiles, bans, reports, and replays.

### 1. Install All Dependencies

```bash
npm run install:all
```

### 2. Configure Environment Variables

Copy templates into local `.env` files (never commit `.env` files):

**Backend (`backend/.env`):**
```env
PORT=4000
NODE_ENV=development
CLIENT_ORIGIN=http://localhost:5173
MONGODB_URI=
```

**Frontend (`frontend/.env`):**
```env
VITE_API_URL=http://localhost:4000
VITE_SOCKET_URL=http://localhost:4000
```

### 3. Run Local Development Servers

```bash
npm run dev
```

- Frontend: `http://localhost:5173`
- Backend: `http://localhost:4000`
- Health Check: `GET http://localhost:4000/health`
- History API: `GET http://localhost:4000/api/history/games`, `GET http://localhost:4000/api/history/players`

### 4. Testing, Typechecking, Auditing & Builds

```bash
npm test              # Runs Phase 2–7 integration test suites via tsx --test
npm run typecheck     # Typechecks backend and frontend
npm run build         # Builds backend TypeScript (dist/) and frontend Vite bundle (dist/)
npm audit             # Audits root, backend, and frontend dependencies
```

---

## OOP Architecture & Socket.IO Event Flow

- **Core OOP Classes (`backend/src/core/`):** `Player`, `Room`, `Game`, `MessageHandler`, orchestrated by `RoomManager` and backed by `WordService`, `WordMatcher`, `ScoringService`, and `PersistenceService`. Detailed mechanics are documented in [CODE_WALKTHROUGH.md](file:///c:/Users/Pinki/OneDrive/Desktop/skribbl/CODE_WALKTHROUGH.md).
- **Security Controls:** Server-derived session identity via `RoomManager.getSessionForSocket(socket.id)`, cryptographic private invite validation (`timingSafeEqual`), strict `secretWord` stripping from guesser/spectator snapshots, token-bucket rate limiting (`SocketRateLimiter`), coordinate/color/brush/custom-word validation, host-only report isolation, and strict separation of client environment variables vs. server secrets.

---

## Deployment Instructions (Vercel + Render + MongoDB Atlas)

Deployment configuration files ([frontend/vercel.json](file:///c:/Users/Pinki/OneDrive/Desktop/skribbl/frontend/vercel.json) and [render.yaml](file:///c:/Users/Pinki/OneDrive/Desktop/skribbl/render.yaml)) are included in the repository. Public cloud deployment is currently **unverified / pending external credentials** because this workspace is not yet linked to a remote Git repository and lacks authenticated Vercel/Render/Atlas accounts.

1. **MongoDB Atlas:** Create an M0 cluster, configure an Atlas database user + IP access list, and copy your `mongodb+srv://...` connection string.
2. **Push to GitHub/GitLab:** Initialize Git in the project root (`git init && git add . && git commit -m "Complete Skribbl Arena"` — `.gitignore` excludes `.env`, `node_modules`, and `dist`) and push to your remote repository.
3. **Backend on Render:**
   - Connect your repository as a Web Service (or import `render.yaml`) with Root Directory `backend`, Build Command `npm install && npm run build`, Start Command `npm start`, Health Check Path `/health`.
   - Configure environment variables:
     - `NODE_ENV=production`
     - `CLIENT_ORIGIN=https://<your-vercel-domain>.vercel.app`
     - `MONGODB_URI=<your-mongodb-atlas-srv-uri>`
4. **Frontend on Vercel:**
   - Import the repository with Root Directory `frontend` (`vercel.json` handles build & SPA rewrites).
   - Set environment variables:
     - `VITE_API_URL=https://<your-render-service>.onrender.com`
     - `VITE_SOCKET_URL=https://<your-render-service>.onrender.com`
   - Deploy and copy the resulting Vercel origin back into Render's `CLIENT_ORIGIN` environment variable.

## Known Limitations & Deployment Status

- **Public Deployment Pending Credentials:** Neither frontend (Vercel) nor backend (Render) has been deployed to live public URLs from this environment because no Git remote, Vercel CLI login, Render token, or MongoDB Atlas URI is configured locally.
- **MongoDB In-Memory Fallback:** If `MONGODB_URI` is omitted or unreachable, all real-time gameplay, lobbies, drawing, chat, scoring, moderation, and in-session replays remain operational in memory while persistent match history shows as inactive.
