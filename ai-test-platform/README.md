# AI Test Platform

An AI-powered autonomous testing platform that records browser sessions, uses Gemini AI to generate test cases and Playwright automation scripts, executes them cross-browser, and produces detailed QA reports — with zero manual scripting.

## Architecture

```
ai-test-platform/
├── backend/                    # NestJS + TypeScript API
│   ├── src/
│   │   ├── auth/               # JWT authentication
│   │   ├── projects/           # Project & workflow management
│   │   ├── recorder/           # Session recording ingestion
│   │   ├── ai/                 # Gemini AI analysis & generation
│   │   ├── execution/          # Playwright test runner
│   │   ├── reporting/          # HTML/JSON/Allure reports
│   │   ├── queue/              # In-process job queue (Worker-style)
│   │   ├── websocket/          # Socket.IO real-time gateway
│   │   └── common/             # Prisma, config, guards, decorators
│   ├── prisma/
│   │   └── schema.prisma       # SQLite schema (13 models)
│   └── storage/                # Screenshots, videos, traces, reports
├── frontend/                   # Next.js 14 + React + Tailwind
│   └── src/
│       ├── app/                # App router pages (login, dashboard, etc.)
│       ├── hooks/              # useAuth, useSocket
│       └── lib/                # API client, Socket.IO, utils
├── recorder-script/
│   └── recorder.js             # Browser injection recorder
└── scripts/
    ├── setup.ps1               # One-command Windows setup
    └── start.ps1               # Start both services
```

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | Next.js 14, React, Tailwind CSS, Socket.IO client |
| Backend | NestJS, TypeScript, Passport JWT |
| AI | Google Gemini 1.5 Flash/Pro |
| Automation | Playwright (Chromium, Firefox, WebKit) |
| Database | SQLite via Prisma ORM |
| Real-time | Socket.IO WebSocket gateway |
| Reporting | HTML, JSON, Allure XML |
| Job Queue | In-process EventEmitter queue (no Redis) |

## Quick Start (Windows)

### Prerequisites

- Node.js v20+
- A Gemini API key (free at [Google AI Studio](https://aistudio.google.com))

### 1. Setup

```powershell
cd ai-test-platform
.\scripts\setup.ps1
```

This will:
- Install all npm dependencies (backend + frontend)
- Generate Prisma client
- Run SQLite migrations
- Install Playwright browsers (Chromium, Firefox, WebKit)

### 2. Configure

Edit `backend/.env`:
```env
GEMINI_API_KEY=your-api-key-here
JWT_SECRET=your-secret-here
DATABASE_URL=file:./dev.db
```

### 3. Start

```powershell
.\scripts\start.ps1
```

- **Dashboard**: http://localhost:3000
- **API Docs**: http://localhost:3001/api/docs
- **WebSocket**: ws://localhost:3001/testing

## How It Works

### 1. Record
1. Create a **Project** (set base URL) and a **Workflow** (e.g. "Login Flow")
2. Go to **Recorder**, start a new session
3. Copy the injected script snippet
4. Open your target web app in a browser and paste the snippet in the console
5. Interact with the app naturally — clicks, inputs, forms, navigation
6. Stop the session — all actions are saved with XPath, CSS selectors, element metadata

### 2. AI Analysis
Click **Analyze with AI** on any completed session. Gemini will:
- Identify workflow type (login, checkout, CRUD, etc.)
- Detect form validations and dependencies
- Generate structured test flow JSON
- Output test cases: positive, negative, boundary, security, UI
- Generate Playwright TypeScript scripts using Page Object Model

### 3. Execute
Click **Execute** on any test suite:
- Playwright launches headless browser
- Each test case runs with auto-wait and retry
- Screenshots captured on failure
- Videos and traces retained for debugging
- Real-time progress via WebSocket

### 4. Report
Generate reports for any execution:
- **HTML**: Beautiful dashboard with pass/fail charts, error details, screenshot links
- **JSON**: Machine-readable for CI/CD
- **Allure XML**: Compatible with Allure Framework

## API Reference

### Auth
```
POST /api/v1/auth/register      Register user
POST /api/v1/auth/login         Login → returns JWT token
GET  /api/v1/auth/profile       Get current user
```

### Projects
```
POST   /api/v1/projects                         Create project
GET    /api/v1/projects                         List projects
GET    /api/v1/projects/:id                     Get project
PUT    /api/v1/projects/:id                     Update project
DELETE /api/v1/projects/:id                     Delete project
POST   /api/v1/projects/:id/workflows           Create workflow
GET    /api/v1/projects/:id/workflows           List workflows
POST   /api/v1/projects/:id/environments        Create environment
```

### Recorder
```
POST   /api/v1/recorder/sessions                Start session
GET    /api/v1/recorder/sessions/:id            Get session
PATCH  /api/v1/recorder/sessions/:id/stop       Stop session
POST   /api/v1/recorder/sessions/:id/actions    Add action (no auth)
POST   /api/v1/recorder/sessions/:id/network-logs
POST   /api/v1/recorder/sessions/:id/console-logs
```

### AI
```
POST /api/v1/ai/analyze/:sessionId              Start AI analysis → returns job ID
GET  /api/v1/ai/suites/:suiteId                 Get test suite
GET  /api/v1/ai/sessions/:sessionId/suites      List suites
PUT  /api/v1/ai/scripts/:scriptId/approve       Approve script
PUT  /api/v1/ai/scripts/:scriptId               Update script
```

### Execution
```
POST   /api/v1/executions                       Create & start execution
GET    /api/v1/executions/:id                   Get execution + results
GET    /api/v1/executions/suite/:suiteId        List executions for suite
DELETE /api/v1/executions/:id/cancel            Cancel execution
```

### Reporting
```
POST /api/v1/reports/:executionId/generate      Generate reports
GET  /api/v1/reports/:executionId               Get report metadata
GET  /api/v1/reports/:executionId/html          View HTML report
GET  /api/v1/reports/dashboard/stats            Dashboard statistics
```

## Browser Recorder Script

Inject `recorder-script/recorder.js` into any web page:

```javascript
// In browser console:
fetch('http://localhost:3001/recorder.js')
  .then(r => r.text())
  .then(code => eval(code))
  .then(() => AITestRecorder.start({
    sessionId: 'YOUR_SESSION_ID',
    apiUrl: 'http://localhost:3001/api/v1'
  }));

// When done:
AITestRecorder.stop();
```

### What's Captured

| Category | Details |
|----------|---------|
| Mouse | Clicks, drags, drops |
| Keyboard | Input values, key presses, form submissions |
| Navigation | URL changes, hash changes, SPA navigation |
| Form | Checkbox, radio, select, file upload (sensitive fields masked) |
| Network | XHR/Fetch URLs, methods, status codes |
| Console | Errors, warnings, logs |
| DOM | Element XPath, CSS selector, ID, name, label, aria attributes |

## WebSocket Events

Connect to `ws://localhost:3001/testing` namespace:

```javascript
// Subscribe to execution
socket.emit('joinExecution', { executionId });
socket.on('executionProgress', (data) => console.log(data));
socket.on('testResult', (result) => console.log(result));
socket.on('executionComplete', (summary) => console.log(summary));

// Subscribe to AI analysis
socket.emit('joinSession', { sessionId });
socket.on('aiProgress', (data) => console.log(data));
```

## Database Schema

13 models in SQLite via Prisma:

- **User** → owns Projects
- **Project** → has Workflows, Environments
- **Workflow** → has RecordedSessions, TestSuites
- **RecordedSession** → has RecordedActions, NetworkLogs, ConsoleLogs, TestSuites
- **TestSuite** → has TestCases, AutomationScripts, TestExecutions
- **TestExecution** → has TestResults, ExecutionReport

## Environment Variables

### Backend (`backend/.env`)

| Variable | Description | Default |
|----------|-------------|---------|
| `DATABASE_URL` | SQLite file path | `file:./dev.db` |
| `JWT_SECRET` | JWT signing secret | required |
| `JWT_EXPIRES_IN` | Token expiry | `7d` |
| `GEMINI_API_KEY` | Google Gemini API key | required for AI |
| `PORT` | Backend port | `3001` |
| `FRONTEND_URL` | CORS origin | `http://localhost:3000` |
| `STORAGE_BASE` | Artifact storage path | `./storage` |
| `MAX_CONCURRENT_JOBS` | Parallel test executions | `3` |

## Production Upgrade Path

- **Database**: Replace SQLite with PostgreSQL (update `schema.prisma` datasource)
- **Storage**: Add AWS S3 for screenshots/videos (swap `storage.service.ts`)
- **AI**: Swap `gemini-1.5-flash` → `gemini-1.5-pro` for better accuracy
- **Queue**: Replace in-process queue with BullMQ + Redis for distributed execution
- **Auth**: Add OAuth2/SSO providers via Passport strategies

## License

MIT
