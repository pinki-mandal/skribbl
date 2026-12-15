# Project Requirements Specification

This document captures the full functional, architectural, and non-functional requirements for the Skribbl.io multiplayer drawing and guessing game (Web3Task Full Stack Intern technical assignment).

---

## Implementation Status Overview

| Phase | Scope | Status |
| --- | --- | --- |
| **Phase 1** | Project initialization, Vite/React/TS/Tailwind, Express/TS/Socket.IO/Mongoose, OOP domain skeleton | **Implemented & Verified** |
| **Phase 2** | Home page, avatar customizer, public/private room creation, invite links, lobby UI, ready sync, host controls, start validation, public room browser, Socket.IO room events, rate limiting & input validation | **Implemented & Verified** |
| **Phase 3** | Turn-based game engine, drawer rotation, curated word bank (`animals`, `objects`, `food`, `places`, `actions`), Normal/Hidden/Combination modes, strict word privacy, authoritative round timer, progressive hints, Game Screen UI & Game Over standings | **Implemented & Verified** |
| **Phase 4** | Responsive High-DPI HTML5 Canvas, Brush/Color Palette/Brush Size/Eraser/Undo/Clear tools, Socket.IO real-time stroke sync, server-side drawing validation & rate limits, `replayActions` stroke history, reconnect `canvas_state` restore | **Implemented & Verified** |
| **Phase 5** | Separate general chat & word guessing (`MessageHandler`, `WordMatcher`), deterministic time-and-order scoring (`ScoringService`), live & tied-rank leaderboard, `all_guessed` early round completion, `ChatPanel` & `LeaderboardPanel` UI | **Implemented & Verified** |
| **Phase 6** | Host moderation (kick/ban/unban/mute), votekick majority voting & anti-abuse, private user reports, Spectator Mode UI & strict payload isolation, animated Drawing Replay viewer (`stroke`/`undo`/`clear`, play/pause/speed/seek/rounds), MongoDB + Mongoose persistence & `GameHistoryPanel` | **Implemented & Verified** |
| **Phase 7** | Custom word management UI & server validation (`useCustomWordsOnly` + profanity/duplicate checks), bonus drawing tools (**Flood Fill** & **Redo after Undo**) integrated with Socket.IO & Replay, security/dependency audit (`mongoose@9.13.4`, 0 advisories), Vercel/Render/Atlas production configs & documentation; cloud deploy pending external credentials | **Implemented & Locally Verified (Cloud Deploy Blocked on Credentials)** |

---

## 1. Core Gameplay & Room Requirements

### 1.1 Public and Private Rooms *(Implemented in Phase 2)*
- **Public Rooms:** Discoverable via quick-play (`quick_join`) or a live public room browser (`room_list`) showing active player counts, capacity, and room settings.
- **Private Rooms:** Excluded from public matchmaking/listing and accessible only via secure invitation link (`/?room=CODE&invite=TOKEN`).
- **Host Controls:** Room creator starts as host; host privileges can be transferred (`transfer_host`) and automatically transfer to an eligible connected player if the host leaves or disconnects permanently.

### 1.2 Room Codes and Invitation Links *(Implemented in Phase 2)*
- **Unique Room Codes:** Short, unambiguous 6-character alphanumeric codes (`[A-Z2-9]{6}`) generated on room creation with collision checks.
- **Shareable Invitation Links:** Direct URLs (`/?room=:roomCode` for public, `/?room=:roomCode&invite=:token` for private) that deep-link players directly into the target room join flow.
- **One-Click Copy & Read-Only Display:** Visible invitation link field and copy button in the lobby UI.

### 1.3 Lobby and Player Management *(Implemented in Phase 2; Spectator Cap in Phase 3+)*
- **Pre-Game Lobby:** Displays joined players, avatars, host badge, ready/not-ready badges, connection status (`Connected` / `Reconnecting`), and configurable settings prior to starting.
- **Join & Leave Lifecycle:** Real-time player join/leave/connection notifications, case-insensitive duplicate name rejection, transient disconnect grace period with `reconnectToken` restoration, and automatic cleanup of empty rooms.
- **Capacity Enforcement:** Enforces configurable maximum player limits (`2–20`).

### 1.4 Configurable Room Settings *(Implemented in Phases 2 & 7)*
Host-editable settings synchronized across the lobby (`update_room_settings` / `room_settings_updated`) and validated server-side:
- Maximum players (`2–20`)
- Number of rounds (`2–10`)
- Draw time per turn in seconds (`15–240s`)
- Word choice count per turn (`1–5`)
- Hints (`0–5`, where `0` disables hints)
- Word category (`general`, `animals`, `objects`, `food`, `places`, `actions`)
- Game mode (`normal`, `hidden`, `combination`)
- Visibility (`public` or `private` on creation)
- Allow Spectators toggle (`allowSpectators`)
- **Custom Words & Custom Only Mode *(Phase 7)*:** Hosts can add/remove up to `100` custom words (`2–24` chars, alphanumeric/space/hyphen/apostrophe, rejecting empty, duplicate, HTML-tag, and profanity entries) and toggle `useCustomWordsOnly`. Custom words integrate directly into `WordService.selectWordOptions` while keeping secret words hidden from guessers and spectators.

### 1.5 Turn-Based Drawing Game *(Implemented in Phases 3 & 5)*
- **Game State Machine:** `LOBBY` → `STARTING` → `WORD_SELECTION` → `DRAWING` → `TURN_END` → (next turn / next round) → `GAME_END`.
- **Drawer Rotation:** Every connected active non-spectator player draws once per round before advancing to the next round, skipping disconnected players.
- **Early Turn Termination:** Turn ends immediately when all eligible connected guessers answer correctly (`all_guessed`) or if the active drawer leaves/disconnects (and ends with `insufficient_players` if fewer than 2 active players remain).

### 1.6 Real-Time Canvas Synchronization *(Implemented in Phases 4 & 7)*
- **Drawing Tools:** Smooth freehand brush, 16-color palette, adjustable brush size (`2–40px` + presets), **Flood Fill / Paint Bucket** (`draw_fill` scanline fill), eraser, **Undo** (`draw_undo`), **Redo after Undo** (`draw_redo`), and **Clear** (`canvas_clear`).
- **Low-Latency Streaming:** Batched pointer movement and server-validated events (`draw_start`, `draw_move`, `draw_end`, `draw_fill`, `draw_undo`, `draw_redo`, `canvas_clear`, `request_canvas_state` → `draw_data`, `draw_undone`, `draw_redone`, `canvas_cleared`, `canvas_state`) broadcast to all room participants with `strokeId` deduplication.
- **Late-Join / Reconnect Sync & Resize Preservation:** Full round stroke & fill history replayed on `canvas_state` for reconnecting players/spectators and on responsive High-DPI `ResizeObserver` events; integrated chronologically into `ReplayViewer` and cleared cleanly between turns.

### 1.7 Word Selection, Modes, Privacy and Hints *(Implemented in Phase 3)*
- **Word Selection Phase:** At the start of each turn, only the active drawer receives `N` (1–5) non-repeating candidate words (`word_options`) matching category and mode; if the selection timer expires, a word is auto-selected cleanly.
- **Word Modes:**
  - `Normal`: Single word with length and blanks for guessers, category visible, progressive letter hints permitted.
  - `Hidden`: Category and progressive letter hints are completely hidden from guessers; only blank indicators are shown.
  - `Combination`: Two-word phrase with separate blank groups preserved by spaces for guessers; drawer sees the complete combination.
- **Word Privacy:** Secret words and options remain server-side; room broadcasts never contain the secret word, and targeted `game_state` payloads expose `secretWord`/`wordOptions` exclusively to the current drawer.
- **Progressive Hints:** Timed letter reveals (`hint_update`) up to the configured limit (`0–5`), preserving spaces and never revealing the full word prematurely.

### 1.8 Chat and Guessing *(Implemented in Phase 5)*
- **Separate Chat & Guess Inputs:** General chat (`chat`) works across active gameplay phases with avatars, timestamps, and HTML/control-char sanitization; word guesses (`guess`) are restricted to active non-drawer, non-spectator players during `DRAWING`.
- **Guess Evaluation (`WordMatcher`):**
  - Case-insensitive, NFKD diacritic-stripped, punctuation/whitespace-normalized exact matching marks the player as having guessed (`hasGuessed`), awards points once, suppresses leaking the word, and emits `guess_result`, `correct_guess`, `player_guessed`, and a `guess_correct` chat notification.
  - Conservative partial/close matching (edit distance `<= 1` for 4–6 chars, `<= 2` for `>= 7` chars with length diff `<= 2`, or matching a `>= 4`-char combination word) sends private `close_guess` feedback to the guesser only.
  - Incorrect guesses broadcast as `guess_incorrect` in chat; secret words embedded in general chat are blocked.

### 1.9 Scoring and Leaderboard *(Implemented in Phase 5)*
- **Deterministic Time & Order Scoring (`ScoringService`):** Guesser points (`round(100 + 250 * timeRatio + orderBonus)` with `50/25/10` bonuses for 1st/2nd/3rd) and drawer points (`round(40 + 40 * timeRatio)` per correct guess) are calculated exclusively server-side.
- **Turn Summary:** `round_end` reveals the round word, reason (`time_expired`, `all_guessed`, `drawer_left`, `drawer_disconnected`), and updated standings.
- **Live & Final Leaderboard:** Real-time `leaderboard_update` sorted by score/solved count with shared dense ranks on ties, excluding spectators, plus `GAME_END` winner / co-winner standings.

### 1.10 Timer and Rounds *(Implemented in Phase 3)*
- **Authoritative Server Timer:** Single source of truth in `Game` emitting periodic `timer_update` ticks, ending turns automatically on expiration, clearing all handles on transition/dispose, and synchronizing remaining time on reconnect (`request_game_state` / `game_state`).
- **Round Tracking:** Clear `Round X / Y` display, active drawer indicator, and turn transition notifications.

### 1.11 Moderation *(Implemented in Phase 6)*
- **Host Kick / Ban / Unban / Mute:** Host can mute/unmute players (blocking chat and guesses), kick players cleanly out of Socket.IO room channels, permanently ban players (blocked from rejoining via both active ID and normalized username checks), and unban players via `ModerationPanel`.
- **Vote-Kick (`VoteKickModal`):** Any active connected player (in rooms with ≥ 3 connected players) can nominate another active player; majority threshold (`max(2, floor(eligible / 2) + 1)`) removes the player, rejects self-votes and duplicate votes, cancels on target departure, and enforces initiator/target cooldowns.
- **Reports (`ReportPlayerModal`):** Players can report disruptive participants with categorized reasons (`inappropriate_drawing`, `offensive_chat`, `spam`, `cheating`, `other`) and optional descriptions; report details are strictly restricted to the room host and persisted when MongoDB is active.
- **Chat Rate Limiting:** Token-bucket rate limiting protects chat, guessing, drawing, and moderation socket events.

### 1.12 Avatars *(Implemented in Phases 2–6)*
- **Customizable Avatars:** Players configure avatar attributes (color, eyes, mouth, accessory) on the Home Page with server-validated presets and randomization.
- **Consistent Rendering:** Avatars render identically across the avatar customizer, lobby player cards, spectator list, in-game scoreboard, active drawer header, chat messages, Game Over podium, and persisted Top Players leaderboard.

### 1.13 Spectator Mode *(Implemented in Phase 6)*
- **Spectator Joining:** Users can join rooms via Home Page ("Watch" button), public browser "Watch" CTA, or spectator invite link (`/?room=CODE&spectate=1`) via `join_as_spectator` when `allowSpectators` is enabled (configurable by host).
- **Read-Only Isolation & Privacy:** Spectators display a prominent `WATCHING` badge (`SpectatorBadge`) and separate `SpectatorList`, watch live strokes and replays in real time, never enter `drawerQueue` or scoring leaderboards, are blocked server-side from drawing or guessing, and never receive `secretWord`, `wordOptions`, or hidden hints in any Socket.IO payload. Reconnecting restores authorized spectator state.

### 1.14 Drawing Replay *(Implemented in Phase 6)*
- **Stroke Recording:** Every drawing action (`stroke`, `clear`, `undo`) is recorded chronologically with relative `timestampMs` in `Game.replayActions`, then sealed into immutable `CompletedRoundReplay` records upon `endTurn`. Unfinished active turns are rejected (`REPLAY_UNAVAILABLE`) on `request_replay`.
- **Animated Playback (`ReplayViewer`, `ReplayControls`):** Players and spectators can watch completed rounds on an isolated HTML5 canvas reusing shared stroke rendering (`drawStrokeOnContext` / `clearCanvasSurface`) with Play/Pause, Restart, speed toggles (`0.5x`, `1x`, `2x`, `4x`), timeline scrubber seek, and Previous/Next round switching without mutating the live drawing canvas.

---

## 2. Backend OOP Architecture

All core game domain logic is encapsulated in TypeScript classes under `backend/src/core/` and orchestrated by `backend/src/managers/RoomManager.ts`:

| Class | Responsibility |
| --- | --- |
| `Player` | Stores player identity, socket ID, role (`player` \| `spectator`), avatar configuration, ready state, reconnect token, cumulative/turn scores, guess state, connection state, and moderation flags. |
| `Room` | Manages room metadata (`code`, `visibility`, `inviteToken`, `hostId`), `RoomSettings`, active player & spectator collections, invite URL generation, ready state, host controls/transfer, start validation, moderation state, and `Game` lifecycle ownership. |
| `Game` | Controls turn-based state machine (`GamePhase`, including `LOBBY` → `STARTING` in Phase 2), round & drawer rotation, word selection & hint scheduling, authoritative turn timer, scoring engine, leaderboard calculation, and timestamped replay buffer. |
| `MessageHandler` | Processes incoming chat/guess payloads, validates sender permissions and rate limits, evaluates exact/close guesses, prevents secret-word leaks, and emits formatted chat/system events. |
| `RoomManager` | In-memory registry managing active rooms, socket-to-player session indexing, disconnect grace timers/reconnection, public room listing, and room cleanup. |
| `WordService` | Curated category word pools (`animals`, `objects`, `food`, `places`, `actions`), combination phrase synthesis, non-repeating option selection, and masked hint formatting. |
| `WordMatcher` | Unicode/punctuation/whitespace normalization, exact matching, conservative close/partial matching, and secret-word leak detection. |
| `ScoringService` | Server-authoritative time-and-order scoring formula and tie-aware dense leaderboard ranking. |

---

## 3. Persistence & Deployment Architecture

- **MongoDB + Mongoose *(Implemented in Phases 6–7)*:** Indexed collections (`PlayerProfile`, `GameRecord`, `PlayerBan`, `RoomModerationRecord`, `UserReport`, `RoundReplayRecord`) handled via `PersistenceService` with eager index initialization (`ensureDatabaseIndexes`), `/health` DB diagnostics, and non-crashing in-memory fallback whenever `MONGODB_URI` is unset or unreachable.
- **Frontend (Vercel):** Static Vite production bundle ([vercel.json](file:///c:/Users/Pinki/OneDrive/Desktop/skribbl/frontend/vercel.json)) with SPA rewrite rules connecting to backend REST (`/health`, `/api/history/*`) and Socket.IO endpoints via `VITE_API_URL` and `VITE_SOCKET_URL`.
- **Backend (Render):** Express + Socket.IO Node.js Web Service ([render.yaml](file:///c:/Users/Pinki/OneDrive/Desktop/skribbl/render.yaml)) with `trust proxy`, explicit CORS origins (`CLIENT_ORIGIN`), `/health` endpoint, graceful shutdown hooks (`SIGINT`/`SIGTERM`), and MongoDB Atlas SRV connection support (`MONGODB_URI`). Live deployment pending external Git remote + Vercel/Render/Atlas credentials.
