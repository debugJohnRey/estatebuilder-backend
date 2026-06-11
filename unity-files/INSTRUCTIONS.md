# Unity ↔ Backend Integration — Setup Instructions

This folder contains every C# script needed to make your Unity game talk to the
Bun.js + Supabase backend instead of the on-device SQLite database. It implements
**Step 4 (Unity Changes)** of `estate_builder_backend_plan.md`.

The folder layout under `Scripts/` **mirrors where each file goes in your Unity
project** (`Assets/Scripts/...`). Copy them across keeping that structure.

---

## 0. The flow we built

```
IntroScreen (boot) ─(token saved?)──► MainMenu        (already logged in)
                   └─(no token)──────► LoginScene
LoginScene ─ Log In ──────────────► MainMenu          (returning player)
           └ Sign Up ─────────────► GenderScene ─────► MainMenu  (new player; account
                                                                   created here)
MainMenu ─ Play ──────────────────► GameScene
```

- **Username = the player's name.** There is no separate name field.
- A player **stays logged in across app restarts** (the JWT is saved in
  `PlayerPrefs`). They land directly on MainMenu until the token expires (30 days)
  or a request returns `401`, which bounces them back to LoginScene.

Two decisions taken as documented defaults (tell me if you want them changed):
- **Quiz stays offline.** The in-game ABM Academy quiz is ScriptableObject-driven
  and untouched. The backend `/quiz/*` routes are left for the admin dashboard.
- **Selling** uses a new `POST /player/me/sell` route — **you must add it to the
  backend** (code in §6 below). It was missing from the original plan.

---

## 1. Remove SQLite (delete these)

In your Unity project, delete:

| File | Why |
|---|---|
| `Assets/Scripts/Database/DatabaseManager.cs` | No local DB anymore |
| `Assets/Scripts/Database/QuizRepository.cs` | SQLite-only; quiz stays offline & ScriptableObject-based |
| `Assets/Plugins/SQLite.cs` | Remove the SQLite plugin |
| `Assets/Plugins/SQLiteAsync.cs` | Remove the SQLite plugin |

Also delete the matching `.meta` files (Unity regenerates them; deleting the
`.cs` in the Editor removes the `.meta` for you).

In the **Hierarchy**: find the GameObject that hosts the `DatabaseManager`
component (in your boot/Intro scene and/or GameScene) and remove that component
or GameObject.

> `Assets/Scripts/Models/QuizQuestionData.cs`, `QuizOptionData.cs` and
> `PlayerPropertyData.cs` become unused but are harmless plain classes — you can
> leave or delete them. They are **not** referenced by anything we ship.

---

## 2. Add / replace scripts

Copy from this folder into your project. **Replace** means overwrite the existing
file; **New** means it didn't exist before.

| This folder → | Goes to `Assets/...` | New / Replace |
|---|---|---|
| `Scripts/Api/ApiClient.cs` | `Scripts/Api/ApiClient.cs` | **New** |
| `Scripts/Api/GameSession.cs` | `Scripts/Api/GameSession.cs` | **New** |
| `Scripts/Models/ApiDTOs.cs` | `Scripts/Models/ApiDTOs.cs` | **New** |
| `Scripts/Models/PlayerData.cs` | `Scripts/Models/PlayerData.cs` | **Replace** (now public fields) |
| `Scripts/Models/PropertyData.cs` | `Scripts/Models/PropertyData.cs` | **Replace** (now public fields) |
| `Scripts/Database/AuthRepository.cs` | `Scripts/Database/AuthRepository.cs` | **New** |
| `Scripts/Database/PlayerRepository.cs` | `Scripts/Database/PlayerRepository.cs` | **Replace** (HTTP) |
| `Scripts/Database/PropertyRepository.cs` | `Scripts/Database/PropertyRepository.cs` | **Replace** (HTTP) |
| `Scripts/PlayerManager.cs` | `Scripts/PlayerManager.cs` | **Replace** |
| `Scripts/UI/Properties/ChooseHouseUI.cs` | `Scripts/UI/Properties/ChooseHouseUI.cs` | **Replace** |
| `Scripts/HouseInteractionUI.cs` | `Scripts/HouseInteractionUI.cs` | **Replace** |
| `Scripts/UI/Auth/LoginUI.cs` | `Scripts/UI/Auth/LoginUI.cs` | **New** |
| `Scripts/Player/CharacterSelector.cs` | `Scripts/Player/CharacterSelector.cs` | **Replace** (class still `CharacterSelect`) |
| `Scripts/UI/IntroScreenLoader.cs` | `Scripts/UI/IntroScreenLoader.cs` | **Replace** |
| `Scripts/UI/Menu/MainMenuController.cs` | `Scripts/UI/Menu/MainMenuController.cs` | **Replace** |

**Untouched (no changes needed):** `HUD.cs`, `PropertyCard.cs`, `TerrainPlacer.cs`,
`HouseTrigger.cs`, `PlotTrigger.cs`, `BuyPlotButtonBridge.cs`, `CharacterSpawner.cs`,
`PlayerHUD.cs`, all camera/quest/quiz/NPC/audio scripts. They keep working because
we preserved class names, the `OnCashChanged` event, and the
`PlayerPrefs` keys `PlayerName` / `PlayerGender`.

---

## 3. One-time scene/object setup

### 3a. ApiClient (do this first)
1. Open your **first scene** — `IntroScreen` (it has `IntroScreenLoader`).
2. Create an empty GameObject, name it `ApiClient`, add the **ApiClient** component.
3. In the Inspector set **Base Url** to your deployed server (no trailing slash),
   e.g. `https://your-app.fly.dev`. For local testing on an Android device use your
   PC's LAN IP, e.g. `http://192.168.1.20:3000` (see §7 about cleartext HTTP).
4. It uses `DontDestroyOnLoad`, so it persists into every scene. Always start play
   from this scene (or temporarily drop an ApiClient into a scene you're testing
   in isolation).

### 3b. LoginScene (new)
1. Create a new scene `LoginScene`.
2. Add a Canvas with: a username `TMP_InputField`, a password `TMP_InputField`
   (set its **Content Type** to *Password*), a **Log In** button, a **Sign Up**
   button, and optionally an error `TMP_Text` + a "loading" GameObject.
3. Add an empty GameObject with the **LoginUI** component and drag those references
   in. Confirm the **Gender Scene** / **Main Menu Scene** name fields match your
   scene names (defaults: `GenderMenu`, `MainMenu`).

### 3c. GenderScene (your existing `GenderMenu`)
- The `CharacterSelect` script is already on this scene's controller. Because we
  kept the class name and serialized fields (gender buttons, outlines, confirm
  button, tint colours), **your existing wiring stays intact.**
- The old **name input field is no longer used** — you can remove it from the UI
  or just leave it; it's ignored.
- Optionally wire the new **Loading Indicator** / **Error Text** fields, and check
  **Next Scene** = `MainMenu`.

### 3d. Build Settings
`File ▸ Build Settings ▸ Scenes In Build`, in this order:

```
0  IntroScreen (boot)
1  LoginScene
2  GenderMenu
3  MainMenu
4  GameScene
5  QuizScene
```

---

## 4. How the pieces talk (quick reference)

- **`ApiClient`** — generic `Get/Post/Put/Delete(path, body, onSuccess, onError)`.
  Adds `Authorization: Bearer <token>`, persists the token, and on `401` clears it
  and loads `LoginScene`.
- **Repositories** (`AuthRepository`, `PlayerRepository`, `PropertyRepository`) —
  build requests, parse JSON, hand you typed objects via callbacks. They are
  `new`'d on demand (`new PropertyRepository().GetAllProperties(...)`).
- **`GameSession`** — static holder for the current `PlayerData` and the pending
  signup credentials; also the gender case converter and the `PlayerPrefs` writer.
- **`PlayerManager`** — caches cash + game day in memory, fires `OnCashChanged`.
  `HUD` is unchanged.

> **Sync → async:** the old repositories returned values directly
> (`var list = repo.GetAllProperties();`). HTTP can't do that — everything now
> returns through an `onSuccess` callback. That's why `ChooseHouseUI`,
> `HouseInteractionUI` and `PlayerManager` were rewritten.

---

## 5. Configure the server URL

Set it in the **Inspector** on the ApiClient object (Base Url). If you'd rather
hard-code a default, edit `ApiClient.cs`:

```csharp
public string baseUrl = "https://your-server-url.com";
```

---

## 6. Backend change you must make — the sell route

Selling isn't in the original plan's API. Add this to the backend so
`HouseInteractionUI` works.

**`src/routes/properties.ts`** — append:

```typescript
export async function sellProperty(req: Request): Promise<Response> {
  const auth = authPlayer(req);
  if (auth instanceof Response) return auth;

  const { player_property_id, sale_price } = await req.json();

  // Verify the property belongs to this player
  const { data: pp } = await supabase
    .from("PlayerProperty")
    .select("player_property_id, player_id")
    .eq("player_property_id", player_property_id)
    .single();

  if (!pp || pp.player_id !== auth.player_id)
    return Response.json({ error: "Property not found" }, { status: 404 });

  const { data: player } = await supabase
    .from("Player")
    .select("cash_balance, game_day")
    .eq("player_id", auth.player_id)
    .single();

  // Credit the sale price
  await supabase
    .from("Player")
    .update({ cash_balance: Number(player.cash_balance) + Number(sale_price) })
    .eq("player_id", auth.player_id);

  // Log the transaction BEFORE deleting (FK is ON DELETE SET NULL)
  await supabase.from("Transaction").insert({
    player_property_id,
    type: "sell",
    amount: sale_price,
    game_day: player.game_day,
  });

  // Remove the owned property
  await supabase.from("PlayerProperty").delete().eq("player_property_id", player_property_id);

  return Response.json({ success: true });
}
```

**`src/index.ts`** — import it and add the route next to the buy route:

```typescript
import { getProperties, buyProperty, sellProperty } from "./routes/properties";
// ...
if (method === "POST" && path === "/player/me/sell") return sellProperty(req);
```

---

## 7. Gotchas & troubleshooting

- **JsonUtility needs public fields, not properties.** That's why `PlayerData` /
  `PropertyData` were converted. Don't switch them back to `{ get; set; }`.
- **Android cleartext HTTP.** Plain `http://` (e.g. a LAN dev server) is blocked on
  modern Android. Use `https://` in production. For local testing, in
  `Project Settings ▸ Player ▸ Android ▸ Other Settings`, set
  **Internet Access = Require** and allow cleartext (custom manifest with
  `android:usesCleartextTraffic="true"`), or just test against the HTTPS deploy.
- **Cash shows as 0 / properties don't load.** If Supabase returns `NUMERIC`
  columns as JSON *strings* instead of numbers, `JsonUtility` can't read them into
  `double`. Fix on the server by casting (e.g. select `cash_balance::float8`) so
  the JSON contains real numbers, or returning numeric fields already coerced.
- **Gender mismatch.** Backend stores lowercase `male`/`female`; Unity expects
  `Male`/`Female`. `GameSession.ToApiGender` / `ToDisplayGender` handle the
  conversion — use them if you add more gender code.
- **Starting play from a scene other than IntroScreen** → `ApiClient.Instance` is
  null. Start from `IntroScreen`, or temporarily add an ApiClient to that scene.
- **`401` mid-game** → the player is auto-returned to `LoginScene` and the token
  is cleared. This is the expired-token path; it's expected behaviour.
- **Test the API in Postman first** (signup → login → use the token) before
  blaming Unity. It's much faster to isolate server issues there.
```
