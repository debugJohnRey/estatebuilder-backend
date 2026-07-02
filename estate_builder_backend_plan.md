# Estate Builder — Backend Planning Document

## Overview

This document is the complete plan for building the backend of Estate Builder. It covers the database migration, API server, player auth, admin auth, and how Unity connects to the backend. Use this as your source of truth when building.

---

## What We Are Replacing

| Before | After |
|---|---|
| SQLite on-device (`realestate.db`) | Supabase (PostgreSQL, cloud) |
| `DatabaseManager.cs` + repositories | HTTP calls to Bun.js API |
| No login — single player per device | Username + password login with JWT |
| No admin system | Web-based admin dashboard |

---

## Architecture

```
Unity Game (Android)
  ├── Login / Signup Scene  →  POST /auth/signup  or  POST /auth/login
  └── Game Scene            →  GET/POST /player/me, /quiz/*, /properties

              ↕ HTTPS + JWT Token

         Bun.js API Server
  ├── authPlayer middleware   →  protects all /player/me, /quiz, /properties (write)
  ├── authAdmin middleware    →  protects all /admin/* routes
  └── Routes: auth, player, quiz, properties, admin

              ↕

         Supabase (PostgreSQL)
  └── All tables live here — single source of truth

Admin Dashboard (Web App)
  └── POST /admin/login  →  JWT  →  manage quizzes, view player stats
```

The Unity game and the admin dashboard both talk to the **same Bun.js server**. There is no separate backend for admin.

---

## 1. Supabase Setup

### Step 1 — Create a Supabase project

1. Go to [supabase.com](https://supabase.com) and sign in.
2. Click **New Project**.
3. Give it a name (e.g. `estate-builder`), set a strong database password, choose a region.
4. Wait for the project to finish provisioning.
5. Go to **Settings > API** and copy:
   - `Project URL` → this is your `SUPABASE_URL`
   - `anon public` key → this is your `SUPABASE_ANON_KEY`
   - `service_role` key → this is your `SUPABASE_SERVICE_ROLE_KEY` (keep this secret — only used on the server)

---

### Step 2 — Run the schema in Supabase SQL Editor

Go to **SQL Editor** in your Supabase dashboard and run this script. It creates all your tables, migrated from SQLite to PostgreSQL.

```sql
-- Admin table
CREATE TABLE IF NOT EXISTS Admin (
  admin_id      SERIAL PRIMARY KEY,
  username      TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ DEFAULT now()
);

-- Player table
CREATE TABLE IF NOT EXISTS Player (
  player_id     SERIAL PRIMARY KEY,
  username      TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  name          TEXT,
  gender        TEXT CHECK (gender IN ('male', 'female')),
  cash_balance  NUMERIC(15, 2) DEFAULT 10000.00,
  net_worth     NUMERIC(15, 2) DEFAULT 0.00,
  game_day      INTEGER DEFAULT 1,
  created_at    TIMESTAMPTZ DEFAULT now(),
  last_saved_at TIMESTAMPTZ DEFAULT now()
);

-- Property table (catalog / template of buyable houses)
CREATE TABLE IF NOT EXISTS Property (
  property_id        SERIAL PRIMARY KEY,
  name               TEXT NOT NULL,
  base_price         NUMERIC(15, 2) NOT NULL,            -- purchase cost
  base_rent          NUMERIC(15, 2) NOT NULL DEFAULT 0,  -- rent PER tenant, per rent cycle
  renters            INTEGER NOT NULL DEFAULT 1,         -- max tenant slots this house can hold
  build_time_seconds INTEGER NOT NULL DEFAULT 0,         -- real-time build duration after purchase
  is_developable     BOOLEAN DEFAULT FALSE,
  asset_ref          TEXT,                               -- prefab path under Resources/
  image_ref          TEXT                                -- sprite path
);
-- Removed (June 2026): description, type, zone — no longer used by the renting UI.

-- Plot table (catalog of buildable land spots; each maps to a fixed scene location via plot_id)
CREATE TABLE IF NOT EXISTS Plot (
  plot_id    SERIAL PRIMARY KEY,
  name       TEXT NOT NULL,
  land_price NUMERIC(15, 2) NOT NULL DEFAULT 0
);

-- PlayerProperty table (a house instance owned by a player)
CREATE TABLE IF NOT EXISTS PlayerProperty (
  player_property_id     SERIAL PRIMARY KEY,
  player_id              INTEGER REFERENCES Player(player_id) ON DELETE CASCADE,
  property_id            INTEGER REFERENCES Property(property_id) ON DELETE CASCADE,
  plot_id                INTEGER REFERENCES Plot(plot_id) ON DELETE SET NULL,  -- which land spot this house sits on
  purchase_price         NUMERIC(15, 2) NOT NULL,
  current_value          NUMERIC(15, 2) NOT NULL,
  status                 TEXT DEFAULT 'owned' CHECK (status IN ('owned', 'sold')),
  game_day_purchased     INTEGER NOT NULL,
  build_complete_at      TIMESTAMPTZ,   -- set at purchase = now() + Property.build_time_seconds; house is "building" until then
  last_rent_collected_at TIMESTAMPTZ    -- basis for pooled rent accrual; initialised to build_complete_at
);

-- PlayerPlot table (which plots a player owns; ownership is per player, so each player's world is independent)
CREATE TABLE IF NOT EXISTS PlayerPlot (
  player_plot_id SERIAL PRIMARY KEY,
  player_id      INTEGER REFERENCES Player(player_id) ON DELETE CASCADE,
  plot_id        INTEGER REFERENCES Plot(plot_id) ON DELETE CASCADE,
  purchased_at   TIMESTAMPTZ DEFAULT now(),
  UNIQUE (player_id, plot_id)
);

-- Tenant table (curated pool of renters; cosmetic identity only — every tenant pays the house's base_rent)
CREATE TABLE IF NOT EXISTS Tenant (
  tenant_id SERIAL PRIMARY KEY,
  name      TEXT NOT NULL
);

-- PlayerPropertyTenant table (which tenants currently occupy which owned house)
-- App rule: COUNT(*) per player_property_id must stay <= that house's Property.renters.
CREATE TABLE IF NOT EXISTS PlayerPropertyTenant (
  id                 SERIAL PRIMARY KEY,
  player_property_id INTEGER REFERENCES PlayerProperty(player_property_id) ON DELETE CASCADE,
  tenant_id          INTEGER REFERENCES Tenant(tenant_id) ON DELETE CASCADE,
  accepted_at        TIMESTAMPTZ DEFAULT now(),
  UNIQUE (player_property_id, tenant_id)
);

-- NOTE: the older RentContract table below (game-day monthly_rent) is LEGACY and unused —
-- it is superseded by the Tenant / PlayerPropertyTenant tap-to-collect flow above.

-- Upgrade table
CREATE TABLE IF NOT EXISTS Upgrade (
  upgrade_id     SERIAL PRIMARY KEY,
  name           TEXT NOT NULL,
  cost           NUMERIC(15, 2) NOT NULL,
  value_increase NUMERIC(15, 2) NOT NULL,
  duration_days  INTEGER NOT NULL
);

-- PlayerPropertyUpgrade table
CREATE TABLE IF NOT EXISTS PlayerPropertyUpgrade (
  id                 SERIAL PRIMARY KEY,
  player_property_id INTEGER REFERENCES PlayerProperty(player_property_id) ON DELETE CASCADE,
  upgrade_id         INTEGER REFERENCES Upgrade(upgrade_id) ON DELETE CASCADE,
  applied_day        INTEGER NOT NULL,
  complete_day       INTEGER NOT NULL,
  is_complete        BOOLEAN DEFAULT FALSE
);

-- RentContract table
CREATE TABLE IF NOT EXISTS RentContract (
  rent_id            SERIAL PRIMARY KEY,
  player_property_id INTEGER REFERENCES PlayerProperty(player_property_id) ON DELETE CASCADE,
  monthly_rent       NUMERIC(15, 2) NOT NULL,
  start_day          INTEGER NOT NULL,
  end_day            INTEGER NOT NULL,
  is_active          BOOLEAN DEFAULT TRUE
);

-- Transaction table
CREATE TABLE IF NOT EXISTS "Transaction" (
  transaction_id     SERIAL PRIMARY KEY,
  player_property_id INTEGER REFERENCES PlayerProperty(player_property_id) ON DELETE SET NULL,
  type               TEXT CHECK (type IN ('buy', 'sell', 'rent', 'upgrade', 'tax', 'reward')),
  amount             NUMERIC(15, 2) NOT NULL,
  game_day           INTEGER NOT NULL
);

-- Development table
CREATE TABLE IF NOT EXISTS Development (
  development_id     SERIAL PRIMARY KEY,
  player_property_id INTEGER REFERENCES PlayerProperty(player_property_id) ON DELETE CASCADE,
  total_cost         NUMERIC(15, 2) NOT NULL,
  complete_day       INTEGER NOT NULL,
  status             TEXT DEFAULT 'in_progress' CHECK (status IN ('planned', 'in_progress', 'completed', 'canceled')),
  result_property_id INTEGER REFERENCES Property(property_id) ON DELETE SET NULL
);

-- QuizCategory table
CREATE TABLE IF NOT EXISTS QuizCategory (
  category_id SERIAL PRIMARY KEY,
  name        TEXT NOT NULL
);

-- QuizQuestion table
CREATE TABLE IF NOT EXISTS QuizQuestion (
  question_id        SERIAL PRIMARY KEY,
  category_id        INTEGER REFERENCES QuizCategory(category_id) ON DELETE CASCADE,
  question_type      TEXT CHECK (question_type IN ('multiple_choice', 'true_false')),
  question_text      TEXT NOT NULL,
  difficulty         TEXT CHECK (difficulty IN ('easy', 'medium', 'hard')),
  reward_cash        NUMERIC(15, 2) DEFAULT 0.00,
  reward_property_id INTEGER REFERENCES Property(property_id) ON DELETE SET NULL,
  explanation        TEXT
);

-- QuizOption table
CREATE TABLE IF NOT EXISTS QuizOption (
  option_id   SERIAL PRIMARY KEY,
  question_id INTEGER REFERENCES QuizQuestion(question_id) ON DELETE CASCADE,
  option_text TEXT NOT NULL,
  is_correct  BOOLEAN DEFAULT FALSE
);

-- QuizAttempt table
CREATE TABLE IF NOT EXISTS QuizAttempt (
  attempt_id         SERIAL PRIMARY KEY,
  player_id          INTEGER REFERENCES Player(player_id) ON DELETE CASCADE,
  question_id        INTEGER REFERENCES QuizQuestion(question_id) ON DELETE CASCADE,
  selected_option_id INTEGER REFERENCES QuizOption(option_id) ON DELETE SET NULL,
  is_correct         BOOLEAN NOT NULL,
  reward_given       BOOLEAN DEFAULT FALSE,
  game_day           INTEGER NOT NULL
);

-- Indexes
CREATE INDEX idx_playerproperty_player_id ON PlayerProperty(player_id);
CREATE INDEX idx_playerproperty_property_id ON PlayerProperty(property_id);
CREATE INDEX idx_playerpropertytenant_player_property_id ON PlayerPropertyTenant(player_property_id);
CREATE INDEX idx_playerplot_player_id ON PlayerPlot(player_id);
CREATE INDEX idx_playerpropertyupgrade_player_property_id ON PlayerPropertyUpgrade(player_property_id);
CREATE INDEX idx_rentcontract_player_property_id ON RentContract(player_property_id);
CREATE INDEX idx_transaction_player_property_id ON "Transaction"(player_property_id);
CREATE INDEX idx_development_player_property_id ON Development(player_property_id);
CREATE INDEX idx_quizattempt_player_id ON QuizAttempt(player_id);
CREATE INDEX idx_quizattempt_question_id ON QuizAttempt(question_id);
CREATE INDEX idx_transaction_game_day ON "Transaction"(game_day);
```

---

### Renting & Build System (added June 2026)

**Design summary**
- `base_rent` is paid **per tenant**, so a house's income = `base_rent × (accepted tenants)`.
- `renters` is the **max tenant slots**. A house starts **empty** and earns nothing until the player accepts tenants via the **Rent** button.
- `build_time_seconds` is a **real-time** countdown. At purchase the server stamps `PlayerProperty.build_complete_at = now() + build_time_seconds`; the house is "building" (no tenants, no rent) until then. Survives app restarts since it's an absolute timestamp.
- Rent **accrues over real time** and is **collected manually** (tap-to-collect). Accrual is pooled per house off `last_rent_collected_at`.
- Tenants come from a curated `Tenant` pool — **cosmetic only** (name, no per-tenant stats). The applicant list is a random sample returned on demand and only persisted once accepted.
- **Eviction** deletes the `PlayerPropertyTenant` row, freeing a slot; the tenant can reappear in future applicant lists.

**Rent accrual formula** (server-authoritative, computed on collect)
```
RENT_PERIOD_SECONDS      = 60     // one full (base_rent × tenants) payout per minute
RENT_MAX_ACCRUAL_SECONDS = 3600   // cap accrual at 60 minutes so offline players don't bank infinite cash

built     = now >= build_complete_at
tenants   = COUNT(PlayerPropertyTenant WHERE player_property_id = …)
elapsed   = LEAST(now - GREATEST(last_rent_collected_at, build_complete_at), RENT_MAX_ACCRUAL_SECONDS)
collected = base_rent * tenants * (elapsed / RENT_PERIOD_SECONDS)
// on collect: credit player cash, then set last_rent_collected_at = now
```

**Migration for an EXISTING database** — run once in the Supabase SQL Editor (tables are lowercase at runtime):
```sql
-- Property: add the three new fields, drop the three unused ones
ALTER TABLE property
  ADD COLUMN IF NOT EXISTS base_rent          NUMERIC(15, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS renters            INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS build_time_seconds INTEGER NOT NULL DEFAULT 0,
  DROP COLUMN IF EXISTS description,
  DROP COLUMN IF EXISTS type,
  DROP COLUMN IF EXISTS zone;

-- PlayerProperty: per-house build timer + rent accrual basis
ALTER TABLE playerproperty
  ADD COLUMN IF NOT EXISTS build_complete_at      TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_rent_collected_at TIMESTAMPTZ;

-- Treat any already-owned houses as finished building so they aren't stuck "under construction"
UPDATE playerproperty
  SET build_complete_at = COALESCE(build_complete_at, now()),
      last_rent_collected_at = COALESCE(last_rent_collected_at, now())
  WHERE build_complete_at IS NULL;

-- New tables for the tenant system
CREATE TABLE IF NOT EXISTS Tenant (
  tenant_id SERIAL PRIMARY KEY,
  name      TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS PlayerPropertyTenant (
  id                 SERIAL PRIMARY KEY,
  player_property_id INTEGER REFERENCES PlayerProperty(player_property_id) ON DELETE CASCADE,
  tenant_id          INTEGER REFERENCES Tenant(tenant_id) ON DELETE CASCADE,
  accepted_at        TIMESTAMPTZ DEFAULT now(),
  UNIQUE (player_property_id, tenant_id)
);
CREATE INDEX IF NOT EXISTS idx_playerpropertytenant_player_property_id
  ON PlayerPropertyTenant(player_property_id);

-- Backfill rent/slots/build-time onto the existing seeded houses
UPDATE property SET base_rent =  800, renters = 1, build_time_seconds = 120 WHERE name = 'Tiny House';
UPDATE property SET base_rent =  900, renters = 5, build_time_seconds = 270 WHERE name = 'Basic Family Home';
UPDATE property SET base_rent = 1200, renters = 3, build_time_seconds = 330 WHERE name = 'Modern City Home';

-- Then seed the Tenant pool from Step 3 (only once).
```
> The new tenant routes (`/player/me/properties/...`) are specced in the **API Reference** below; the backend route code is implemented in a later step.

---

### Plots / Land Ownership (added June 2026)

**Design summary**
- The world has a fixed set of buildable **plots** (3 for now), each a row in the `Plot` catalog with a flat `land_price` (default ₱25,000 — can be set per-plot later).
- Two-step flow: the player **buys the plot first** (`PlayerPlot`), then **builds a house on it**. An empty unowned plot shows "Buy Plot"; an owned empty plot shows "Build House".
- Each Unity `PlotTrigger` carries a stable `plotId` that maps to its `Plot` row, so the server knows which physical spot it is. Owned plots + houses are reloaded and re-placed on game start (this also closes the existing "houses don't persist on restart" gap).
- Ownership is **per player** — each player's world is independent — so `PlayerPlot` is `UNIQUE (player_id, plot_id)`.

**Buying a house now requires a plot.** `POST /player/me/buy` takes `{ property_id, plot_id }` and validates, in order:
1. the player **owns** `plot_id` (a row exists in `PlayerPlot`),
2. that plot is **empty** (no `PlayerProperty` with `status = 'owned'` and that `plot_id`),
3. the player has **enough cash** for the house.
On success the `PlayerProperty` is stamped with `plot_id` (plus the build timer from the renting system).

**Migration for an EXISTING database** — run once in the Supabase SQL Editor:
```sql
-- New land tables
CREATE TABLE IF NOT EXISTS Plot (
  plot_id    SERIAL PRIMARY KEY,
  name       TEXT NOT NULL,
  land_price NUMERIC(15, 2) NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS PlayerPlot (
  player_plot_id SERIAL PRIMARY KEY,
  player_id      INTEGER REFERENCES Player(player_id) ON DELETE CASCADE,
  plot_id        INTEGER REFERENCES Plot(plot_id) ON DELETE CASCADE,
  purchased_at   TIMESTAMPTZ DEFAULT now(),
  UNIQUE (player_id, plot_id)
);
CREATE INDEX IF NOT EXISTS idx_playerplot_player_id ON PlayerPlot(player_id);

-- Tie a built house to the plot it sits on
ALTER TABLE playerproperty
  ADD COLUMN IF NOT EXISTS plot_id INTEGER REFERENCES Plot(plot_id) ON DELETE SET NULL;

-- Seed the 3 plots (run ONCE) — flat land price 25,000
INSERT INTO Plot (name, land_price) VALUES
  ('Plot 1', 25000), ('Plot 2', 25000), ('Plot 3', 25000);
```
> The new plot routes (`/plots`, `/player/me/plots/buy`) and the updated `buyProperty` validation are implemented in a later step.

---

### Step 3 — Seed static data

Run this in the SQL Editor to pre-populate Properties and a default admin account.

> **Important:** Replace `HASHED_PASSWORD_HERE` with an actual bcrypt hash. Generate one at [bcrypt-generator.com](https://bcrypt-generator.com) or via a script before inserting.

```sql
-- Seed Properties  (base_rent is PER tenant; build_time_seconds is real-time)
INSERT INTO Property (name, base_price, base_rent, renters, build_time_seconds, is_developable, asset_ref, image_ref) VALUES
  ('Tiny House',         50000,  800, 1, 120, FALSE, 'Prefabs/Properties/TinyHouse',   'Sprites/Properties/tiny_house'),
  ('Basic Family Home', 190000,  900, 5, 270, FALSE, 'Prefabs/Properties/BasicFamily', 'Sprites/Properties/basic_family'),
  ('Modern City Home',  480000, 1200, 3, 330, FALSE, 'Prefabs/Properties/ModernHome',  'Sprites/Properties/modern_home');

-- Seed Tenants (cosmetic pool — applicants are drawn at random from this list)
INSERT INTO Tenant (name) VALUES
  ('Maria Santos'),
  ('Jose Reyes'),
  ('Anna Cruz'),
  ('Mark dela Peña'),
  ('Liza Garcia'),
  ('Paolo Mendoza'),
  ('Grace Lim'),
  ('Ramon Bautista');

-- Seed Plots (3 buildable land spots; flat land price for now)
INSERT INTO Plot (name, land_price) VALUES
  ('Plot 1', 25000),
  ('Plot 2', 25000),
  ('Plot 3', 25000);

-- Seed QuizCategory
INSERT INTO QuizCategory (name) VALUES
  ('Real Estate Basics'),
  ('Finance & Investment'),

-- Seed Admin (replace HASHED_PASSWORD_HERE with a real bcrypt hash)
INSERT INTO Admin (username, password_hash) VALUES
  ('admin', '$2a$12$rdxRaVoJc7ByDxwTBobBSeQol7pU3ReVT5sjksQ22BB..ByO/kUOm');
```

---

## 2. Bun.js Backend Setup

### Project structure

```
backend/
  src/
    index.ts                  ← entry point, starts the server
    db.ts                     ← Supabase client setup
    middleware/
      authPlayer.ts           ← verifies player JWT
      authAdmin.ts            ← verifies admin JWT
    routes/
      auth.ts                 ← POST /auth/signup, POST /auth/login
      player.ts               ← GET/PUT /player/me
      properties.ts           ← GET /properties
      quiz.ts                 ← GET /quiz/categories, GET /quiz/questions/:id, POST /quiz/attempt
      admin.ts                ← POST /admin/login, all /admin/* routes
  .env
  package.json
```

---

### Step 1 — Install Bun and create the project

```bash
# Install Bun (if not installed)
curl -fsSL https://bun.sh/install | bash

# Create the project
mkdir estate-builder-backend
cd estate-builder-backend
bun init

# Install dependencies
bun add @supabase/supabase-js bcryptjs jsonwebtoken
bun add -d @types/bcryptjs @types/jsonwebtoken
```

---

### Step 2 — Create the `.env` file

Create a `.env` file in the root of your project. Never commit this to GitHub.

```env
SUPABASE_URL=https://your-project-id.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
JWT_SECRET=a-long-random-string-change-this
PORT=3000
```

> Use `service_role` key (not `anon`) in the backend. It bypasses Supabase row-level security so your server has full access.

---

### Step 3 — `src/db.ts` — Supabase client

```typescript
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.SUPABASE_URL!;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

export const supabase = createClient(supabaseUrl, supabaseKey);
```

---

### Step 4 — `src/middleware/authPlayer.ts` — Player JWT middleware

```typescript
import jwt from "jsonwebtoken";

export function authPlayer(req: Request): { player_id: number } | Response {
  const authHeader = req.headers.get("Authorization");

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const token = authHeader.split(" ")[1];

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET!) as { player_id: number };
    return decoded;
  } catch {
    return new Response(JSON.stringify({ error: "Invalid token" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }
}
```

---

### Step 5 — `src/middleware/authAdmin.ts` — Admin JWT middleware

```typescript
import jwt from "jsonwebtoken";

export function authAdmin(req: Request): { admin_id: number } | Response {
  const authHeader = req.headers.get("Authorization");

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const token = authHeader.split(" ")[1];

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET!) as { admin_id: number };
    return decoded;
  } catch {
    return new Response(JSON.stringify({ error: "Invalid token" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }
}
```

---

### Step 6 — `src/routes/auth.ts` — Player signup and login

```typescript
import { supabase } from "../db";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

export async function signup(req: Request): Promise<Response> {
  const { username, password, name, gender } = await req.json();

  if (!username || !password || !name || !gender) {
    return Response.json({ error: "All fields are required" }, { status: 400 });
  }

  // Check if username already exists
  const { data: existing } = await supabase
    .from("Player")
    .select("player_id")
    .eq("username", username)
    .single();

  if (existing) {
    return Response.json({ error: "Username already taken" }, { status: 409 });
  }

  const password_hash = await bcrypt.hash(password, 10);

  const { data, error } = await supabase
    .from("Player")
    .insert({ username, password_hash, name, gender })
    .select()
    .single();

  if (error) return Response.json({ error: error.message }, { status: 500 });

  const token = jwt.sign({ player_id: data.player_id }, process.env.JWT_SECRET!, {
    expiresIn: "30d",
  });

  return Response.json({ token, player: { player_id: data.player_id, name, gender } });
}

export async function login(req: Request): Promise<Response> {
  const { username, password } = await req.json();

  const { data: player } = await supabase
    .from("Player")
    .select("*")
    .eq("username", username)
    .single();

  if (!player) {
    return Response.json({ error: "Invalid username or password" }, { status: 401 });
  }

  const valid = await bcrypt.compare(password, player.password_hash);

  if (!valid) {
    return Response.json({ error: "Invalid username or password" }, { status: 401 });
  }

  const token = jwt.sign({ player_id: player.player_id }, process.env.JWT_SECRET!, {
    expiresIn: "30d",
  });

  return Response.json({
    token,
    player: {
      player_id: player.player_id,
      name: player.name,
      gender: player.gender,
      cash_balance: player.cash_balance,
      net_worth: player.net_worth,
      game_day: player.game_day,
    },
  });
}
```

---

### Step 7 — `src/routes/player.ts` — Player data routes

```typescript
import { supabase } from "../db";
import { authPlayer } from "../middleware/authPlayer";

export async function getMe(req: Request): Promise<Response> {
  const auth = authPlayer(req);
  if (auth instanceof Response) return auth;

  const { data, error } = await supabase
    .from("Player")
    .select("player_id, name, gender, cash_balance, net_worth, game_day")
    .eq("player_id", auth.player_id)
    .single();

  if (error) return Response.json({ error: error.message }, { status: 500 });

  return Response.json(data);
}

export async function updateMe(req: Request): Promise<Response> {
  const auth = authPlayer(req);
  if (auth instanceof Response) return auth;

  const body = await req.json();
  const allowed = ["cash_balance", "net_worth", "game_day"];
  const updates: Record<string, unknown> = { last_saved_at: new Date().toISOString() };

  for (const key of allowed) {
    if (body[key] !== undefined) updates[key] = body[key];
  }

  const { error } = await supabase
    .from("Player")
    .update(updates)
    .eq("player_id", auth.player_id);

  if (error) return Response.json({ error: error.message }, { status: 500 });

  return Response.json({ success: true });
}
```

---

### Step 8 — `src/routes/properties.ts` — Properties and buy

```typescript
import { supabase } from "../db";
import { authPlayer } from "../middleware/authPlayer";

export async function getProperties(_req: Request): Promise<Response> {
  const { data, error } = await supabase.from("Property").select("*");
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json(data);
}

export async function buyProperty(req: Request): Promise<Response> {
  const auth = authPlayer(req);
  if (auth instanceof Response) return auth;

  const { property_id } = await req.json();

  // Get property price
  const { data: property } = await supabase
    .from("Property")
    .select("*")
    .eq("property_id", property_id)
    .single();

  if (!property) return Response.json({ error: "Property not found" }, { status: 404 });

  // Get player cash
  const { data: player } = await supabase
    .from("Player")
    .select("cash_balance, game_day")
    .eq("player_id", auth.player_id)
    .single();

  if (!player) return Response.json({ error: "Player not found" }, { status: 404 });

  if (player.cash_balance < property.base_price) {
    return Response.json({ error: "Not enough cash" }, { status: 400 });
  }

  // Deduct cash
  await supabase
    .from("Player")
    .update({ cash_balance: player.cash_balance - property.base_price })
    .eq("player_id", auth.player_id);

  // Insert PlayerProperty — stamp the real-time build timer (absolute timestamp)
  const buildCompleteAt = new Date(
    Date.now() + property.build_time_seconds * 1000
  ).toISOString();

  const { data: playerProperty } = await supabase
    .from("PlayerProperty")
    .insert({
      player_id: auth.player_id,
      property_id,
      purchase_price: property.base_price,
      current_value: property.base_price,
      status: "owned",
      game_day_purchased: player.game_day,
      build_complete_at: buildCompleteAt,
      last_rent_collected_at: buildCompleteAt, // rent starts accruing once built
    })
    .select()
    .single();

  // Log transaction
  await supabase.from("Transaction").insert({
    player_property_id: playerProperty.player_property_id,
    type: "buy",
    amount: property.base_price,
    game_day: player.game_day,
  });

  return Response.json({ success: true, player_property_id: playerProperty.player_property_id });
}
```

---

### Step 9 — `src/routes/quiz.ts` — Quiz routes

```typescript
import { supabase } from "../db";
import { authPlayer } from "../middleware/authPlayer";

export async function getCategories(_req: Request): Promise<Response> {
  const { data, error } = await supabase.from("QuizCategory").select("*");
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json(data);
}

export async function getQuestions(req: Request, categoryId: string): Promise<Response> {
  const { data, error } = await supabase
    .from("QuizQuestion")
    .select("*, QuizOption(*)")
    .eq("category_id", parseInt(categoryId));

  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json(data);
}

export async function submitAttempt(req: Request): Promise<Response> {
  const auth = authPlayer(req);
  if (auth instanceof Response) return auth;

  const { question_id, selected_option_id } = await req.json();

  // Get selected option
  const { data: option } = await supabase
    .from("QuizOption")
    .select("*")
    .eq("option_id", selected_option_id)
    .single();

  if (!option) return Response.json({ error: "Option not found" }, { status: 404 });

  const is_correct = option.is_correct;

  // Get player game_day
  const { data: player } = await supabase
    .from("Player")
    .select("game_day")
    .eq("player_id", auth.player_id)
    .single();

  // Record attempt
  await supabase.from("QuizAttempt").insert({
    player_id: auth.player_id,
    question_id,
    selected_option_id,
    is_correct,
    reward_given: false,
    game_day: player?.game_day ?? 1,
  });

  // Award cash if correct
  if (is_correct) {
    const { data: question } = await supabase
      .from("QuizQuestion")
      .select("reward_cash")
      .eq("question_id", question_id)
      .single();

    if (question?.reward_cash > 0) {
      await supabase.rpc("increment_cash", {
        p_player_id: auth.player_id,
        p_amount: question.reward_cash,
      });

      await supabase
        .from("QuizAttempt")
        .update({ reward_given: true })
        .eq("player_id", auth.player_id)
        .eq("question_id", question_id)
        .order("attempt_id", { ascending: false })
        .limit(1);
    }
  }

  return Response.json({
    is_correct,
    explanation: null, // fetch separately if needed
  });
}
```

> **Note:** The `increment_cash` RPC function must be created in Supabase SQL Editor:
> ```sql
> CREATE OR REPLACE FUNCTION increment_cash(p_player_id INT, p_amount NUMERIC)
> RETURNS VOID AS $$
>   UPDATE "Player" SET cash_balance = cash_balance + p_amount WHERE player_id = p_player_id;
> $$ LANGUAGE SQL;
> ```

---

### Step 10 — `src/routes/admin.ts` — Admin routes

```typescript
import { supabase } from "../db";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { authAdmin } from "../middleware/authAdmin";

export async function adminLogin(req: Request): Promise<Response> {
  const { username, password } = await req.json();

  const { data: admin } = await supabase
    .from("Admin")
    .select("*")
    .eq("username", username)
    .single();

  if (!admin) return Response.json({ error: "Invalid credentials" }, { status: 401 });

  const valid = await bcrypt.compare(password, admin.password_hash);
  if (!valid) return Response.json({ error: "Invalid credentials" }, { status: 401 });

  const token = jwt.sign({ admin_id: admin.admin_id }, process.env.JWT_SECRET!, {
    expiresIn: "8h",
  });

  return Response.json({ token });
}

export async function getPlayers(req: Request): Promise<Response> {
  const auth = authAdmin(req);
  if (auth instanceof Response) return auth;

  const { data, error } = await supabase
    .from("Player")
    .select(`
      player_id, username, name, gender,
      cash_balance, net_worth, game_day, created_at,
      PlayerProperty(property_id, status, purchase_price),
      QuizAttempt(is_correct, reward_given, game_day)
    `);

  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json(data);
}

export async function getPlayerById(req: Request, playerId: string): Promise<Response> {
  const auth = authAdmin(req);
  if (auth instanceof Response) return auth;

  const { data, error } = await supabase
    .from("Player")
    .select(`
      player_id, username, name, gender,
      cash_balance, net_worth, game_day, created_at,
      PlayerProperty(*, Property(name, base_price)),
      QuizAttempt(*, QuizQuestion(question_text))
    `)
    .eq("player_id", parseInt(playerId))
    .single();

  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json(data);
}

export async function getQuestions(req: Request): Promise<Response> {
  const auth = authAdmin(req);
  if (auth instanceof Response) return auth;

  const { data, error } = await supabase
    .from("QuizQuestion")
    .select("*, QuizOption(*), QuizCategory(name)");

  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json(data);
}

export async function createQuestion(req: Request): Promise<Response> {
  const auth = authAdmin(req);
  if (auth instanceof Response) return auth;

  const { category_id, question_type, question_text, difficulty, reward_cash, explanation, options } =
    await req.json();

  const { data: question, error } = await supabase
    .from("QuizQuestion")
    .insert({ category_id, question_type, question_text, difficulty, reward_cash, explanation })
    .select()
    .single();

  if (error) return Response.json({ error: error.message }, { status: 500 });

  // Insert options
  const optionRows = options.map((opt: { option_text: string; is_correct: boolean }) => ({
    question_id: question.question_id,
    option_text: opt.option_text,
    is_correct: opt.is_correct,
  }));

  await supabase.from("QuizOption").insert(optionRows);

  return Response.json({ success: true, question_id: question.question_id }, { status: 201 });
}

export async function updateQuestion(req: Request, questionId: string): Promise<Response> {
  const auth = authAdmin(req);
  if (auth instanceof Response) return auth;

  const body = await req.json();

  const { error } = await supabase
    .from("QuizQuestion")
    .update(body)
    .eq("question_id", parseInt(questionId));

  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ success: true });
}

export async function deleteQuestion(req: Request, questionId: string): Promise<Response> {
  const auth = authAdmin(req);
  if (auth instanceof Response) return auth;

  // Delete options first (foreign key constraint)
  await supabase.from("QuizOption").delete().eq("question_id", parseInt(questionId));

  const { error } = await supabase
    .from("QuizQuestion")
    .delete()
    .eq("question_id", parseInt(questionId));

  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ success: true });
}
```

---

### Step 11 — `src/index.ts` — Main router

```typescript
import { signup, login } from "./routes/auth";
import { getMe, updateMe } from "./routes/player";
import { getProperties, buyProperty } from "./routes/properties";
import { getCategories, getQuestions, submitAttempt } from "./routes/quiz";
import {
  adminLogin,
  getPlayers,
  getPlayerById,
  getQuestions as adminGetQuestions,
  createQuestion,
  updateQuestion,
  deleteQuestion,
} from "./routes/admin";

const PORT = parseInt(process.env.PORT ?? "3000");

Bun.serve({
  port: PORT,
  async fetch(req) {
    const url = new URL(req.url);
    const method = req.method;
    const path = url.pathname;

    // ── Player Auth ─────────────────────────────
    if (method === "POST" && path === "/auth/signup")   return signup(req);
    if (method === "POST" && path === "/auth/login")    return login(req);

    // ── Player Routes ────────────────────────────
    if (method === "GET"  && path === "/player/me")     return getMe(req);
    if (method === "PUT"  && path === "/player/me")     return updateMe(req);

    // ── Properties ───────────────────────────────
    if (method === "GET"  && path === "/properties")    return getProperties(req);
    if (method === "POST" && path === "/player/me/buy") return buyProperty(req);

    // ── Quiz ─────────────────────────────────────
    if (method === "GET"  && path === "/quiz/categories")          return getCategories(req);
    if (method === "POST" && path === "/quiz/attempt")             return submitAttempt(req);

    const quizMatch = path.match(/^\/quiz\/questions\/(\d+)$/);
    if (method === "GET" && quizMatch) return getQuestions(req, quizMatch[1]);

    // ── Admin ────────────────────────────────────
    if (method === "POST" && path === "/admin/login")              return adminLogin(req);
    if (method === "GET"  && path === "/admin/players")            return getPlayers(req);
    if (method === "GET"  && path === "/admin/quiz/questions")     return adminGetQuestions(req);
    if (method === "POST" && path === "/admin/quiz/questions")     return createQuestion(req);

    const adminPlayerMatch = path.match(/^\/admin\/players\/(\d+)$/);
    if (method === "GET" && adminPlayerMatch) return getPlayerById(req, adminPlayerMatch[1]);

    const adminQuizMatch = path.match(/^\/admin\/quiz\/questions\/(\d+)$/);
    if (method === "PUT"    && adminQuizMatch) return updateQuestion(req, adminQuizMatch[1]);
    if (method === "DELETE" && adminQuizMatch) return deleteQuestion(req, adminQuizMatch[1]);

    return Response.json({ error: "Not found" }, { status: 404 });
  },
});

console.log(`Server running on http://localhost:${PORT}`);
```

---

### Step 12 — Run the server

```bash
bun run src/index.ts
```

---

## 3. Complete API Reference

### Player Auth (no token required)

| Method | Route | Body | Response |
|---|---|---|---|
| `POST` | `/auth/signup` | `{ username, password, name, gender }` | `{ token, player }` |
| `POST` | `/auth/login` | `{ username, password }` | `{ token, player }` |

### Player (JWT required — player token)

| Method | Route | Body | Response |
|---|---|---|---|
| `GET` | `/player/me` | — | Player object |
| `PUT` | `/player/me` | `{ cash_balance?, net_worth?, game_day? }` | `{ success }` |
| `GET` | `/properties` | — | Array of properties |
| `GET` | `/plots` | — | All plots + which the player owns |
| `POST` | `/player/me/plots/buy` | `{ plot_id }` | `{ success }` — buy land |
| `POST` | `/player/me/buy` | `{ property_id, plot_id }` | `{ success, player_property_id }` — build on an owned, empty plot |
| `GET` | `/player/me/properties` | — | Owned houses w/ build status + collectible rent |
| `GET` | `/player/me/properties/:id/applicants` | — | Random available tenants (house must be built) |
| `POST` | `/player/me/properties/:id/accept` | `{ tenant_id }` | `{ success }` — seats a tenant (enforces `renters` capacity) |
| `POST` | `/player/me/properties/:id/evict` | `{ tenant_id }` | `{ success }` — frees a slot |
| `POST` | `/player/me/properties/:id/collect` | — | `{ collected, cash_balance }` — credit accrued rent |
| `GET` | `/quiz/categories` | — | Array of categories |
| `GET` | `/quiz/questions/:categoryId` | — | Array of questions with options |
| `POST` | `/quiz/attempt` | `{ question_id, selected_option_id }` | `{ is_correct, explanation }` |

### Admin (JWT required — admin token)

| Method | Route | Body | Response |
|---|---|---|---|
| `POST` | `/admin/login` | `{ username, password }` | `{ token }` |
| `GET` | `/admin/players` | — | Array of all players with stats |
| `GET` | `/admin/players/:id` | — | Single player with full detail |
| `GET` | `/admin/quiz/questions` | — | All questions with options |
| `POST` | `/admin/quiz/questions` | `{ category_id, question_type, question_text, difficulty, reward_cash, explanation, options[] }` | `{ success, question_id }` |
| `PUT` | `/admin/quiz/questions/:id` | Any question field | `{ success }` |
| `DELETE` | `/admin/quiz/questions/:id` | — | `{ success }` |

---

## 4. Unity Changes

### What to delete

- `DatabaseManager.cs` — no longer needed
- `Plugins/SQLite.cs` and `Plugins/SQLiteAsync.cs` — remove the SQLite plugin entirely

### What to add

Add a new `ApiClient.cs` to `Assets/Scripts/` that handles HTTP requests and attaches the JWT token automatically.

```csharp
using UnityEngine;
using UnityEngine.Networking;
using System.Collections;
using System.Text;

public class ApiClient : MonoBehaviour
{
    public static ApiClient Instance;

    private const string BASE_URL = "https://your-server-url.com"; // replace with actual URL
    private string _token = "";

    void Awake()
    {
        if (Instance == null) { Instance = this; DontDestroyOnLoad(gameObject); }
        else Destroy(gameObject);
    }

    public void SetToken(string token) => _token = token;

    public IEnumerator Post(string path, object body, System.Action<string> onSuccess, System.Action<string> onError = null)
    {
        string json = JsonUtility.ToJson(body);
        var req = new UnityWebRequest(BASE_URL + path, "POST");
        req.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(json));
        req.downloadHandler = new DownloadHandlerBuffer();
        req.SetRequestHeader("Content-Type", "application/json");
        if (!string.IsNullOrEmpty(_token))
            req.SetRequestHeader("Authorization", "Bearer " + _token);

        yield return req.SendWebRequest();

        if (req.result == UnityWebRequest.Result.Success)
            onSuccess?.Invoke(req.downloadHandler.text);
        else
            onError?.Invoke(req.error);
    }

    public IEnumerator Get(string path, System.Action<string> onSuccess, System.Action<string> onError = null)
    {
        var req = UnityWebRequest.Get(BASE_URL + path);
        req.SetRequestHeader("Content-Type", "application/json");
        if (!string.IsNullOrEmpty(_token))
            req.SetRequestHeader("Authorization", "Bearer " + _token);

        yield return req.SendWebRequest();

        if (req.result == UnityWebRequest.Result.Success)
            onSuccess?.Invoke(req.downloadHandler.text);
        else
            onError?.Invoke(req.error);
    }
}
```

---

### How to update your repositories

**PlayerRepository.cs** — example of login call:

```csharp
[System.Serializable]
public class LoginRequest { public string username; public string password; }

[System.Serializable]
public class LoginResponse { public string token; public PlayerData player; }

public void Login(string username, string password, System.Action<PlayerData> onSuccess)
{
    var body = new LoginRequest { username = username, password = password };
    StartCoroutine(ApiClient.Instance.Post("/auth/login", body, (json) =>
    {
        var response = JsonUtility.FromJson<LoginResponse>(json);
        ApiClient.Instance.SetToken(response.token);
        PlayerPrefs.SetString("jwt_token", response.token); // persist token
        onSuccess?.Invoke(response.player);
    }));
}
```

**PropertyRepository.cs** — example of get properties:

```csharp
public void GetAllProperties(System.Action<List<PropertyData>> onSuccess)
{
    StartCoroutine(ApiClient.Instance.Get("/properties", (json) =>
    {
        // JsonUtility doesn't handle arrays directly, wrap it
        string wrapped = "{\"items\":" + json + "}";
        var result = JsonUtility.FromJson<PropertyListWrapper>(wrapped);
        onSuccess?.Invoke(result.items);
    }));
}

[System.Serializable]
public class PropertyListWrapper { public List<PropertyData> items; }
```

**QuizRepository.cs** — example of submitting an answer:

```csharp
[System.Serializable]
public class AttemptRequest { public int question_id; public int selected_option_id; }

[System.Serializable]
public class AttemptResponse { public bool is_correct; public string explanation; }

public void SubmitAttempt(int questionId, int selectedOptionId, System.Action<AttemptResponse> onSuccess)
{
    var body = new AttemptRequest { question_id = questionId, selected_option_id = selectedOptionId };
    StartCoroutine(ApiClient.Instance.Post("/quiz/attempt", body, (json) =>
    {
        var response = JsonUtility.FromJson<AttemptResponse>(json);
        onSuccess?.Invoke(response);
    }));
}
```

### Token persistence in Unity

On app launch, check if a token is saved and load it:

```csharp
void Start()
{
    string savedToken = PlayerPrefs.GetString("jwt_token", "");
    if (!string.IsNullOrEmpty(savedToken))
    {
        ApiClient.Instance.SetToken(savedToken);
        // Go directly to game scene
    }
    else
    {
        // Show login / signup screen
    }
}
```

---

### New scene needed

Add a **LoginScene** before `MainMenu`. It shows:
- Username input
- Password input
- Login button → calls `POST /auth/login`
- Sign Up button → calls `POST /auth/signup` (also collects name and gender)

On success, save the token and load `MainMenu`.

---

## 5. Admin Dashboard

The admin dashboard is a separate web app (HTML + JavaScript or React) that calls the same Bun.js API.

### Minimum pages

| Page | What it does |
|---|---|
| Login | `POST /admin/login`, stores token in `localStorage` |
| Players | `GET /admin/players`, shows table of all players and their stats |
| Player Detail | `GET /admin/players/:id`, shows one player's full breakdown |
| Quiz Questions | `GET /admin/quiz/questions`, lists all questions with edit/delete |
| Add Question | Form that calls `POST /admin/quiz/questions` with options |

### Recommended approach for beginners

Build it as a plain HTML + JavaScript app first. No framework needed. Use `fetch()` to call the API. Each page is a separate `.html` file. Add token to every request header like this:

```javascript
const token = localStorage.getItem("admin_token");

const res = await fetch("https://your-server-url.com/admin/players", {
  headers: {
    "Authorization": `Bearer ${token}`,
    "Content-Type": "application/json"
  }
});

const players = await res.json();
```

---

## 6. Build Order

Follow this order exactly. Don't move to the next step until the current one works.

1. **Set up Supabase** — create project, run schema SQL, seed data, copy keys
2. **Scaffold Bun.js project** — folder structure, install packages, `.env`
3. **Build `/auth/signup` and `/auth/login`** — test with Postman
4. **Build `/player/me` GET and PUT** — test with Postman using the token from step 3
5. **Build `/properties` GET and `/player/me/buy` POST** — test buy flow
6. **Build `/quiz/*` routes** — test categories, questions, and attempt submission
7. **Connect Unity** — replace SQLite calls with `ApiClient.cs` HTTP calls, add LoginScene
8. **Test the full game flow** on device
9. **Build `/admin/login` and admin routes** — test with Postman
10. **Build admin dashboard** — HTML pages that call the admin API

---

## 7. Things to Keep in Mind

- **Never expose `service_role` key to Unity or the admin dashboard.** It only lives in the server `.env`.
- **JWT tokens expire.** Player tokens are set to 30 days, admin tokens to 8 hours. Handle `401` responses in Unity by redirecting to the login screen.
- **`QuizAttempt` now has `player_id`.** This is how the admin dashboard can show per-player quiz stats.
- **`ChooseHouseUI.cs` must be updated** — replace the direct SQLite call in `OnBuyClicked` with `ApiClient.Instance.Post("/player/me/buy", ...)`.
- **`player_id = 1` hardcoding is gone everywhere** — the server reads player identity from the JWT.
- **Test with Postman** before connecting Unity. It's much faster to debug API issues there first.
