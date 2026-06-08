# Estate Builder — Teacher Dashboard

A playful, easy-to-navigate web admin dashboard for teachers. Built with
**React + TypeScript + Vite + Tailwind CSS**. It talks to the same Bun.js API
as the Unity game.

## What teachers can do

- 🏠 **Overview** — class stats at a glance + a top-builders leaderboard
- 👦 **Players** — browse every student, search, and open a profile
- 🔎 **Player detail** — cash, net worth, properties owned, and quiz history
- 📝 **Quizzes** — list, filter by category, add, edit, and delete questions

## Run it

```bash
cd frontend
bun install
bun run dev
```

Then open http://localhost:5173 and sign in with your admin account
(default from the seed data: `admin`).

> The backend must be running too. From the project root: `bun run dev`.

## Configuration

The dashboard calls the backend at `http://localhost:3000` by default. To point
it somewhere else (e.g. a deployed server), copy `.env.example` to `.env` and set:

```env
VITE_API_URL=https://your-server-url.com
```

## Scripts

| Command            | What it does                          |
| ------------------ | ------------------------------------- |
| `bun run dev`      | Start the dev server (hot reload)     |
| `bun run build`    | Production build into `dist/`         |
| `bun run preview`  | Preview the production build          |
| `bun run typecheck`| Type-check without emitting files     |

## Project structure

```
frontend/
  src/
    lib/
      api.ts        ← fetch wrapper + auth token handling
      types.ts      ← API response types
      helpers.ts    ← formatting (money, dates, avatars)
    components/
      Layout.tsx        ← sidebar shell
      ProtectedRoute.tsx← redirects to /login when signed out
      Toast.tsx         ← friendly toast notifications
      ui.tsx            ← Button, Card, Field, Badge, Spinner, etc.
    pages/
      Login.tsx
      Overview.tsx
      Players.tsx
      PlayerDetail.tsx
      Quizzes.tsx
      QuestionForm.tsx  ← add + edit question
    App.tsx         ← routes
    main.tsx        ← entry point
    index.css       ← Tailwind + playful theme tokens
```
