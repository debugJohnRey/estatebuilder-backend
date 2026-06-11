## 🧰 Tech Stack

| Layer    | Technology              |
|----------|-------------------------|
| Runtime  | [Bun](https://bun.sh)   |
| Backend  | Bun.js                  |
| Frontend | React                   |
| Database | Supabase (cloud-hosted) |
| UI       | shadcn/ui + Tailwind CSS|

---

## ✅ Prerequisites

Before you start, make sure you have the following installed:

### 1. Bun

**Windows (PowerShell):**
```powershell
powershell -c "irm bun.sh/install.ps1 | iex"
```

Verify the installation:
```bash
bun --version
```

### 2. Git

Download from [git-scm.com](https://git-scm.com/) if you don't have it yet.

## 🚀 Installation

### 1. Clone the repository

```bash
git clone https://github.com/debugJohnRey/estatebuilder-backend.git
cd estatebuilder-backend
```

### 2. Install backend dependencies

```bash
cd estatebuilder-backend
bun install
```

### 3. Install frontend dependencies

```bash
cd frontend
bun install
```

## 🔐 Environment Variables

1. In the backend folder, copy the example environment file:

   ```bash
   cp .env.example .env
   ```

   (On Windows Command Prompt: `copy .env.example .env`)

2. Open `.env` and fill in the real values:

   ```
   SUPABASE_URL=https://xxxxx.supabase.co
   SUPABASE_ANON_KEY=your_anon_key_here
   PORT=3000
   ```

## ▶️ Running the Project

### Start the backend

```bash
cd estatebuilder-backend
bun run dev
```

The backend runs at `http://localhost:3000` (or the port set in your `.env`).

### Start the frontend

Open a **second terminal**:

```bash
cd frontend
bun run dev
```

The frontend runs at `http://localhost:5173` (default for Vite) — check the terminal output for the exact URL.


---

## 🛠️ Troubleshooting

| Problem | Fix |
|---------|-----|
| `bun: command not found` | Reinstall Bun, then restart your terminal so PATH updates take effect. |
| Supabase requests fail / 401 errors | Double-check your `.env` keys — make sure there are no extra spaces or quotes. |
| Port already in use | Change the `PORT` value in `.env`, or stop the other process using the port. |
| Frontend can't reach backend | Make sure the backend is running first, and that the frontend's API base URL points to the correct backend port. |
| Styles look broken | Make sure `bun install` completed successfully (Tailwind and shadcn dependencies must be installed). |

---

## 👥 Contributing (Team Workflow)

1. Pull the latest changes before working: `git pull origin main`
2. Create a branch for your feature: `git checkout -b feature/your-feature`
3. Commit and push: `git push origin feature/your-feature`
4. Open a Pull Request on GitHub for review.

---

