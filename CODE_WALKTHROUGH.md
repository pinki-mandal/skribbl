# Skribbl Arena — Code Walkthrough

This walkthrough traces every core subsystem in the codebase directly against the actual implementation.

---

## 1. Capturing, Sending, and Rendering Drawing Strokes

- **Coordinate normalization & High-DPI sizing (`frontend/src/components/DrawingCanvas.tsx`, `frontend/src/utils/canvas.ts`):**
  `DrawingCanvas` observes container size via `ResizeObserver`, scaling the backing buffer by `dpr = Math.min(window.devicePixelRatio || 1, 3)` and applying `ctx.setTransform(dpr, 0, 0, dpr, 0, 0)`. Pointer positions (`PointerEvent` with `touch-none` + `setPointerCapture`) are normalized to `[0, 1]` via `clientToNormalizedPoint`, ensuring resolution-independent rendering across devices.
- **Incremental rendering & batching:**
  - `pointerdown` with **Brush** or **Eraser** creates a `CanvasStroke` with a client-generated `strokeId`, stores it in `strokesRef` / `localOwnedIdsRef` (avoiding React re-renders during pointer movement), renders immediately locally, and emits `draw_start`.
  - `pointermove` batches points in `pendingPointsRef`, flushing either every `16` points or every `24ms` (`draw_move`) while drawing smooth quadratic Bezier segments via `drawSegmentIncremental`.
  - `pointerup` / `pointercancel` flushes remaining points and emits `draw_end`.
  - **Flood Fill (`tool === 'fill'`):** On `pointerdown`, `floodFillOnContext` runs an iterative RGBA scanline fill (`tolerance = 36`) in backing pixel space and emits `draw_fill` (`strokeId`, `color`, `point`).
  - **Undo / Redo / Clear:** Drawer clicks invoke `draw_undo`, `draw_redo`, or `canvas_clear`. Server responds authoritatively with `draw_undone`, `draw_redone`, or `canvas_cleared`, rebuilding visible strokes deterministically.
- **Deduplication & Replay Integration:**
  `localOwnedIdsRef` skips echoed `draw_data` events on the originator. Every operation (`stroke`, `fill`, `undo`, `redo`, `clear`) appends chronologically to `Game.replayActions` with relative `timestampMs`. `ReplayViewer` reuses `clearCanvasSurface` and `drawStrokeOnContext` on an isolated canvas so live gameplay is never mutated.

---

## 2. Synchronizing Multiple Players via Socket.IO

- **Server Entry (`backend/src/socket/index.ts`):**
  `createSocketServer` initializes a typed Socket.IO server (`ClientToServerEvents`, `ServerToClientEvents`, `SocketData`) guarded per-socket by `SocketRateLimiter` (token bucket per event category).
- **Channel Partitioning:**
  - Unjoined sockets subscribe to `LOBBY_BROWSER_CHANNEL` to receive live `room_list` updates when public rooms are created, joined, started, or closed.
  - Joined users leave `LOBBY_BROWSER_CHANNEL` and `socket.join(room.code)` so broadcasts (`player_joined`, `draw_data`, `timer_update`, `round_end`, `chat_message`, `leaderboard_update`, `votekick_update`) stay strictly isolated to that room.
  - Role-sensitive payloads (`word_options`, `game_state`, `guess_result`, `close_guess`, `moderation_state`) are emitted directly to individual `socketId`s rather than room broadcasts.
- **Frontend Session Synchronization (`frontend/src/hooks/useRoomSession.ts`):**
  Maintains normalized client state, registers listeners once on mount with complete `.off(...)` cleanup on unmount, and auto-rejoins via `sessionStorage` (`roomCode`, `playerId`, `reconnectToken`) after transient disconnects.

---

## 3. Room Management

- **`RoomManager` (`backend/src/managers/RoomManager.ts`):**
  Maintains `rooms: Map<string, Room>`, `socketIndex: Map<string, { roomCode, playerId }>`, disconnect grace timers (`DEFAULT_RECONNECT_GRACE_MS = 8000`), and votekick expiration timers.
- **Room Lifecycle & Access Control (`backend/src/core/Room.ts`):**
  - Creates unique 6-character alphanumeric room codes (`[A-Z2-9]{6}`) via `crypto.randomBytes`.
  - Private rooms issue a cryptographic `inviteToken` validated with `crypto.timingSafeEqual` inside `hasValidInviteToken`. Invalid private invites return a generic error (`"Room not found or invitation link is invalid."`) to prevent room code enumeration.
  - Enforces bans by both `playerId` and normalized `username`, checks capacity (`maxPlayers` `2–20`), validates all settings server-side (`validateRoomSettings`), manages host transfer/auto-promotion, and cleans up empty/abandoned rooms cleanly.

---

## 4. Rounds and Drawer Rotation

- **Game State Machine (`backend/src/core/Game.ts`):**
  Transitions strictly through `LOBBY` → `STARTING` → `WORD_SELECTION` → `DRAWING` → `TURN_END` → (next turn / next round) → `GAME_END`.
- **Fair Rotation (`pullNextEligibleDrawerId` & `startNextTurn`):**
  - Only `role === 'player'` connected participants enter `drawerQueue` (`spectators` never enter).
  - `playersDrawnThisRound` tracks who has already drawn in the current round. If a queued player disconnected, they are skipped; newly reconnected players not yet in `playersDrawnThisRound` can take their turn before advancing `currentRound`.
  - When everyone has drawn cleanly, if `currentRound < settings.rounds`, the game advances rounds; otherwise `finishGame('rounds_completed')` fires.
  - If connected active players drop below `2` at any point, the match terminates cleanly with `finishGame('insufficient_players')`.

---

## 5. Maintaining Secret Word Privacy

- **Server-Only Secret State:** `Game.activeWord` and `Game.wordChoices` live exclusively inside `Game` instances on the backend.
- **Role-Targeted Payloads (`Game.getStateForPlayer` & `onWordOptions`):**
  - `word_options` is emitted strictly to `drawer.socketId`.
  - `getStateForPlayer(playerId)` inspects the server-side `Player` record: `isDrawer` is `true` only when `recipient.role === 'player' && recipient.id === currentDrawerId`. Only then are `secretWord` and `wordOptions` attached.
  - Spectators (`isSpectator: true`) and guessers receive only `maskedWord`, `wordLengths`, and public hint counts (and Hidden Mode suppresses both `category` and hints).
- **Chat Leak Prevention:** General chat checks `wordMatcher.containsSecretWord` before broadcasting so spoiled/embedded secret words are blocked cleanly.

---

## 6. Guessing and Scoring

- **Word Matching (`backend/src/services/WordMatcher.ts`):**
  - Normalizes guesses via Unicode `NFKD` diacritic stripping, lowercase conversion, punctuation stripping, and whitespace collapse.
  - Returns `correct` on normalized equality, `close` on conservative edit-distance proximity (`<= 1` edit for 4–6 chars, `<= 2` for `>= 7` chars) or matching a `>= 4`-char token of a multi-word phrase, and `incorrect` otherwise.
- **Validation & Anti-Abuse (`backend/src/core/MessageHandler.ts`):**
  Blocks spectators, active drawers, muted players, post-round submissions, empty/oversize payloads, and duplicate correct guesses.
- **Scoring Formula (`backend/src/services/ScoringService.ts`):**
  - Guesser score per correct guess: `Math.round(100 + 250 * timeRatio + orderBonus)` where `orderBonus` is `50` (1st), `25` (2nd), `10` (3rd), `0` (4th+).
  - Drawer bonus per correct guess: `Math.round(40 + 40 * timeRatio)`.
  - Rank calculation sorts by `(score desc, correctGuesses desc, username asc)` with dense shared ties and excludes spectators.
  - When all eligible connected guessers answer correctly (`haveAllEligibleGuessersGuessed`), `triggerAllGuessedEnd()` seals the turn immediately with reason `'all_guessed'`.

---

## 7. Timers and Progressive Hints

- **Authoritative Server Clock (`Game.startPhaseTimer`):**
  Stores `phaseEndsAtMs` and schedules a single `setTimeout` (`phaseTimer`) for phase expiration plus a `setInterval` (`tickInterval`) emitting `timer_update`. `clearAllTimers()` clears `phaseTimer`, `tickInterval`, and all scheduled `hintTimers` on every turn transition or room disposal.
- **Late-Join / Reconnect Sync:**
  `getRemainingSeconds()` computes remaining seconds from `phaseEndsAtMs - Date.now()`, keeping reconnecting players and spectators synchronized.
- **Hints (`scheduleHints`):**
  Skipped in `hidden` mode or when `settings.hints === 0`. Otherwise evenly spaces up to `Math.min(hints, revealableIndices.length - 1)` `setTimeout` reveals across `drawMs`, selecting unrevealed indices randomly via `WordService.buildMaskedWord` while preserving spaces/hyphens and never exposing the entire word early.

---

## 8. OOP Domain Class Structure

| Class | Location | Core Responsibility |
| --- | --- | --- |
| `Player` | `backend/src/core/Player.ts` | Identity, `socketId`, `role` (`player`/`spectator`), `avatar`, `isHost`, `isReady`, `score`/`turnScore`, `isMuted`, `reconnectToken`, snapshot projection |
| `Room` | `backend/src/core/Room.ts` | Room code/visibility, cryptographic `inviteToken`, participant & spectator maps, `RoomSettings` + custom word enforcement, bans, votekick ballots & cooldowns, private reports, host transfer |
| `Game` | `backend/src/core/Game.ts` | Phase state machine, turn/drawer queue, authoritative timers, hint timers, `replayActions` folding (`stroke`, `fill`, `undo`, `redo`, `clear`), `completedReplays`, `getStateForPlayer` privacy |
| `MessageHandler` | `backend/src/core/MessageHandler.ts` | Sanitization, rate limits, mute enforcement, secret-word chat filtering, guess routing, bounded chat history |
| `RoomManager` | `backend/src/managers/RoomManager.ts` | Room registry, socket index, grace timers, votekick timers, moderation orchestration |
| `WordService` | `backend/src/services/WordService.ts` | Curated categories, combination phrases, custom words / custom-only mode, word masking |
| `WordMatcher` | `backend/src/services/WordMatcher.ts` | Normalized exact and conservative close-guess evaluation |
| `ScoringService` | `backend/src/services/ScoringService.ts` | Authoritative guess/drawer point formulas and tie-aware leaderboard ranking |
| `PersistenceService` | `backend/src/services/PersistenceService.ts` | Mongoose persistence facade with graceful in-memory fallback when DB is disconnected |

---

## 9. Deployment Configuration

- **Frontend (Vercel):** Configured via [vercel.json](file:///c:/Users/Pinki/OneDrive/Desktop/skribbl/frontend/vercel.json) (`dist` output, Vite build, SPA catch-all rewrite to `/index.html`), reading `VITE_API_URL` and `VITE_SOCKET_URL`.
- **Backend (Render):** Configured via [render.yaml](file:///c:/Users/Pinki/OneDrive/Desktop/skribbl/render.yaml) (`rootDir: backend`, `npm install && npm run build`, `npm start`, `healthCheckPath: /health`, Express `trust proxy`, `SIGINT`/`SIGTERM` graceful shutdown closing Socket.IO, HTTP server, and Mongoose).
- **Database (MongoDB Atlas):** `connectDatabase` connects via `MONGODB_URI` (`serverSelectionTimeoutMS: 5000` in production), initializes indexes (`ensureDatabaseIndexes`), surfaces DB status cleanly at `/health` and `/api/history/*`, and never crashes gameplay if unreachable.
