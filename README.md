# Live Interactive Educational Game

A real-time, server-authoritative multiplayer quiz platform engineered for high-concurrency classroom and event competitions. Built with Node.js, Express, Socket.IO, React 18, and TypeScript.

![Live Gameplay Demo](assets/quiz-demo.gif)

> Built for the **Data Science Club Hackathon @ New York City College of Technology (CUNY)** in partnership with **Major League Hacking (MLH)**.

---

## Table of Contents

- [Overview](#overview)
- [System Architecture](#system-architecture)
  - [High-Level Architecture](#high-level-architecture)
  - [Server-Authoritative State Machine](#server-authoritative-state-machine)
- [Core Technical Features](#core-technical-features)
  - [Frictionless QR Code Onboarding](#frictionless-qr-code-onboarding)
  - [Room Management & Collision-Resistant Codes](#room-management--collision-resistant-codes)
  - [Real-Time WebSocket Protocol](#real-time-websocket-protocol)
  - [Out-of-Order Event Handling & Sequence Validation](#out-of-order-event-handling--sequence-validation)
  - [Clock Synchronization & Timer Mechanics](#clock-synchronization--timer-mechanics)
  - [Scoring & Progression Mechanics](#scoring--progression-mechanics)
  - [Session Persistence & Reconnection](#session-persistence--reconnection)
  - [Quiz Dataset Architecture & AI Prototype Note](#quiz-dataset-architecture--ai-prototype-note)
- [Engineering Challenges & Solutions](#engineering-challenges--solutions)
- [Project Directory Structure](#project-directory-structure)
- [Installation & Setup](#installation--setup)
  - [Prerequisites](#prerequisites)
  - [Clone Repository](#clone-repository)
  - [Environment Configuration](#environment-configuration)
  - [Development Workflow](#development-workflow)
  - [Production Build & Run](#production-build--run)
  - [Live Testing via ngrok Tunnel](#live-testing-via-ngrok-tunnel)
- [Adding Custom Quizzes](#adding-custom-quizzes)
- [Testing & Verification](#testing--verification)
- [Individual Contributions & Collaborative Work](#individual-contributions--collaborative-work)
- [License & Acknowledgments](#license--acknowledgments)

---

## Overview

The **Live Interactive Educational Game** is a lightweight, high-performance alternative to platforms like Kahoot! and Quizizz. It enables an instructor or event host to launch a game room on a presentation display while dozens of participants join instantly on mobile devices without account creation or app installation.

### Key Capabilities
- **Zero-Friction Participation:** Room codes and dynamic SVG QR codes allow players to join directly from any smartphone camera.
- **Strict Server Authority:** All game logic, timers, answer validations, streak calculations, and scores are computed server-side to prevent client tampering.
- **Drift-Free Timers:** Server-broadcast epoch timestamps synchronize local countdown tickers across disparate mobile hardware.
- **Sequence Protection:** Monotonic question indices reject stale or out-of-order answer packets caused by variable cellular latency.
- **Automatic Lifecycle Management:** Background garbage collection sweeps idle and finished rooms, bounding memory consumption.

---

## System Architecture

The application adopts a decoupled client-server architecture sharing a unified TypeScript type contract (`shared/types.ts`).

### High-Level Architecture

```mermaid
flowchart TD
    subgraph Clients["Client Layer (React 18 + Vite)"]
        H["Host Display Console<br/>(HostLobby / HostGame)"]
        P1["Player Mobile Device 1<br/>(Play.tsx)"]
        P2["Player Mobile Device N<br/>(Play.tsx)"]
    end

    subgraph Transport["Transport Layer"]
        HTTP["HTTP / REST API<br/>(/api/quizzes, static bundles)"]
        WS["WebSocket (Socket.IO Engine.IO)<br/>Full-Duplex State Channel"]
    end

    subgraph Server["Server Layer (Node.js + Express + TypeScript)"]
        EX["Express Gateway<br/>(server/index.ts)"]
        GM["Game Manager<br/>(server/game.ts)"]
        MEM[("In-Memory State Store<br/>Map&lt;RoomCode, RoomState&gt;")]
        GC["TTL Garbage Collector<br/>(Interval: 60s)"]
    end

    subgraph Storage["Data Layer"]
        QD[("Local Quiz Datasets<br/>server/quizzes/*.json")]
    end

    H <--> |"REST: Fetch Quizzes"| HTTP
    HTTP --> EX
    EX --> QD

    H <==> |"WS: host:create, host:start, host:next"| WS
    P1 <==> |"WS: player:join, player:answer"| WS
    P2 <==> |"WS: player:join, player:answer"| WS
    WS <==> EX
    EX <--> GM
    GM <--> MEM
    GC -.-> |"Sweeps idle & finished rooms"| MEM
    GM --> |"Broadcast: room:state, room:players"| WS
```

### Server-Authoritative State Machine

Each room transitions through a deterministic finite state machine managed exclusively by `server/game.ts`:

```mermaid
stateDiagram-v2
    [*] --> LOBBY: host:create
    note right of LOBBY: Host selects quiz; players join via QR/code; names tracked
    LOBBY --> QUESTION: host:start / nextQuestion()
    note right of QUESTION: Synchronized countdown endsAt = now + timeLimit; server listens for player:answer
    QUESTION --> REVEAL: Timer expires OR all players answered
    note right of REVEAL: Correct answer unveiled; points & streaks computed
    REVEAL --> LEADERBOARD: host:next (has more questions)
    LEADERBOARD --> QUESTION: host:next
    REVEAL --> PODIUM: host:next (last question reached)
    note right of PODIUM: Top 3 players highlighted; badge achievements calculated
    PODIUM --> [*]: TTL expired (Swept after 10m)
```

---

## Core Technical Features

### Frictionless QR Code Onboarding
- The host lobby renders an SVG QR code powered by `qrcode.react`.
- Encodes the absolute join URL: `${window.location.origin}/join?code=${room.code}`.
- When scanned by a phone camera, the client routes to `/join`, auto-populates the 4-character room code, and focuses the nickname input.

### Room Management & Collision-Resistant Codes
- Room codes are generated as random 4-character uppercase alphanumeric strings excluding ambiguous characters:
  ```typescript
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Excludes I, O, 0, 1
  ```
- The generator checks `rooms.has(code)` iteratively to guarantee zero collisions in the in-memory room map.
- Hosts receive an unguessable `hostKey` (UUIDv4) stored in `sessionStorage`. Sensitive host actions (`host:start`, `host:next`, `host:reveal`) require matching credentials.

### Real-Time WebSocket Protocol

Communication runs over Socket.IO with bidirectional typed event payloads:

| Event Name | Direction | Payload | Description |
| :--- | :--- | :--- | :--- |
| `host:create` | Client &rarr; Server | `{ quizId, hostName }` | Initializes a room and returns `{ roomCode, hostKey }`. |
| `host:attach` | Client &rarr; Server | `{ code, hostKey }` | Reconnects existing host session after reload. |
| `player:join` | Client &rarr; Server | `{ code, name, avatar?, playerId? }` | Joins a player socket to the room channel. |
| `player:answer` | Client &rarr; Server | `{ code, questionIndex, answerIndex }` | Submits an answer with explicit sequence index. |
| `host:start` | Client &rarr; Server | `{ code, hostKey }` | Transitions room state from `lobby` to first `question`. |
| `host:next` | Client &rarr; Server | `{ code, hostKey }` | Steps from `reveal` to `leaderboard` or `podium`. |
| `host:reveal` | Client &rarr; Server | `{ code, hostKey }` | Forces question reveal early before timer expiration. |
| `room:state` | Server &rarr; Client | `RoomState` | Full broadcast of current phase, questions, and timings. |
| `room:players` | Server &rarr; Client | `Player[]` | Sanitized roster of connected players and aggregate scores. |
| `you` | Server &rarr; Client | `{ playerId, name, isHost, ... }` | Direct telemetry confirming private player identity. |

### Out-of-Order Event Handling & Sequence Validation
On mobile networks, latency spikes can cause delayed socket packets. A player could submit an answer for Question #1 that arrives after the server has transitioned to Question #2.

The server guards against out-of-order and stale submissions in `server/game.ts`:
1. Every answer packet must include `questionIndex`.
2. The server strictly checks:
   ```typescript
   if (room.currentQuestionIndex !== payload.questionIndex) {
     return socket.emit('player:error', { message: 'Question index mismatch' });
   }
   ```
3. The server also checks deadline validity:
   ```typescript
   if (Date.now() > room.endsAt) {
     return socket.emit('player:error', { message: 'Time expired' });
   }
   ```
4. Duplicate submissions for the same question index are ignored (`player.answered = true`).

### Clock Synchronization & Timer Mechanics
Instead of relying on local device clocks or client-driven timers (which drift and can be manipulated), the server governs all countdowns:
- When entering a question, the server computes:
  ```typescript
  room.endsAt = Date.now() + question.timeLimit * 1000;
  ```
- The broadcast payload includes both `room.endsAt` and `serverNow: Date.now()`.
- The client calculates clock skew on packet arrival:
  ```typescript
  const clockOffset = roomState.serverNow - Date.now();
  const adjustedRemaining = Math.max(0, Math.ceil((roomState.endsAt - (Date.now() + clockOffset)) / 1000));
  ```
- If all connected active players submit their answers before the timer runs out, the server clears the active countdown timer immediately and triggers the `reveal` phase.

### Scoring & Progression Mechanics
Points reward both correctness and rapid response:
- **Base Score:** Scales from 500 to 1,000 points based on elapsed time:
  $$\text{Points} = \text{round}\left( \left( 1 - \frac{\text{elapsedTime}}{2 \times \text{timeLimit}} \right) \times 1000 \right)$$
- **Streak Bonus:** An additional 100 points per consecutive correct answer (capped at 500 bonus points):
  $$\text{Total} = \text{Base Score} + \min(\text{streak} \times 100, 500)$$
- **Progression Badges:** Players earn persistent achievements in `localStorage`:
  - 🎯 **First Game:** Complete initial game session.
  - 👑 **Flawless:** Answer 100% of questions correctly.
  - ⚡ **Speed Demon:** Answer correctly in under 2 seconds.
  - 🔥 **On Fire:** Achieve a 5-question answer streak.
  - 🏆 **Podium Finisher:** Place in the top 3 overall.

### Session Persistence & Reconnection
- Player identities (`playerId`, UUIDv4) are cached in the browser's `localStorage`.
- If a mobile browser refreshes or temporarily drops connection, the client sends its existing `playerId` on `player:join`.
- The server rebinds the new socket ID to the existing player record, preserving accumulated score, streak, and answer state.

### Quiz Dataset Architecture & AI Prototype Note
- **Runtime Quizzes:** Production quizzes are loaded dynamically via `/api/quizzes` from validated JSON files in `server/quizzes/` (`demo.json`, `science.json`, `geography.json`, `maths.json`, `java.json`, `python.json`). Serving structured datasets ensures sub-millisecond route responses and zero dependency on external cloud API latency or rate limits during live competitions.
- **AI Exploration:** An experimental prototype environment (`gemini-env/`) was tested during hackathon ideation to generate quiz question candidates via the Google Gemini API. To ensure deterministic quiz pacing and avoid live quota failure during multi-user presentations, production builds utilize the pre-validated JSON pipeline.

---

## Engineering Challenges & Solutions

| Challenge | Root Cause | Engineering Solution |
| :--- | :--- | :--- |
| **Out-of-Order Socket Submissions** | Fluctuating 4G/5G latency caused delayed packets from previous questions to land during subsequent questions. | Enforced monotonic sequence validation (`questionIndex`). Packets where `payload.questionIndex !== room.currentQuestionIndex` are rejected immediately. |
| **Client Clock Desynchronization** | Mobile OS power-saving modes and desynchronized local clocks produced divergent countdown displays. | Broadcast server epoch timestamps (`serverNow`, `endsAt`). Client computes local clock offset delta on every sync broadcast. |
| **Memory Exhaustion via Abandoned Rooms** | Hackathon test runs and closed browser tabs left orphaned in-memory room objects. | Implemented a periodic sweeping daemon (60s tick). Rooms idle for >60 minutes or finished for >10 minutes are evicted and their timers dereferenced. |
| **Network Race Condition on Question End** | Fast responders triggered instant phase transitions while in-flight answers were traversing the wire. | Server validates timestamps using an authoritative `endsAt` boundary with millisecond precision, ensuring fair cutoff across all clients. |
| **Mobile UX Join Friction** | Manual typing of long URLs and game pins produced high drop-off in classroom tests. | Embedded SVG QR codes directly into the host lobby screen with query-string routing to auto-fill game codes. |

---

## Project Directory Structure

```text
Live-interactive-educational-game/
├── client/                     # Frontend SPA (React 18, Vite, React Router v6)
│   ├── index.html              # HTML entry point with viewport scaling
│   └── src/
│       ├── App.tsx             # Route definitions (/host, /join, /play, /leaderboard)
│       ├── main.tsx            # React DOM bootstrap
│       ├── lib/
│       │   ├── profile.ts      # LocalStorage client profile & badge persistence
│       │   └── socket.ts       # Singleton Socket.IO client instance
│       └── pages/
│           ├── Home.tsx        # Topic browser & dynamic quiz selection
│           ├── HostLobby.tsx   # Host room creation & QR code presentation
│           ├── HostGame.tsx    # Presentation screen (questions, leaderboard, podium)
│           ├── Join.tsx        # Player PIN & nickname entry
│           └── Play.tsx        # Mobile player controller (answer buttons, feedback)
├── server/                     # Backend API & WebSocket Engine (Express, Socket.IO)
│   ├── game.ts                 # Authoritative state store, scoring, & room lifecycle
│   ├── index.ts                # Express server, REST endpoints, & Socket.IO handlers
│   └── quizzes/                # Structured topic datasets
│       ├── demo.json           # Sample warm-up question bank
│       ├── geography.json      # World geography dataset
│       ├── java.json           # Java programming fundamentals
│       ├── maths.json          # Mental arithmetic & logic
│       ├── python.json         # Python syntax & concepts
│       └── science.json        # Physics & biology fundamentals
├── shared/
│   └── types.ts                # Shared TypeScript contracts (RoomState, Player, Quiz)
├── assets/
│   └── quiz-demo.gif           # Gameplay walkthrough demonstration
├── package.json                # Project dependencies and script runner
├── tsconfig.json               # Monorepo TypeScript configuration
└── vite.config.ts              # Vite bundler configuration & dev server proxy
```

---

## Installation & Setup

### Prerequisites
- **Node.js**: `v18.0.0` or higher
- **npm**: `v9.0.0` or higher

### Clone Repository
```bash
git clone https://github.com/Ramanpreet8/Live-interactive-educational-game.git
cd Live-interactive-educational-game
```

### Installation
Install dependencies for both client and server:
```bash
npm install
```

### Environment Configuration
The server runs out of the box with zero external database configuration. By default, it listens on port `3001` (proxied by Vite in development):

| Variable | Default Value | Description |
| :--- | :--- | :--- |
| `PORT` | `3001` | Port on which the Express & Socket.IO server listens. |

To override, provide the variable at launch:
```bash
PORT=4000 npm start
```

### Development Workflow
Start both the Express backend and the Vite frontend concurrently with hot-reloading:
```bash
npm run dev
```
- **Host / Web App:** Open `http://localhost:5173` in your browser.
- **Backend API:** Running at `http://localhost:3001`.

### Production Build & Run
Compile the frontend static assets and execute the Node.js production server:
```bash
# 1. Build Vite production bundle to dist/
npm run build

# 2. Run server with tsx
npm start
```
The Express server in `server/index.ts` automatically serves the compiled static files from `dist/` and hosts the Socket.IO service on a single unified port.

### Live Testing via ngrok Tunnel
To test with real mobile devices over the internet without deploying:
1. Build and start the production server:
   ```bash
   npm run build && npm start
   ```
2. In a separate terminal, expose port `3001`:
   ```bash
   ngrok http 3001
   ```
3. Open the generated `https://<id>.ngrok-free.app` URL on your presentation screen. The lobby's dynamic QR code will automatically embed the public ngrok domain for instant mobile camera scanning.

---

## Adding Custom Quizzes

Add a new JSON file to `server/quizzes/<quiz-id>.json`:

```json
{
  "id": "algorithms",
  "title": "Data Structures & Algorithms",
  "description": "Sorting, trees, and time complexity",
  "questions": [
    {
      "prompt": "What is the worst-case time complexity of QuickSort?",
      "options": ["O(n log n)", "O(n²)", "O(n)", "O(log n)"],
      "correctIndex": 1,
      "timeLimitSec": 20
    }
  ]
}
```
The backend automatically detects and serves the new quiz via `/api/quizzes` without server restarts.

---

## Testing & Verification

The repository relies on strict static typing, bundle compilation checks, and multi-client manual verification:

### 1. Static Type Checking
Verify type safety across client, server, and shared interfaces:
```bash
npx tsc --noEmit
```

### 2. Production Build Verification
Verify that the Vite pipeline produces an optimized, error-free production bundle:
```bash
npm run build
```

### 3. Multi-Device Manual Testing Protocol
Because real-time multiplayer applications depend heavily on socket synchronization across varied client environments, the application is verified using the following protocol:
1. **Host Setup:** Open `http://localhost:5173` on a desktop browser. Select a quiz and launch a lobby.
2. **Multi-Client Onboarding:**
   - Scan the rendered QR code with a smartphone camera connected to the local network.
   - Open a secondary incognito browser window to `http://localhost:5173/join` and input the room code manually.
3. **Synchronization & State Check:** Verify that both players appear in real time on the host screen without page refresh.
4. **Authoritative Answer Check:**
   - Submit a correct answer on Device 1 in under 2 seconds.
   - Submit an incorrect answer on Device 2 after 5 seconds.
   - Confirm Device 1 receives decaying points plus streak multiplier, while Device 2 receives 0 points and resets streak.
5. **Reconnection Verification:** Refresh the browser on Device 1 during the question phase; verify the player reconnects with identity and points intact.

*(Note: There are currently no automated unit test runners such as Jest or Vitest configured in this repository.)*

---

## Individual Contributions & Collaborative Work

This project was engineered during **MLH Hack Day @ CityTech** by a 2-person development team:

### Ramanpreet Singh ([@Ramanpreet8](https://github.com/Ramanpreet8))
- **QR Code Onboarding Architecture:** Implemented dynamic SVG QR code generation on the host lobby with URL query-string parameter passing to streamline mobile player check-in.
- **API & Quiz Dataset Integration:** Architected the REST endpoint `/api/quizzes` and dynamic JSON topic loaders to deliver structured questions to the frontend.
- **Room Management Lifecycle:** Engineered room creation with collision-resistant 4-character codes, host authorization key validation, player session re-binding, and background TTL garbage collection.
- **Synchronized Game State & Timers:** Implemented the server-authoritative timer state machine, epoch timestamp broadcasting, and clock offset calculations to eliminate mobile client drift.
- **Sequence Validation:** Designed the monotonic `questionIndex` verification logic to prevent out-of-order WebSocket packet processing and late answer acceptance.

### Muhammad Usman ([@AbuTalha63](https://github.com/AbuTalha63))
- **Frontend UI & Styling:** Developed the client component structure, responsive CSS layout, and theme styling across screens.
- **Game Screen Views:** Built the host question presentation display, player answer choice buttons, and podium winner animations.
- **Initial Prototype Setup:** Collaborated on early repository scaffolding and socket event prototyping.

---

## License & Acknowledgments

- Built with passion for accessible classroom technology during **MLH Hack Day @ CityTech** in partnership with **Major League Hacking**.
