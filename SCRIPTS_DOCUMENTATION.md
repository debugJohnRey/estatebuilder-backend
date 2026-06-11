# Estate Builder — Scripts Documentation (with Full Source)

> Context reference for AI coding agents. Describes **and embeds the full source of** every **first-party** C# script in this Unity project, grouped by system.
>
> **Scope:** Only project scripts under `Assets/Scripts/` (plus two loose files in `Assets/`) are included. Third-party code is intentionally **excluded**:
> - `Assets/TextMesh Pro/**` — TextMeshPro examples (Unity package).
> - `Assets/Packages/ai.meshy/**` — Meshy AI editor plugin.
> - `Assets/Plugins/SQLite.cs`, `Assets/Plugins/SQLiteAsync.cs` — the [sqlite-net](https://github.com/praeclarum/sqlite-net) single-file ORM used for all persistence.
>
> ⚠️ This file embeds source as of the last update. If you edit a `.cs` file, the snippet here can go stale — treat the actual `.cs` file as the source of truth.

---

## 1. Project Overview

**Estate Builder** is an offline 3D mobile real-estate simulator built in Unity (URP). The player walks a character around a 3D world, buys empty plots, places houses on them, sells them for cash, and completes an educational quest line ("ABM Academy") by talking to NPCs and answering subject quizzes.

Two loosely-coupled gameplay domains:

1. **Real-estate / economy** — SQLite-backed. Namespaces `EstateBuilder.Models` and `EstateBuilder.Database`.
2. **ABM Academy quest system** — In-memory + ScriptableObject driven. Talk to *Mr. Ledger*, unlock 6 *specialist* NPCs, take a quiz per subject, earn coins.

Plus a shared layer of **player/camera/UI/audio** infrastructure.

### Scenes (referenced by name in code)
| Scene | Loaded from |
|-------|-------------|
| Intro/loading | `IntroScreenLoader` → `"MainMenu"` |
| `MainMenu` | `MainMenuController` → `"GenderMenu"` |
| `GenderMenu` | `CharacterSelect` → `"GameScene"` |
| `GameScene` | `CharacterSelect`, `QuizSceneLoader.ReturnToGame()` |
| `QuizScene` | `QuizSceneLoader.LoadQuiz()` |

> ⚠️ Scene-name strings are hard-coded in `QuizSceneLoader`, `MainMenuController`, `CharacterSelect`, and `IntroScreenLoader`.

### Cross-cutting patterns
- **Singletons via `static Instance`**: `DatabaseManager`, `PlayerManager`, `AudioManager`, `DialogManager`, `TerrainPlacer`, `HouseInteractionUI`, `QuestManager`, `QuizManager`, `MinimapPinManager`.
- **`player_id = 1`** is hard-coded throughout the economy code.
- **`PlayerPrefs`** keys: `PlayerName`, `PlayerGender`, `POVMode`, `MusicVolume`, `SFXVolume`.
- **Player tag resolution**: `CharacterSpawner` tags the active character `"Player"` at runtime; others find it via `GameObject.FindWithTag("Player")`.

---

## 2. Data Layer — `EstateBuilder.Database` & `EstateBuilder.Models`

### `Assets/Scripts/Database/DatabaseManager.cs`
Single entry point to SQLite. `MonoBehaviour` singleton (`DontDestroyOnLoad`). On `Awake` opens (or recreates) `realestate.db`, creates tables, runs `PRAGMA user_version` migrations, seeds data. **⚠️ `File.Delete(dbPath)` runs every launch — the DB is wiped/reseeded each run.** `GetDB()` returns the raw `SQLiteConnection`.

```csharp
using System.IO;
using SQLite;
using UnityEngine;

namespace EstateBuilder.Database
{
    public class DatabaseManager : MonoBehaviour
    {
        public static DatabaseManager Instance { get; private set; }

        private SQLiteConnection db;

        void Awake()
        {
            if (Instance != null && Instance != this)
            {
                Destroy(gameObject);
                return;
            }

            Instance = this;
            DontDestroyOnLoad(gameObject);
            InitDatabase();
        }

        void InitDatabase()
        {
            string dbPath = Path.Combine(Application.persistentDataPath, "realestate.db");

            File.Delete(dbPath);
            db = new SQLiteConnection(dbPath);
            Debug.Log($"[DB] Opened SQLite database at {dbPath}");

            CreateTables();
            RunMigrations();
            SeedDataIfEmpty();
        }

        void CreateTables()
        {
            db.Execute(@"
                CREATE TABLE IF NOT EXISTS Player (
                    player_id     INTEGER PRIMARY KEY AUTOINCREMENT,
                    name          TEXT,
                    gender        TEXT,
                    cash_balance  REAL DEFAULT 200000,
                    net_worth     REAL DEFAULT 0,
                    game_day      INTEGER DEFAULT 1,
                    created_at    TEXT,
                    last_saved_at TEXT
                )");

            db.Execute(@"
                CREATE TABLE IF NOT EXISTS Property (
                    property_id    INTEGER PRIMARY KEY AUTOINCREMENT,
                    name           TEXT,
                    description    TEXT,
                    type           TEXT,
                    base_price     REAL,
                    zone           TEXT,
                    is_developable INTEGER DEFAULT 0,
                    asset_ref      TEXT,
                    image_ref      TEXT
                )");

            db.Execute(@"
                CREATE TABLE IF NOT EXISTS PlayerProperty (
                    player_property_id INTEGER PRIMARY KEY AUTOINCREMENT,
                    player_id          INTEGER,
                    property_id        INTEGER,
                    purchase_price     REAL,
                    current_value      REAL,
                    status             TEXT DEFAULT 'owned',
                    game_day_purchased INTEGER,
                    FOREIGN KEY(player_id)   REFERENCES Player(player_id),
                    FOREIGN KEY(property_id) REFERENCES Property(property_id)
                )");

            db.Execute(@"
                CREATE TABLE IF NOT EXISTS Upgrade (
                    upgrade_id     INTEGER PRIMARY KEY AUTOINCREMENT,
                    name           TEXT,
                    cost           REAL,
                    value_increase REAL,
                    duration_days  INTEGER
                )");

            db.Execute(@"
                CREATE TABLE IF NOT EXISTS PlayerPropertyUpgrade (
                    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
                    player_property_id INTEGER,
                    upgrade_id         INTEGER,
                    applied_day        INTEGER,
                    complete_day       INTEGER,
                    is_complete        INTEGER DEFAULT 0,
                    FOREIGN KEY(player_property_id) REFERENCES PlayerProperty(player_property_id),
                    FOREIGN KEY(upgrade_id)         REFERENCES Upgrade(upgrade_id)
                )");

            db.Execute(@"
                CREATE TABLE IF NOT EXISTS RentContract (
                    rent_id            INTEGER PRIMARY KEY AUTOINCREMENT,
                    player_property_id INTEGER,
                    monthly_rent       REAL,
                    start_day          INTEGER,
                    end_day            INTEGER,
                    is_active          INTEGER DEFAULT 1,
                    FOREIGN KEY(player_property_id) REFERENCES PlayerProperty(player_property_id)
                )");

            db.Execute(@"
                CREATE TABLE IF NOT EXISTS [Transaction] (
                    transaction_id     INTEGER PRIMARY KEY AUTOINCREMENT,
                    player_property_id INTEGER,
                    type               TEXT,
                    amount             REAL,
                    game_day           INTEGER,
                    FOREIGN KEY(player_property_id) REFERENCES PlayerProperty(player_property_id)
                )");

            db.Execute(@"
                CREATE TABLE IF NOT EXISTS Development (
                    development_id     INTEGER PRIMARY KEY AUTOINCREMENT,
                    player_property_id INTEGER,
                    total_cost         REAL,
                    complete_day       INTEGER,
                    status             TEXT DEFAULT 'in_progress',
                    result_property_id INTEGER,
                    FOREIGN KEY(player_property_id)  REFERENCES PlayerProperty(player_property_id),
                    FOREIGN KEY(result_property_id)  REFERENCES Property(property_id)
                )");

            db.Execute(@"
                CREATE TABLE IF NOT EXISTS QuizCategory (
                    category_id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name        TEXT
                )");

            db.Execute(@"
                CREATE TABLE IF NOT EXISTS QuizQuestion (
                    question_id        INTEGER PRIMARY KEY AUTOINCREMENT,
                    category_id        INTEGER,
                    question_type      TEXT,
                    question_text      TEXT,
                    difficulty         TEXT,
                    reward_cash        REAL DEFAULT 0,
                    reward_property_id INTEGER,
                    explanation        TEXT,
                    FOREIGN KEY(category_id)        REFERENCES QuizCategory(category_id),
                    FOREIGN KEY(reward_property_id) REFERENCES Property(property_id)
                )");

            db.Execute(@"
                CREATE TABLE IF NOT EXISTS QuizOption (
                    option_id   INTEGER PRIMARY KEY AUTOINCREMENT,
                    question_id INTEGER,
                    option_text TEXT,
                    is_correct  INTEGER DEFAULT 0,
                    FOREIGN KEY(question_id) REFERENCES QuizQuestion(question_id)
                )");

            db.Execute(@"
                CREATE TABLE IF NOT EXISTS QuizAttempt (
                    attempt_id         INTEGER PRIMARY KEY AUTOINCREMENT,
                    question_id        INTEGER,
                    selected_option_id INTEGER,
                    is_correct         INTEGER,
                    reward_given       INTEGER DEFAULT 0,
                    game_day           INTEGER,
                    FOREIGN KEY(question_id)        REFERENCES QuizQuestion(question_id),
                    FOREIGN KEY(selected_option_id) REFERENCES QuizOption(option_id)
                )");
        }

        void RunMigrations()
        {
            int dbVersion = db.ExecuteScalar<int>("PRAGMA user_version");

            // v2: add a short description to each property
            if (dbVersion < 2)
            {
                if (!ColumnExists("Property", "description"))
                    db.Execute("ALTER TABLE Property ADD COLUMN description TEXT");

                db.Execute("PRAGMA user_version = 2");
            }

            // v3: add a 2D image reference to each property
            if (dbVersion < 3)
            {
                if (!ColumnExists("Property", "image_ref"))
                    db.Execute("ALTER TABLE Property ADD COLUMN image_ref TEXT");

                db.Execute("PRAGMA user_version = 3");
            }

            // v4: add plot_id to PlayerProperty
            if (dbVersion < 4)
            {
                db.Execute("ALTER TABLE PlayerProperty ADD COLUMN plot_id INTEGER");
                db.Execute("PRAGMA user_version = 4");
            }
        }

        bool ColumnExists(string table, string column)
        {
            var columns = db.Query<TableColumn>($"PRAGMA table_info({table})");
            return columns.Exists(c => c.name == column);
        }

        // Minimal row shape for reading PRAGMA table_info results.
        private class TableColumn
        {
            public string name { get; set; }
        }

        void SeedDataIfEmpty()
        {
            // 1. Seed Player exactly as ID 1
            int playerCount = db.ExecuteScalar<int>("SELECT COUNT(*) FROM Player");
            if (playerCount == 0)
            {
                db.Execute("INSERT INTO Player (player_id, name, gender, cash_balance, net_worth, game_day) VALUES (1, 'John', 'Male', 100000.0, 0, 1)");
            }

            // 2. Seed Properties
            int propCount = db.ExecuteScalar<int>("SELECT COUNT(*) FROM Property");
            if (propCount > 0) return;

            db.Execute(
                "INSERT INTO Property (name, description, type, base_price, zone, is_developable, asset_ref, image_ref) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                "Tiny House",
                "A tiny, bare-bones house tucked in a busy urban street. Small space, big opportunity.",
                "single_family", 50000.0, "urban", 0,
                "Prefabs/Properties/TinyHouse", "Sprites/Properties/tiny_house");

            db.Execute(
                "INSERT INTO Property (name, description, type, base_price, zone, is_developable, asset_ref, image_ref) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                "Basic Family Home",
                "A simple three-bedroom house in a quiet city neighborhood. Reliable and low maintenance.",
                "single_family", 190000.0, "urban", 0,
                "Prefabs/Properties/BasicFamily", "Sprites/Properties/basic_family");

            db.Execute(
                "INSERT INTO Property (name, description, type, base_price, zone, is_developable, asset_ref, image_ref) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                "Modern City Home",
                "A newly built modern home with clean architecture and quality finishes.",
                "single_family", 480000.0, "urban", 0,
                "Prefabs/Properties/ModernHome", "Sprites/Properties/modern_home");
        }   

        public SQLiteConnection GetDB() => db;

        void OnApplicationQuit()
        {
            db?.Close();
            db = null;
        }

        void OnDestroy()
        {
            if (Instance == this)
            {
                db?.Close();
                db = null;
            }
        }
    }
}
```

> Authoritative schema spec also lives at `Assets/real_estate_simulator_db.md`.

### Models — `Assets/Scripts/Models/*.cs`
Plain POCOs mapping 1:1 to DB rows (sqlite-net maps by property name). No logic.

`Assets/Scripts/Models/PlayerData.cs`:
```csharp
namespace EstateBuilder.Models
{
    public class PlayerData
    {
        public int    player_id     { get; set; }
        public string name          { get; set; }
        public string gender        { get; set; }
        public double cash_balance  { get; set; }
        public double net_worth     { get; set; }
        public int    game_day      { get; set; }
        public string created_at    { get; set; }
        public string last_saved_at { get; set; }
    }
}
```

`Assets/Scripts/Models/PropertyData.cs` (catalog/template of a buyable property; `asset_ref` = prefab path under `Resources/`, `image_ref` = sprite path):
```csharp
namespace EstateBuilder.Models
{
    public class PropertyData
    {
        public int    property_id    { get; set; }
        public string name           { get; set; }
        public string description    { get; set; }
        public string type           { get; set; }
        public double base_price     { get; set; }
        public string zone           { get; set; }
        public int    is_developable { get; set; }
        public string asset_ref      { get; set; }
        public string image_ref      { get; set; }
    }
}
```

`Assets/Scripts/Models/PlayerPropertyData.cs` (an *owned* instance):
```csharp
namespace EstateBuilder.Models
{
    public class PlayerPropertyData
    {
        public int    player_property_id  { get; set; }
        public int    player_id           { get; set; }
        public int    property_id         { get; set; }
        public double purchase_price      { get; set; }
        public double current_value       { get; set; }
        public string status              { get; set; }
        public int    game_day_purchased  { get; set; }
        public int    plot_id             { get; set; }
    }
}
```

`Assets/Scripts/Models/QuizQuestionData.cs` (DB-backed quiz question — note the *live* quest quizzes use the `QuizData` ScriptableObject instead, see §5):
```csharp
namespace EstateBuilder.Models
{
    public class QuizQuestionData
    {
        public int    question_id        { get; set; }
        public int    category_id        { get; set; }
        public string question_type      { get; set; }
        public string question_text      { get; set; }
        public string difficulty         { get; set; }
        public double reward_cash        { get; set; }
        public int    reward_property_id { get; set; }
        public string explanation        { get; set; }
    }
}
```

`Assets/Scripts/Models/QuizOptionData.cs`:
```csharp
namespace EstateBuilder.Models
{
    public class QuizOptionData
    {
        public int    option_id   { get; set; }
        public int    question_id { get; set; }
        public string option_text { get; set; }
        public int    is_correct  { get; set; }
    }
}
```

### Repositories — `Assets/Scripts/Database/*.cs`
Thin data-access objects; each grabs `DatabaseManager.Instance.GetDB()` in its constructor and is `new`'d on demand (not singletons).

`Assets/Scripts/Database/PlayerRepository.cs`:
```csharp
using System;
using System.Collections.Generic;
using EstateBuilder.Models;
using SQLite;

namespace EstateBuilder.Database
{
    public class PlayerRepository
    {
        private readonly SQLiteConnection db;

        public PlayerRepository()
        {
            db = DatabaseManager.Instance.GetDB();
        }

        public void CreatePlayer(string name, string gender)
        {
            string now = DateTime.UtcNow.ToString("o");
            db.Execute(
                "INSERT INTO Player (name, gender, cash_balance, net_worth, game_day, created_at, last_saved_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                name, gender, 10000.0, 0.0, 1, now, now);
        }

        public PlayerData GetPlayer()
        {
            List<PlayerData> rows = db.Query<PlayerData>("SELECT * FROM Player LIMIT 1");
            return rows.Count > 0 ? rows[0] : null;
        }

        public void UpdateCash(int playerId, double newBalance)
        {
            db.Execute(
                "UPDATE Player SET cash_balance = ?, last_saved_at = ? WHERE player_id = ?",
                newBalance, DateTime.UtcNow.ToString("o"), playerId);
        }

        public void UpdateNetWorth(int playerId, double newNetWorth)
        {
            db.Execute(
                "UPDATE Player SET net_worth = ? WHERE player_id = ?",
                newNetWorth, playerId);
        }

        public void AdvanceDay(int playerId)
        {
            db.Execute(
                "UPDATE Player SET game_day = game_day + 1 WHERE player_id = ?",
                playerId);
        }
    }
}
```

`Assets/Scripts/Database/PropertyRepository.cs` — `BuyProperty` checks balance, deducts cash, inserts `PlayerProperty` + `Transaction`, returns new id or `0`. `SellProperty` credits cash, logs, deletes the row:
```csharp
using System.Collections.Generic;
using EstateBuilder.Models;
using SQLite;

namespace EstateBuilder.Database
{
    public class PropertyRepository
    {
        private readonly SQLiteConnection db;

        public PropertyRepository()
        {
            db = DatabaseManager.Instance.GetDB();
        }

        public List<PropertyData> GetAllProperties()
        {
            return db.Query<PropertyData>("SELECT * FROM Property");
        }

        public PropertyData GetProperty(int propertyId)
        {
            List<PropertyData> rows = db.Query<PropertyData>(
                "SELECT * FROM Property WHERE property_id = ?", propertyId);
            return rows.Count > 0 ? rows[0] : null;
        }

        public List<PlayerPropertyData> GetOwnedProperties(int playerId)
        {
            return db.Query<PlayerPropertyData>(
                "SELECT * FROM PlayerProperty WHERE player_id = ?", playerId);
        }

       public int BuyProperty(int playerId, int propertyId, double price, int currentDay)
        {
            var player = db.Query<PlayerData>("SELECT * FROM Player WHERE player_id = ?", playerId)[0];

            if (player.cash_balance < price) return 0; // 0 means fail

            db.Execute("UPDATE Player SET cash_balance = cash_balance - ? WHERE player_id = ?", price, playerId);

            db.Execute("INSERT INTO PlayerProperty (player_id, property_id, purchase_price, current_value, status, game_day_purchased) VALUES (?, ?, ?, ?, 'owned', ?)",
                playerId, propertyId, price, price, currentDay);

            // Get the ID of the house we just bought
            int newPlayerPropertyId = db.ExecuteScalar<int>("SELECT last_insert_rowid()");

            db.Execute("INSERT INTO [Transaction] (player_property_id, type, amount, game_day) VALUES (?, 'buy', ?, ?)",
                newPlayerPropertyId, price, currentDay);

            return newPlayerPropertyId;
        }

        public void SetRented(int playerPropertyId, double monthlyRent, int startDay, int endDay)
        {
            db.Execute(
                "UPDATE PlayerProperty SET status = 'rented' WHERE player_property_id = ?",
                playerPropertyId);

            db.Execute(
                "INSERT INTO RentContract (player_property_id, monthly_rent, start_day, end_day, is_active) VALUES (?, ?, ?, ?, 1)",
                playerPropertyId, monthlyRent, startDay, endDay);
        }

        public bool SellProperty(int playerId, int playerPropertyId, double salePrice, int currentDay)
        {
            db.Execute(
                "UPDATE Player SET cash_balance = cash_balance + ? WHERE player_id = ?",
                salePrice, playerId);

            db.Execute(
                "INSERT INTO [Transaction] (player_property_id, type, amount, game_day) VALUES (?, 'sell', ?, ?)",
                playerPropertyId, salePrice, currentDay);

            db.Execute(
                "DELETE FROM PlayerProperty WHERE player_property_id = ?",
                playerPropertyId);

            return true;
        }
    }
}
```

`Assets/Scripts/Database/QuizRepository.cs` — DB-driven quiz alternative (not used by the live quest flow). `RecordAttempt` writes a `QuizAttempt` and, if correct + `reward_cash`, credits the player:
```csharp
using System.Collections.Generic;
using EstateBuilder.Models;
using SQLite;

namespace EstateBuilder.Database
{
    public class QuizRepository
    {
        private readonly SQLiteConnection db;

        public QuizRepository()
        {
            db = DatabaseManager.Instance.GetDB();
        }

        public List<QuizQuestionData> GetQuestionsByCategory(int categoryId)
        {
            return db.Query<QuizQuestionData>(
                "SELECT * FROM QuizQuestion WHERE category_id = ?", categoryId);
        }

        public List<QuizOptionData> GetOptions(int questionId)
        {
            return db.Query<QuizOptionData>(
                "SELECT * FROM QuizOption WHERE question_id = ?", questionId);
        }

        public bool RecordAttempt(int playerId, int questionId, int selectedOptionId, int currentDay)
        {
            List<QuizOptionData> opts = db.Query<QuizOptionData>(
                "SELECT * FROM QuizOption WHERE option_id = ?", selectedOptionId);
            if (opts.Count == 0) return false;

            bool correct = opts[0].is_correct == 1;

            db.Execute(
                "INSERT INTO QuizAttempt (question_id, selected_option_id, is_correct, reward_given, game_day) VALUES (?, ?, ?, 0, ?)",
                questionId, selectedOptionId, correct ? 1 : 0, currentDay);

            int attemptId = db.ExecuteScalar<int>("SELECT last_insert_rowid()");

            if (!correct) return false;

            List<QuizQuestionData> questions = db.Query<QuizQuestionData>(
                "SELECT * FROM QuizQuestion WHERE question_id = ?", questionId);
            if (questions.Count == 0) return true;

            QuizQuestionData q = questions[0];

            if (q.reward_cash > 0)
            {
                db.Execute(
                    "UPDATE Player SET cash_balance = cash_balance + ? WHERE player_id = ?",
                    q.reward_cash, playerId);

                db.Execute(
                    "INSERT INTO [Transaction] (player_property_id, type, amount, game_day) VALUES (NULL, 'quiz_reward', ?, ?)",
                    q.reward_cash, currentDay);
            }

            db.Execute(
                "UPDATE QuizAttempt SET reward_given = 1 WHERE attempt_id = ?", attemptId);

            return true;
        }
    }
}
```

---

## 3. Economy / Property Gameplay

### `Assets/Scripts/PlayerManager.cs`
Singleton bridge between DB and money UI. `RefreshCash()` queries `cash_balance` for player 1 and fires `OnCashChanged`. Call after any cash mutation.
```csharp
using UnityEngine;
using System;
using EstateBuilder.Database;

public class PlayerManager : MonoBehaviour
{
    public static PlayerManager Instance;
    
    // UI elements will listen to this event
    public Action<double> OnCashChanged;

    void Awake()
    {
        if (Instance == null) Instance = this;
        else Destroy(gameObject);
    }

    void Start()
    {
        RefreshCash();
    }

    // Call this whenever money is spent or earned
    public void RefreshCash()
    {
        int playerId = 1;
        double currentCash = DatabaseManager.Instance.GetDB()
            .ExecuteScalar<double>("SELECT cash_balance FROM Player WHERE player_id = ?", playerId);
            
        OnCashChanged?.Invoke(currentCash);
    }
}
```

### `Assets/Scripts/HUD.cs`
Subscribes to `PlayerManager.OnCashChanged`, writes `₱{n:N0}` into a TMP label.
```csharp
using UnityEngine;
using TMPro;

public class HUD : MonoBehaviour
{
    public TextMeshProUGUI moneyText;

    void Start()
    {
        // Subscribe to the event after all objects are ready
        PlayerManager.Instance.OnCashChanged += UpdateMoneyDisplay;
        PlayerManager.Instance.RefreshCash();
    }

    void OnDestroy()
    {
        // Unsubscribe to prevent memory leaks
        if (PlayerManager.Instance != null)
            PlayerManager.Instance.OnCashChanged -= UpdateMoneyDisplay;
    }

    void UpdateMoneyDisplay(double newBalance)
    {
        moneyText.text = $"₱{newBalance:N0}";
    }
}
```

### `Assets/Scripts/UI/PlotTrigger.cs`
On a buildable plot's trigger. `static ActivePlot` = plot the player stands on. On enter shows buy button + enables highlight mesh; on exit reverses.
```csharp
using UnityEngine;

public class PlotTrigger : MonoBehaviour
{
    [Tooltip("Drag the UI Buy Button here")]
    public GameObject buyButton;

    [Tooltip("The exact point where the house will spawn")]
    public Transform spawnPoint;

    [Tooltip("Drag the object with the Mesh Renderer here")]
    public MeshRenderer meshRenderer;

    // Stores the current plot so ChooseHouseUI can access it later
    public static PlotTrigger ActivePlot { get; private set; }

    void Start()
    {
        buyButton.SetActive(false);

        // Start with the mesh hidden
        if (meshRenderer != null) meshRenderer.enabled = false;
    }

    void OnTriggerEnter(Collider other)
    {
        if (other.CompareTag("Player"))
        {
            ActivePlot = this;
            buyButton.SetActive(true);

            // Turn on the Mesh Renderer
            if (meshRenderer != null) meshRenderer.enabled = true;
        }
    }

    void OnTriggerExit(Collider other)
    {
        if (other.CompareTag("Player"))
        {
            if (ActivePlot == this) ActivePlot = null;
            buyButton.SetActive(false);

            // Turn off the Mesh Renderer
            if (meshRenderer != null) meshRenderer.enabled = false;
        }
    }
}
```

### `Assets/Scripts/ButPlotButtonBridge.cs` → class `BuyPlotButtonBridge`
> ⚠️ Filename misspelled and doesn't match the class name; should be `BuyPlotButtonBridge.cs`.

Wired to the "Buy Plot" button; opens `ChooseHouseUI` at the active plot's spawn point.
```csharp
using UnityEngine;

public class BuyPlotButtonBridge : MonoBehaviour
{
    public ChooseHouseUI chooseHouseUI;

    public void OnBuyPlotClicked()
    {
        if (PlotTrigger.ActivePlot != null)
        {
            chooseHouseUI.OpenPanel(PlotTrigger.ActivePlot.spawnPoint);
        }
    }
}
```

### `Assets/Scripts/UI/Properties/ChooseHouseUI.cs`
The property store panel. Loads cards from `PropertyRepository.GetAllProperties()`; on buy success places the house, refreshes cash, hides/deactivates the plot.
```csharp
using UnityEngine;
using UnityEngine.UI;
using System.Collections.Generic;
using EstateBuilder.Models;
using EstateBuilder.Database;

public class ChooseHouseUI : MonoBehaviour
{
    public GameObject cardPrefab;
    public Transform  content;
    public Button     closeBtn;
    public GameObject notEnoughCashPanel;

    private bool isReady = false;
    private Transform currentPlot; 

    void Start()
    {
        closeBtn.onClick.AddListener(ClosePanel);
        isReady = true;
        gameObject.SetActive(false);
    }

    void OnEnable()
    {
        if (!isReady) return;
        LoadProperties();
    }

    public void OpenPanel(Transform plotTransform)
    {
        currentPlot = plotTransform;
        gameObject.SetActive(true);
    }

    public void ClosePanel()
    {
        gameObject.SetActive(false);
    }

    void LoadProperties()
    {
        foreach (Transform child in content)
            Destroy(child.gameObject);

        List<PropertyData> properties = new PropertyRepository().GetAllProperties();

        foreach (PropertyData property in properties)
        {
            GameObject card = Instantiate(cardPrefab, content);
            card.GetComponent<PropertyCard>().Setup(property, OnBuyClicked);
        }
    }

   void OnBuyClicked(PropertyData property)
    {
        int playerId = 1;
        int currentDay = DatabaseManager.Instance.GetDB()
                        .ExecuteScalar<int>("SELECT game_day FROM Player WHERE player_id = 1");

        // Capture the integer instead of bool
        int newPropertyId = new PropertyRepository()
            .BuyProperty(playerId, property.property_id, property.base_price, currentDay);

        if (newPropertyId > 0)
        {
            TerrainPlacer.Instance.Place(property, currentPlot, newPropertyId);
            PlayerManager.Instance.RefreshCash(); 
            
            if (PlotTrigger.ActivePlot != null)
            {
                PlotTrigger.ActivePlot.buyButton.SetActive(false);
                
                // CHANGED: Hide it instead of destroying it
                PlotTrigger.ActivePlot.gameObject.SetActive(false); 
            }
            ClosePanel();
        }
    }
}
```

### `Assets/Scripts/UI/Properties/PropertyCard.cs`
A single store card. `Setup` fills name/price/description, wires buy, loads the sprite from `Resources/Properties/{filename}`.
```csharp
using UnityEngine;
using UnityEngine.UI;
using TMPro;
using EstateBuilder.Models;

public class PropertyCard : MonoBehaviour
{
    public Image           houseImage; 
    public TextMeshProUGUI nameText;
    public TextMeshProUGUI priceText;
    public TextMeshProUGUI descriptionText;
    public Button          buyButton;

    public void Setup(PropertyData data, System.Action<PropertyData> onBuy)
    {
        nameText.text        = data.name;
        priceText.text       = $"₱{data.base_price:N0}";
        descriptionText.text = data.description;
        buyButton.onClick.AddListener(() => onBuy(data));

        if (!string.IsNullOrEmpty(data.image_ref)) 
        {
            // Extract just the name (e.g., "modern_home") from the database string
            string[] pathParts = data.image_ref.Split('/');
            string fileName = pathParts[pathParts.Length - 1];

            // Loads the Sprite from Assets/Sprites/Resources/Properties
            Sprite loadedSprite = Resources.Load<Sprite>("Properties/" + fileName);
            
            if (loadedSprite != null)
            {
                houseImage.sprite = loadedSprite;
            }
            else
            {
                Debug.LogWarning("Could not find image: " + fileName);
            }
        }
    }
}
```

### `Assets/Scripts/TerrainPlacer.cs`
Singleton; `Place` loads the prefab from `Resources.Load(asset_ref)`, instantiates it, calls `HouseTrigger.Setup`.
```csharp
using UnityEngine;
using EstateBuilder.Models;

public class TerrainPlacer : MonoBehaviour
{
    public static TerrainPlacer Instance;

    void Awake()
    {
        if (Instance == null) Instance = this;
        else Destroy(gameObject);
    }

    public void Place(PropertyData property, Transform plot, int playerPropertyId)
    {
        GameObject housePrefab = Resources.Load<GameObject>(property.asset_ref);

        if (housePrefab != null)
        {
            GameObject spawnedHouse = Instantiate(housePrefab, plot.position, plot.rotation);
            
            HouseTrigger trigger = spawnedHouse.GetComponent<HouseTrigger>();
            // ADDED: Pass plot.gameObject to the Setup method
            if (trigger != null) trigger.Setup(playerPropertyId, property.base_price, plot.parent.gameObject); 
        }
        else
        {
            Debug.LogError($"Failed to load prefab at path: {property.asset_ref}");
        }
    }
}
```

### `Assets/Scripts/HouseTrigger.cs`
On a spawned house. `Setup` stores id/value/plot; opens/closes `HouseInteractionUI` on player enter/exit.
```csharp
using UnityEngine;

public class HouseTrigger : MonoBehaviour
{
    public int playerPropertyId;
    public double propertyValue;
    public GameObject associatedPlot; // ADDED: Remembers the plot

    public void Setup(int id, double value, GameObject plot)
    {
        playerPropertyId = id;
        propertyValue = value;
        associatedPlot = plot; // ADDED: Save the plot reference
    }

    void OnTriggerEnter(Collider other)
    {
        if (other.CompareTag("Player"))
        {
            HouseInteractionUI.Instance.OpenPanel(this);
        }
    }

    void OnTriggerExit(Collider other)
    {
        if (other.CompareTag("Player"))
        {
            HouseInteractionUI.Instance.ClosePanel();
        }
    }
}
```

### `Assets/Scripts/HouseInteractionUI.cs`
Singleton panel for an owned house. **Sell** → `SellProperty`, refresh cash, re-activate plot, destroy house. **Rent** is stubbed.
```csharp
using UnityEngine;
using UnityEngine.UI;
using EstateBuilder.Database;

public class HouseInteractionUI : MonoBehaviour
{
    public static HouseInteractionUI Instance;

    public GameObject panel; // The UI container
    public Button sellButton;
    public Button rentButton;

    private HouseTrigger currentHouse;

    void Awake()
    {
        if (Instance == null) Instance = this;
        panel.SetActive(false);
    }

    void Start()
    {
        sellButton.onClick.AddListener(OnSellClicked);
        rentButton.onClick.AddListener(OnRentClicked);
    }

    public void OpenPanel(HouseTrigger house)
    {
        currentHouse = house;
        panel.SetActive(true);
    }

    public void ClosePanel()
    {
        currentHouse = null;
        panel.SetActive(false);
    }

    void OnSellClicked()
    {
        int playerId = 1;
        int currentDay = DatabaseManager.Instance.GetDB()
                           .ExecuteScalar<int>("SELECT game_day FROM Player WHERE player_id = 1");

        new PropertyRepository().SellProperty(playerId, currentHouse.playerPropertyId, currentHouse.propertyValue, currentDay);
        
        PlayerManager.Instance.RefreshCash();
        
        // ADDED: Turn the original plot back on
        if (currentHouse.associatedPlot != null)
        {
            currentHouse.associatedPlot.SetActive(true);
        }

        Destroy(currentHouse.gameObject);
        ClosePanel();
        
        Debug.Log("House Sold!");
    }

    void OnRentClicked()
    {
        // We will build the rent logic later. 
        Debug.Log("Rent button clicked!");
    }
}
```

---

## 4. Player, Camera & Character

### `Assets/Scripts/Player/PlayerController.cs`
`[RequireComponent(CharacterController)]`. Camera-relative movement, gravity, jump, animator `Speed`. Blends keyboard + mobile controls. **Input gating:** `DisableController()` only blocks input (keeps gravity); prefer it over toggling `enabled`.
```csharp
using UnityEngine;

[RequireComponent(typeof(CharacterController))]
public class PlayerController : MonoBehaviour
{
    [Header("Movement")]
    public float walkSpeed = 3f;
    public float runSpeed = 6f;
    public float turnSpeed = 10f;

    [Header("Gravity")]
    public float gravity = -9.81f;
    public float groundDistance = 0.3f;
    public LayerMask groundMask;

    [Header("Jump")]
    public float jumpHeight = 2f;

    [Header("Mobile Controls")]
    public VirtualJoystick joystick;
    public MobileButton sprintButton;
    public MobileButton jumpButton;

    [Header("Camera Reference")]
    public ThirdPersonCamera thirdPersonCamera;
    public FirstPersonCameraFollow firstPersonCamera;
    public bool isFirstPerson = false;

    [Header("Animator")]
    public Animator animator;

    private CharacterController cc;
    private Vector3 velocity;
    private bool isGrounded;
    private bool jumpQueued;
    private bool inputBlocked = false;

    private static readonly int SpeedHash = Animator.StringToHash("Speed");

    void Start()
    {
        cc = GetComponent<CharacterController>();
        animator = animator != null ? animator : GetComponentInChildren<Animator>();

        if (jumpButton != null)
            jumpButton.OnPressed += () => jumpQueued = true;
    }

    void OnDestroy()
    {
        if (jumpButton != null)
            jumpButton.OnPressed -= () => jumpQueued = true;
    }

    void Update()
    {
        HandleGravity();
        HandleMovement();
    }

    void HandleGravity()
    {
        isGrounded = cc.isGrounded;

        if (isGrounded && velocity.y < 0f)
            velocity.y = -1f;

        bool jumpPressed = Input.GetKeyDown(KeyCode.Space) || jumpQueued;
        jumpQueued = false;
        if (isGrounded && jumpPressed)
            velocity.y = Mathf.Sqrt(jumpHeight * -1f * gravity);

        velocity.y += gravity * Time.deltaTime;
        cc.Move(velocity * Time.deltaTime);
    }

    void HandleMovement()
    {
        // Popup is open — block all input but gravity still runs above
        if (inputBlocked)
        {
            UpdateAnimator(0f);
            return;
        }

        float h = Input.GetAxisRaw("Horizontal");
        float v = Input.GetAxisRaw("Vertical");

        // blend in joystick only when keyboard has no input on that axis
        if (joystick != null)
        {
            if (Mathf.Abs(h) < 0.1f) h = joystick.Horizontal;
            if (Mathf.Abs(v) < 0.1f) v = joystick.Vertical;
        }

        if (Mathf.Abs(h) < 0.01f && Mathf.Abs(v) < 0.01f)
        {
            UpdateAnimator(0f);
            return;
        }

        bool isRunning = Input.GetKey(KeyCode.LeftShift)
                      || (sprintButton != null && sprintButton.IsHeld);
        float speed = isRunning ? runSpeed : walkSpeed;

        Vector3 moveDir = GetCameraRelativeDirection(h, v);
        cc.Move(moveDir * speed * Time.deltaTime);

        // rotate character to face movement direction
        if (moveDir != Vector3.zero)
        {
            transform.rotation = Quaternion.Slerp(
                transform.rotation,
                Quaternion.LookRotation(moveDir),
                turnSpeed * Time.deltaTime
            );
        }

        UpdateAnimator(isRunning ? 1f : 0.5f);
    }

    Vector3 GetCameraRelativeDirection(float h, float v)
    {
        // pick whichever camera is actually active so it works regardless of
        // which character is selected (the isFirstPerson flag is only wired to
        // one PlayerController via POVToggleController)
        Transform camTransform =
            (firstPersonCamera != null && firstPersonCamera.gameObject.activeInHierarchy)
                ? firstPersonCamera.transform
                : thirdPersonCamera != null
                    ? thirdPersonCamera.transform
                    : null;

        if (camTransform == null)
            return new Vector3(h, 0f, v).normalized;

        // flatten camera vectors to horizontal plane
        Vector3 forward = camTransform.forward;
        Vector3 right = camTransform.right;
        forward.y = 0f;
        right.y = 0f;

        // handle edge case when camera looks straight up/down
        if (forward.magnitude < 0.1f)
            forward = new Vector3(camTransform.right.z, 0f, -camTransform.right.x);

        forward.Normalize();
        right.Normalize();

        return (forward * v + right * h).normalized;
    }

    void UpdateAnimator(float speed)
    {
        if (animator != null)
            animator.SetFloat(SpeedHash, speed, 0.1f, Time.deltaTime);
    }

    public void EnableController()
    {
        enabled = true;
        inputBlocked = false;
    }

    public void DisableController()
    {
        // Do NOT set enabled = false — that stops gravity and causes falling.
        // Only block input so the character stays grounded normally.
        inputBlocked = true;
    }

    public void DisableInput() => inputBlocked = true;
    public void EnableInput() => inputBlocked = false;
}
```

### `Assets/Scripts/Player/CharacterSelector.cs` → class `CharacterSelect`
> ⚠️ File is `CharacterSelector.cs` but class is `CharacterSelect`.

GenderMenu screen: name + gender select, saves to `PlayerPrefs`, loads `GameScene`.
```csharp
using UnityEngine;
using UnityEngine.UI;
using TMPro;
using UnityEngine.SceneManagement;

public class CharacterSelect : MonoBehaviour
{
    // ── Inspector fields ─────────────────────────────────────────────────────

    [Header("Input / Confirm")]
    [SerializeField] private TMP_InputField nameInputField;
    [SerializeField] private Button confirmButton;

    [Header("Gender Buttons")]
    [SerializeField] private Button maleButton;
    [SerializeField] private Button femaleButton;

    [Header("Character Outline GameObjects")]
    [Tooltip("The 'm_outline' GameObject (blue neon sprite) — shown when Male is selected.")]
    [SerializeField] private GameObject maleOutlineObject;
    [Tooltip("The 'f_outline' GameObject (pink neon sprite) — shown when Female is selected.")]
    [SerializeField] private GameObject femaleOutlineObject;

    [Header("Button Tint Colours")]
    [SerializeField] private Color selectedButtonColor = new Color(0.55f, 0.55f, 0.55f, 1f); // gray
    [SerializeField] private Color defaultButtonColor = Color.white;

    private string selectedGender = "";
    private string playerName = "";

    void Start()
    {
        maleButton.onClick.AddListener(() => SelectGender("Male", maleButton, maleOutlineObject));
        femaleButton.onClick.AddListener(() => SelectGender("Female", femaleButton, femaleOutlineObject));
        confirmButton.onClick.AddListener(ConfirmSelection);

        nameInputField.onValueChanged.AddListener(_ => OnNameChanged());

        ResetVisuals();
        confirmButton.interactable = false;
    }

    // ── Gender selection ──────────────────────────────────────────────────────

    void SelectGender(string gender, Button clickedBtn, GameObject outlineToShow)
    {
        selectedGender = gender;

        ResetVisuals();

        clickedBtn.image.color = selectedButtonColor;

        if (outlineToShow != null)
            outlineToShow.SetActive(true);

        CheckValidation();
    }

    void ResetVisuals()
    {
        if (maleButton != null) maleButton.image.color = defaultButtonColor;
        if (femaleButton != null) femaleButton.image.color = defaultButtonColor;

        if (maleOutlineObject != null) maleOutlineObject.SetActive(false);
        if (femaleOutlineObject != null) femaleOutlineObject.SetActive(false);
    }

    // ── Name input ────────────────────────────────────────────────────────────

    public void OnNameChanged()
    {
        playerName = nameInputField.text;
        CheckValidation();
    }

    void CheckValidation()
    {
        confirmButton.interactable =
            !string.IsNullOrEmpty(playerName) &&
            !string.IsNullOrEmpty(selectedGender);
    }

    // ── Confirm ───────────────────────────────────────────────────────────────

    void ConfirmSelection()
    {
        PlayerPrefs.SetString("PlayerName", playerName);
        PlayerPrefs.SetString("PlayerGender", selectedGender);
        PlayerPrefs.Save();

        Debug.Log($"[CharacterSelect] Player: {playerName} | Gender: {selectedGender}");
        SceneManager.LoadScene("GameScene");
    }
}
```

### `Assets/Scripts/Player/CharacterSpawner.cs`
Runs in `GameScene Awake`. Activates the matching Boy/Girl GO, tags it `"Player"`, re-wires cameras + `PlayerController.animator` to the active character.
```csharp
using UnityEngine;

public class CharacterSpawner : MonoBehaviour
{
    [Header("Character Root GameObjects")]
    [Tooltip("Drag the Boy GameObject (child of Characters) here.")]
    public GameObject boyCharacter;

    [Tooltip("Drag the Girl GameObject (child of Characters) here.")]
    public GameObject girlCharacter;

    [Header("Camera Targets (optional auto-wire)")]
    [Tooltip("Third-person camera – will have its cameraTarget re-pointed at active character.")]
    public ThirdPersonCamera thirdPersonCamera;

    [Tooltip("CameraTargetFollow helper – will have its player re-pointed at active character.")]
    public CameraTargetFollow cameraTargetFollow;

    [Tooltip("First-person camera – will have its playerBody re-pointed at active character.")]
    public FirstPersonCameraFollow firstPersonCamera;

    [Header("Player Controller (optional auto-wire)")]
    [Tooltip("PlayerController on the Characters parent or elsewhere – animator will be re-wired.")]
    public PlayerController playerController;

    // ─────────────────────────────────────────────────────────────────────────

    void Awake()
    {
        string gender = PlayerPrefs.GetString("PlayerGender", "Male");
        ApplyGender(gender);
        Debug.Log($"[CharacterSpawner] Gender='{gender}' → Active='{(gender == "Male" ? "Boy" : "Girl")}'");
    }

    // ─────────────────────────────────────────────────────────────────────────

    void ApplyGender(string gender)
    {
        bool isMale = gender == "Male";

        // Activate / deactivate
        if (boyCharacter != null) boyCharacter.SetActive(isMale);
        if (girlCharacter != null) girlCharacter.SetActive(!isMale);

        GameObject activeChar = isMale ? boyCharacter : girlCharacter;
        if (activeChar == null) return;

        // Tag as Player so NPCController, InteractionZone, etc. find it
        activeChar.tag = "Player";
        Debug.Log($"[CharacterSpawner] Tag set to 'Player' on '{activeChar.name}'");

        // Remove Player tag from the inactive character to avoid duplicates
        GameObject inactiveChar = isMale ? girlCharacter : boyCharacter;
        if (inactiveChar != null && inactiveChar.CompareTag("Player"))
            inactiveChar.tag = "Untagged";

        Transform activeTransform = activeChar.transform;

        // ── Re-wire cameras ───────────────────────────────────────────────

        // ThirdPersonCamera needs a cameraTarget (usually a CameraTargetFollow child)
        if (thirdPersonCamera != null && thirdPersonCamera.cameraTarget == null)
            thirdPersonCamera.cameraTarget = activeTransform;

        // CameraTargetFollow follows the player root
        if (cameraTargetFollow != null)
            cameraTargetFollow.player = activeTransform;

        // FirstPersonCamera needs the player body
        if (firstPersonCamera != null)
            firstPersonCamera.playerBody = activeTransform;

        // ── Re-wire PlayerController animator ────────────────────────────
        if (playerController != null)
        {
            Animator anim = activeChar.GetComponentInChildren<Animator>();
            if (anim != null)
                playerController.animator = anim;
        }
    }
}
```

### `Assets/Scripts/Player/PlayerHUD.cs`
Reads `PlayerName`/`PlayerGender` from `PlayerPrefs`, displays name (optional custom font) + avatar sprite.
```csharp
using UnityEngine;
using UnityEngine.UI;
using TMPro;

public class PlayerHUD : MonoBehaviour
{
    [Header("UI References")]
    [SerializeField] private Image avatarIcon;
    [SerializeField] private TMP_Text playerNameText;

    [Header("Custom Typography")]
    [Tooltip("Assign your TextMeshPro Font Asset here (e.g., Orange Kid, Scrubland, etc.)")]
    [SerializeField] private TMP_FontAsset profileNameFont;

    [Header("Avatar Sprites")]
    [SerializeField] private Sprite maleSprite;
    [SerializeField] private Sprite femaleSprite;
    [SerializeField] private Sprite defaultSprite;

    // ──────────────────────────────────────────────────────────────────────────

    void Start()
    {
        LoadAndDisplayPlayerData();
    }

    public void LoadAndDisplayPlayerData()
    {
        string savedName = PlayerPrefs.GetString("PlayerName", "Player");
        string savedGender = PlayerPrefs.GetString("PlayerGender", "");

        DisplayName(savedName);
        DisplayAvatar(savedGender);
    }

    private void DisplayName(string playerName)
    {
        if (playerNameText == null)
        {
            Debug.LogWarning("PlayerHUD: playerNameText is not assigned.");
            return;
        }

        if (profileNameFont != null)
            playerNameText.font = profileNameFont;

        playerNameText.text = playerName;
    }

    private void DisplayAvatar(string gender)
    {
        if (avatarIcon == null)
        {
            Debug.LogWarning("PlayerHUD: avatarIcon is not assigned.");
            return;
        }

        switch (gender)
        {
            case "Male":
                avatarIcon.sprite = maleSprite != null ? maleSprite : defaultSprite;
                break;
            case "Female":
                avatarIcon.sprite = femaleSprite != null ? femaleSprite : defaultSprite;
                break;
            default:
                avatarIcon.sprite = defaultSprite;
                Debug.LogWarning($"PlayerHUD: Unknown gender '{gender}' – using default sprite.");
                break;
        }
    }
}
```

### `Assets/Scripts/Camera/ThirdPersonCamera.cs`
Orbit camera. Right-drag rotate, scroll zoom, `SphereCast` collision. Pauses + frees cursor when `PauseMenuController.IsMenuOpen`.
```csharp
using UnityEngine;

public class ThirdPersonCamera : MonoBehaviour
{
    [Header("Target")]
    public Transform cameraTarget;

    [Header("Distance")]
    public float distance = 4f;
    public float minDistance = 1.5f;
    public float maxDistance = 8f;

    [Header("Rotation Sensitivity")]
    public float mouseSensitivityX = 3f;
    public float mouseSensitivityY = 2f;
    public float minVerticalAngle = -10f;
    public float maxVerticalAngle = 60f;

    [Header("Zoom")]
    public float scrollSpeed = 3f;

    [Header("Collision")]
    public LayerMask collisionMask;
    public float collisionRadius = 0.2f;

    private float rotX = 20f;
    private float rotY = 0f;
    private float currentDistance;
    private bool isDragging = false;

    public float RotationY => rotY;

    void Start()
    {
        currentDistance = distance;

        // initialize from camera's actual scene rotation to avoid direction mismatch
        rotY = transform.eulerAngles.y;
        rotX = transform.eulerAngles.x;

        Cursor.lockState = CursorLockMode.None;
        Cursor.visible = true;
    }

    void LateUpdate()
    {
        if (cameraTarget == null) return;

        // release cursor and pause camera when menu is open
        if (PauseMenuController.IsMenuOpen)
        {
            Cursor.lockState = CursorLockMode.None;
            Cursor.visible = true;
            return;
        }

        HandleMouseDrag();
        HandleScrollZoom();
        UpdatePosition();
    }

    void HandleMouseDrag()
    {
        // right mouse button to rotate camera
        if (Input.GetMouseButtonDown(1)) isDragging = true;
        if (Input.GetMouseButtonUp(1)) isDragging = false;

        if (isDragging)
        {
            rotY += Input.GetAxis("Mouse X") * mouseSensitivityX;
            rotX -= Input.GetAxis("Mouse Y") * mouseSensitivityY;
            rotX = Mathf.Clamp(rotX, minVerticalAngle, maxVerticalAngle);
        }
    }

    void HandleScrollZoom()
    {
        currentDistance -= Input.GetAxis("Mouse ScrollWheel") * scrollSpeed;
        currentDistance = Mathf.Clamp(currentDistance, minDistance, maxDistance);
    }

    void UpdatePosition()
    {
        Quaternion rotation = Quaternion.Euler(rotX, rotY, 0f);
        Vector3 offset = rotation * new Vector3(0f, 0f, -currentDistance);
        Vector3 desiredPos = cameraTarget.position + offset;
        Vector3 finalPos = CheckCollision(cameraTarget.position, desiredPos);

        transform.position = finalPos;
        transform.rotation = rotation;
    }

    Vector3 CheckCollision(Vector3 from, Vector3 to)
    {
        Vector3 dir = to - from;
        float dist = dir.magnitude;
        if (dist <= 0f) return to;

        RaycastHit hit;
        if (Physics.SphereCast(from, collisionRadius, dir.normalized, out hit, dist, collisionMask))
        {
            // Keep camera on the target→desired line and never closer than minDistance,
            // so it cannot clip through walls or enter the character body.
            float safeDistance = Mathf.Max(hit.distance, minDistance);
            return from + dir.normalized * safeDistance;
        }

        return to;
    }

    public void EnableCamera()
    {
        gameObject.SetActive(true);
        Cursor.lockState = CursorLockMode.None;
        Cursor.visible = true;
    }

    public void DisableCamera()
    {
        gameObject.SetActive(false);
    }
}
```

### `Assets/Scripts/Camera/FirstPersonCameraFollow.cs`
Head-mounted FP camera. Right-mouse look (clamped pitch), rotates `playerBody` yaw. Respects `PauseMenuController.IsMenuOpen`.
```csharp
using UnityEngine;

public class FirstPersonCameraFollow : MonoBehaviour
{
    [Header("Target")]
    public Transform playerBody;
    public Vector3 headOffset = new Vector3(0f, 2.05f, 0.1f);

    [Header("Mouse Look")]
    public float mouseSensitivityX = 3f;
    public float mouseSensitivityY = 2f;
    public float minVerticalAngle = -60f;
    public float maxVerticalAngle = 60f;

    [Header("Smoothing")]
    public float smoothing = 15f;

    private float rotX = 0f;
    private float rotY = 0f;
    private float currentRotX = 0f;

    public float RotationY => rotY;

    void OnEnable()
    {
        if (playerBody != null)
            rotY = playerBody.eulerAngles.y;

        Cursor.lockState = CursorLockMode.None;
        Cursor.visible = true;
    }

    void LateUpdate()
    {
        if (playerBody == null) return;
        if (PauseMenuController.IsMenuOpen) return;

        // hold right mouse button to rotate the first-person camera
        if (Input.GetMouseButton(1))
            HandleMouseLook();

        UpdatePosition();
    }

    void HandleMouseLook()
    {
        float mouseX = Input.GetAxis("Mouse X") * mouseSensitivityX;
        float mouseY = Input.GetAxis("Mouse Y") * mouseSensitivityY;

        rotX -= mouseY;
        rotX = Mathf.Clamp(rotX, minVerticalAngle, maxVerticalAngle);
        rotY += mouseX;

        currentRotX = Mathf.Lerp(currentRotX, rotX, smoothing * Time.deltaTime);
    }

    void UpdatePosition()
    {
        Vector3 headPos = new Vector3(
            playerBody.position.x,
            playerBody.position.y + headOffset.y,
            playerBody.position.z
        );

        transform.position = headPos + playerBody.forward * headOffset.z;
        transform.rotation = Quaternion.Euler(currentRotX, rotY, 0f);
        playerBody.rotation = Quaternion.Euler(0f, rotY, 0f);
    }
}
```

### `Assets/Scripts/Camera/CameraTargetFollow.cs`
Follows player XZ with a fixed Y offset (ignores bone-animation bob).
```csharp
using UnityEngine;

public class CameraTargetFollow : MonoBehaviour
{
    public Transform player;        // drag Girl here
    public Vector3 offset = new Vector3(0f, 1.5f, 0f);

    void LateUpdate()
    {
        if (player == null) return;

        // only follow XZ position, fixed Y offset
        // this ignores all bone animation movement
        transform.position = new Vector3(
            player.position.x + offset.x,
            player.position.y + offset.y,
            player.position.z + offset.z
        );
    }
}
```

### Animation — `StateMachineBehaviour`s
`Assets/Scripts/Animation/IdleTimeout.cs` — after `timeToWave` seconds idling, fires `"Wave"`:
```csharp
using UnityEngine;

public class IdleTimeout : StateMachineBehaviour
{
    public float timeToWave = 5f; // Seconds to wait before waving
    private float timer;

    override public void OnStateEnter(Animator animator, AnimatorStateInfo stateInfo, int layerIndex)
    {
        timer = 0f;
    }

    override public void OnStateUpdate(Animator animator, AnimatorStateInfo stateInfo, int layerIndex)
    {
        timer += Time.deltaTime;
        if (timer >= timeToWave)
        {
            animator.SetTrigger("Wave");
            timer = 0f; 
        }
    }
}
```

`Assets/idle.cs` (class `idle`) — ⚠️ empty placeholder, all overrides commented out. Safe to delete unless referenced by an Animator:
```csharp
using UnityEngine;

public class idle : StateMachineBehaviour
{
    // OnStateEnter is called when a transition starts and the state machine starts to evaluate this state
    //override public void OnStateEnter(Animator animator, AnimatorStateInfo stateInfo, int layerIndex)
    //{ }

    // (all other overrides commented out — placeholder boilerplate)
}
```

---

## 5. ABM Academy Quest System

Flow:
```
IntroPopupUI ("go find Mr. Ledger") → MinimapPinManager.ShowMrLedgerPin()
MrLedgerController (talk) → QuestManager.NotifyMrLedgerMet()
   ├─ MinimapPinManager.ShowAllSpecialistPins()
   ├─ unlocks SpecialistNPCController × 6 (onMrLedgerMet event)
   └─ TaskPanel Phase 1 → Phase 2
SpecialistNPCController (talk) → TaskPanel.NotifyDialogComplete(npcID) → entry shows [Start Quiz]
TaskPanelEntry [Start Quiz] → QuizSceneLoader.LoadQuiz(npcID) → QuizScene
QuizScene: QuizSceneManager → QuizUI → QuizResultsUI → SaveResult → ReturnToGame
GameScene: TaskPanel.HandleQuizReturn() → AddCoins / NotifySpecialistComplete → entry SetState_Complete
```

> The 6 specialist IDs/names (`fabm, bmath, bfin, org, mkt, bes`) are duplicated in `QuizManager.GetBaseCoins`, `QuizSceneManager.GetBaseCoins`, `MinimapPinManager.ShowAllSpecialistPins`, and `TaskPanel.npcIDs`/`subjectNames` — keep in sync.

### `Assets/Scripts/Database/NPC/QuestManager.cs`
In-memory quest state singleton (does **not** touch the DB despite the folder).
```csharp
using UnityEngine;
using UnityEngine.Events;
using TMPro;
using System.Collections.Generic;

/// <summary>
/// ABM Academy — Quest Manager (Step 2 update).
/// Coins are now awarded by QuizManager based on quiz score.
/// </summary>
public class QuestManager : MonoBehaviour
{
    public static QuestManager Instance { get; private set; }

    public UnityEvent onMrLedgerMet;
    public UnityEvent onAllSpecialistsComplete;

    [Header("HUD — optional")]
    public TMP_Text coinText;

    private bool mrLedgerMet = false;
    private int totalCoins = 0;
    private readonly HashSet<string> completedIDs = new HashSet<string>();
    private const int TOTAL_SPECIALISTS = 6;

    void Awake()
    {
        if (Instance != null && Instance != this) { Destroy(gameObject); return; }
        Instance = this;
    }

    public bool IsMrLedgerMet() => mrLedgerMet;
    public bool IsComplete(string id) => completedIDs.Contains(id);
    public bool AllDone() => completedIDs.Count >= TOTAL_SPECIALISTS;
    public int GetCoins() => totalCoins;

    public void NotifyMrLedgerMet()
    {
        if (mrLedgerMet) return;
        mrLedgerMet = true;
        MinimapPinManager.Instance?.SetPinVisible("mr_ledger", false);
        MinimapPinManager.Instance?.ShowAllSpecialistPins();
        onMrLedgerMet?.Invoke();
        Debug.Log("[QuestManager] Mr. Ledger met. Specialists unlocked.");
    }

    /// <summary>
    /// Called by SpecialistNPCController.OnQuizComplete().
    /// coinsToAdd is passed as 0 — QuizManager calls AddCoins() separately.
    /// </summary>
    public void NotifySpecialistComplete(string npcID, int coinsToAdd)
    {
        if (completedIDs.Contains(npcID)) return;
        completedIDs.Add(npcID);

        MinimapPinManager.Instance?.SetPinVisible(npcID, false);

        if (coinsToAdd > 0) AddCoins(coinsToAdd);

        Debug.Log($"[QuestManager] {npcID} complete. {completedIDs.Count}/{TOTAL_SPECIALISTS}");

        if (AllDone())
        {
            onAllSpecialistsComplete?.Invoke();
            Debug.Log("[QuestManager] All specialists done!");
        }
    }

    public void AddCoins(int amount)
    {
        totalCoins += amount;
        if (coinText != null) coinText.text = totalCoins.ToString();
        Debug.Log($"[QuestManager] Coins: {totalCoins} (+{amount})");
    }
}
```

### `Assets/Scripts/Database/NPC/QuizData.cs`
`ScriptableObject` (`Create > ABM > Quiz Data`), one asset per specialist. **The live quiz source.**
```csharp
using UnityEngine;

/// <summary>
/// ABM Academy — Quiz Data ScriptableObject.
/// One asset per subject specialist. Holds all questions for that subject.
/// </summary>
[CreateAssetMenu(fileName = "QuizData", menuName = "ABM/Quiz Data")]
public class QuizData : ScriptableObject
{
    [Header("Identity")]
    [Tooltip("Must match SpecialistNPCController.npcID exactly")]
    public string npcID;            // fabm | bmath | bfin | org | mkt | bes
    public string subjectName;      // e.g. "Fundamentals of Accountancy"
    public Color subjectColor = Color.white; // badge color per subject

    [Header("Questions")]
    public QuizQuestion[] questions;

    [System.Serializable]
    public class QuizQuestion
    {
        [TextArea(2, 4)]
        public string questionText;

        [Tooltip("Always provide exactly 4 choices")]
        public string[] choices = new string[4];

        [Tooltip("Index of the correct choice (0=A, 1=B, 2=C, 3=D)")]
        [Range(0, 3)]
        public int correctIndex;

        [TextArea(1, 3)]
        [Tooltip("Short explanation shown after the player answers")]
        public string explanation;
    }
}
```

### `Assets/Scripts/Database/NPC/QuizManager.cs`
In-`GameScene` quiz orchestrator (singleton). The older in-scene path; the current flow uses the separate `QuizScene` via `QuizSceneLoader`.
```csharp
using UnityEngine;
using System.Collections.Generic;

/// <summary>
/// ABM Academy — Quiz Manager.
/// Holds all QuizData assets, launched by SpecialistNPCController, passes
/// questions to QuizUI, calculates coins, calls back when done.
/// </summary>
public class QuizManager : MonoBehaviour
{
    public static QuizManager Instance { get; private set; }

    [Header("Quiz Data — drag all 6 QuizData assets here")]
    public QuizData[] quizDataList;

    [Header("References")]
    public QuizUI quizUI;           // drag QuizUI GameObject here

    // ── Runtime ───────────────────────────────────────────────────────────────
    private QuizData activeQuizData;
    private int currentQuestionIndex;
    private int correctAnswers;
    private int totalQuestions;
    private System.Action<bool> onQuizCompleteCallback;

    private HashSet<string> rewardedIDs = new HashSet<string>();

    void Awake()
    {
        if (Instance != null && Instance != this) { Destroy(gameObject); return; }
        Instance = this;
    }

    public void StartQuiz(string npcID, System.Action<bool> onComplete)
    {
        QuizData data = FindQuizData(npcID);

        if (data == null)
        {
            Debug.LogWarning($"[QuizManager] No QuizData found for npcID: '{npcID}'");
            onComplete?.Invoke(false);
            return;
        }

        activeQuizData = data;
        currentQuestionIndex = 0;
        correctAnswers = 0;
        totalQuestions = data.questions.Length;
        onQuizCompleteCallback = onComplete;

        SetPlayerMovement(false);
        quizUI?.OpenQuiz(data, OnAnswerSubmitted, OnQuizFinished);

        Debug.Log($"[QuizManager] Starting quiz for: {npcID} ({totalQuestions} questions)");
    }

    public void OnAnswerSubmitted(bool wasCorrect)
    {
        if (wasCorrect) correctAnswers++;
    }

    public void OnQuizFinished()
    {
        bool passed = correctAnswers > 0;

        int coinsEarned = CalculateCoins();
        bool firstTime = !rewardedIDs.Contains(activeQuizData.npcID);

        if (firstTime)
            rewardedIDs.Add(activeQuizData.npcID);

        SetPlayerMovement(true);

        quizUI?.ShowResults(
            correctAnswers,
            totalQuestions,
            coinsEarned,
            firstTime,
            OnResultsDismissed
        );

        Debug.Log($"[QuizManager] Quiz done. {correctAnswers}/{totalQuestions} correct. " +
                  $"Coins: {coinsEarned}. FirstTime: {firstTime}");
    }

    void OnResultsDismissed()
    {
        bool passed = correctAnswers > 0;
        onQuizCompleteCallback?.Invoke(passed);
    }

    int CalculateCoins()
    {
        if (activeQuizData == null || totalQuestions == 0) return 0;

        float ratio = (float)correctAnswers / totalQuestions;
        int baseCoins = GetBaseCoins(activeQuizData.npcID);

        if (ratio >= 1f) return baseCoins;           // all correct  → full
        if (ratio >= 0.67f) return Mathf.RoundToInt(baseCoins * 0.75f); // 2/3 → 75%
        if (ratio >= 0.33f) return Mathf.RoundToInt(baseCoins * 0.5f);  // 1/3 → 50%
        return 0;                                       // 0 correct   → no coins
    }

    int GetBaseCoins(string npcID)
    {
        switch (npcID)
        {
            case "fabm": return 40;
            case "bmath": return 35;
            case "bfin": return 45;
            case "org": return 35;
            case "mkt": return 40;
            case "bes": return 60;
            default: return 30;
        }
    }

    QuizData FindQuizData(string npcID)
    {
        foreach (var data in quizDataList)
            if (data != null && data.npcID == npcID)
                return data;
        return null;
    }

    void SetPlayerMovement(bool enabled)
    {
        var players = FindObjectsByType<PlayerController>();
        foreach (var p in players)
        {
            if (enabled) p.EnableController();
            else p.DisableController();
        }
    }
}
```

### `Assets/Scripts/Database/NPC/QuizSceneManager.cs` → class `QuizSceneLoader`
> ⚠️ Filenames are swapped: this file (`QuizSceneManager.cs`) contains the **`QuizSceneLoader`** static class, and `QuizSceneLoaderr.cs` contains **`QuizSceneManager`**.

Pure `static` data bridge between `GameScene` and `QuizScene`.
```csharp
using UnityEngine;
using UnityEngine.SceneManagement;

/// <summary>
/// ABM Academy — Quiz Scene Loader.
/// Static data bridge between GameScene and QuizScene. Pure static class.
/// </summary>
public static class QuizSceneLoader
{
    public const string GAME_SCENE = "GameScene";
    public const string QUIZ_SCENE = "QuizScene";

    // Outbound (GameScene → QuizScene)
    public static string PendingNPCID { get; private set; } = "";
    public static string PendingSubjectName { get; private set; } = "";

    // Inbound (QuizScene → GameScene)
    public static bool HasPendingResult { get; private set; } = false;
    public static string ResultNPCID { get; private set; } = "";
    public static int ResultScore { get; private set; } = 0;
    public static int ResultTotalQ { get; private set; } = 0;
    public static int ResultCoinsEarned { get; private set; } = 0;
    public static bool ResultPassed { get; private set; } = false;

    public static void LoadQuiz(string npcID, string subjectName)
    {
        PendingNPCID = npcID;
        PendingSubjectName = subjectName;
        HasPendingResult = false;

        Debug.Log($"[QuizSceneLoader] Loading QuizScene for: {npcID}");
        SceneManager.LoadScene(QUIZ_SCENE);
    }

    public static void SaveResult(string npcID, int score, int totalQ, int coinsEarned)
    {
        ResultNPCID = npcID;
        ResultScore = score;
        ResultTotalQ = totalQ;
        ResultCoinsEarned = coinsEarned;
        ResultPassed = score > 0;
        HasPendingResult = true;

        Debug.Log($"[QuizSceneLoader] Result saved: {npcID} {score}/{totalQ} +{coinsEarned} coins");
    }

    public static void ReturnToGame()
    {
        Debug.Log("[QuizSceneLoader] Returning to GameScene.");
        SceneManager.LoadScene(GAME_SCENE);
    }

    public static void ConsumeResult(out string npcID, out int score,
                                     out int totalQ, out int coinsEarned)
    {
        npcID = ResultNPCID;
        score = ResultScore;
        totalQ = ResultTotalQ;
        coinsEarned = ResultCoinsEarned;

        HasPendingResult = false;
        ResultNPCID = "";
    }
}
```

### `Assets/Scripts/Database/NPC/QuizSceneLoaderr.cs` → class `QuizSceneManager`
> ⚠️ Filename has a double "r"; class is `QuizSceneManager`.

Lives in `QuizScene`. Reads `PendingNPCID`, runs `QuizUI`, then `SaveResult` + `ReturnToGame`.
```csharp
using UnityEngine;

/// <summary>
/// ABM Academy — Quiz Scene Manager. Attach to "QuizSceneManager" in QuizScene.
/// </summary>
public class QuizSceneManager : MonoBehaviour
{
    [Header("Quiz UI — assign QuizPanel here")]
    public QuizUI quizUI;

    [Header("Quiz Data — drag all 6 assets")]
    public QuizData[] quizDataList;

    [Header("Subject Header (optional)")]
    public TMPro.TMP_Text sceneSubjectLabel;

    private string activeNPCID;
    private int correctAnswers;
    private int totalQuestions;
    private QuizData activeData;

    void Start()
    {
        activeNPCID = QuizSceneLoader.PendingNPCID;

        if (string.IsNullOrEmpty(activeNPCID))
        {
            Debug.LogWarning("[QuizSceneManager] No PendingNPCID — returning to game.");
            QuizSceneLoader.ReturnToGame();
            return;
        }

        activeData = FindQuizData(activeNPCID);

        if (activeData == null)
        {
            Debug.LogWarning($"[QuizSceneManager] No QuizData for: {activeNPCID}");
            QuizSceneLoader.ReturnToGame();
            return;
        }

        if (sceneSubjectLabel != null)
            sceneSubjectLabel.text = activeData.subjectName;

        totalQuestions = activeData.questions.Length;
        correctAnswers = 0;

        quizUI.OpenQuiz(activeData, OnAnswerSubmitted, OnQuizFinished);
    }

    void OnAnswerSubmitted(bool wasCorrect)
    {
        if (wasCorrect) correctAnswers++;
    }

    void OnQuizFinished()
    {
        int coins = CalculateCoins(correctAnswers, totalQuestions, activeNPCID);

        quizUI.ShowResults(
            correctAnswers,
            totalQuestions,
            coins,
            firstTime: true,        // QuizSceneLoader tracks first time
            OnResultsDismissed
        );
    }

    void OnResultsDismissed()
    {
        int coins = CalculateCoins(correctAnswers, totalQuestions, activeNPCID);
        QuizSceneLoader.SaveResult(activeNPCID, correctAnswers, totalQuestions, coins);
        QuizSceneLoader.ReturnToGame();
    }

    int CalculateCoins(int correct, int total, string npcID)
    {
        if (total == 0) return 0;
        float ratio = (float)correct / total;
        int base_ = GetBaseCoins(npcID);

        if (ratio >= 1f) return base_;
        if (ratio >= 0.67f) return Mathf.RoundToInt(base_ * 0.75f);
        if (ratio >= 0.33f) return Mathf.RoundToInt(base_ * 0.5f);
        return 0;
    }

    int GetBaseCoins(string npcID)
    {
        switch (npcID)
        {
            case "fabm": return 40;
            case "bmath": return 35;
            case "bfin": return 45;
            case "org": return 35;
            case "mkt": return 40;
            case "bes": return 60;
            default: return 30;
        }
    }

    QuizData FindQuizData(string npcID)
    {
        foreach (var d in quizDataList)
            if (d != null && d.npcID == npcID) return d;
        return null;
    }
}
```

### NPC controllers — `Assets/Scripts/NPC/`

`NPCController.cs` — generic talkable NPC; on `E` in range opens an `NPCDialog`, faces player, plays `"Wave"`:
```csharp
using UnityEngine;

public class NPCController : MonoBehaviour
{
    [Header("Dialog")]
    public NPCDialog dialog;

    [Header("Settings")]
    public float interactionDistance = 3f;
    public KeyCode interactionKey = KeyCode.E;

    [Header("References")]
    public Transform playerTransform;

    // face player when talking
    public float turnSpeed = 5f;

    private Animator animator;
    private bool playerInRange = false;
    private bool isTalking = false;

    private static readonly int IsWavingHash = Animator.StringToHash("Wave");

    void Start()
    {
        animator = GetComponent<Animator>();

        // Always resolve by tag so it tracks whichever character was selected (boy/girl).
        GameObject player = GameObject.FindWithTag("Player");
        if (player != null)
            playerTransform = player.transform;
        else
            Debug.LogWarning($"[NPCController] {name}: No GameObject tagged 'Player' found.");
    }

    void Update()
    {
        if (playerInRange && Input.GetKeyDown(interactionKey) && !isTalking)
            StartTalking();
    }

    void LateUpdate()
    {
        if (isTalking && playerTransform != null)
        {
            Vector3 dir = playerTransform.position - transform.position;
            dir.y = 0f;

            if (dir != Vector3.zero)
            {
                Quaternion targetRot = Quaternion.LookRotation(dir);
                transform.rotation = Quaternion.Slerp(
                    transform.rotation, targetRot, turnSpeed * Time.deltaTime);
            }
        }
    }

    void StartTalking()
    {
        isTalking = true;

        if (animator != null)
            animator.SetBool(IsWavingHash, true);

        if (dialog != null)
            DialogManager.Instance.StartDialog(dialog, OnDialogEnd);
    }

    void OnDialogEnd()
    {
        isTalking = false;

        if (animator != null)
            animator.SetBool(IsWavingHash, false);
    }

    // called by InteractionZone trigger
    public void SetPlayerInRange(bool inRange)
    {
        playerInRange = inRange;

        if (!inRange && isTalking)
        {
            DialogManager.Instance.CloseDialog();
            OnDialogEnd();
        }
    }
}
```

`NPCDialog.cs` — ScriptableObject (`Create > NPC > Dialog`):
```csharp
using UnityEngine;

[CreateAssetMenu(fileName = "NPCDialog", menuName = "NPC/Dialog")]
public class NPCDialog : ScriptableObject
{
    public string npcName;

    [TextArea(2, 5)]
    public string[] lines;
}
```

`InteractionZone.cs` — basic trigger child; forwards enter/exit to parent `NPCController` + toggles prompt:
```csharp
using UnityEngine;

public class InteractionZone : MonoBehaviour
{
    private NPCController npcController;

    void Start()
    {
        npcController = GetComponentInParent<NPCController>();
    }

    void OnTriggerEnter(Collider other)
    {
        if (other.CompareTag("Player"))
        {
            npcController.SetPlayerInRange(true);
            DialogManager.Instance.ShowPrompt(true);
        }
    }

    void OnTriggerExit(Collider other)
    {
        if (other.CompareTag("Player"))
        {
            npcController.SetPlayerInRange(false);
            DialogManager.Instance.ShowPrompt(false);
        }
    }
}
```

`InteractionZone_Quest.cs` — quest-aware replacement; also notifies `MrLedgerController`/`SpecialistNPCController`:
```csharp
using UnityEngine;

/// <summary>
/// ABM Academy — Quest Interaction Zone.
/// REPLACES InteractionZone.cs on the trigger child of MrLedgerNPC + 6 specialists.
/// </summary>
public class InteractionZone_Quest : MonoBehaviour
{
    private NPCController            npcController;
    private MrLedgerController       mrLedger;
    private SpecialistNPCController  specialist;

    void Start()
    {
        npcController = GetComponentInParent<NPCController>();
        mrLedger      = GetComponentInParent<MrLedgerController>();
        specialist    = GetComponentInParent<SpecialistNPCController>();
    }

    void OnTriggerEnter(Collider other)
    {
        if (!other.CompareTag("Player")) return;

        npcController?.SetPlayerInRange(true);
        DialogManager.Instance?.ShowPrompt(true);

        mrLedger?.OnPlayerEnter();
        specialist?.OnPlayerEnter();
    }

    void OnTriggerExit(Collider other)
    {
        if (!other.CompareTag("Player")) return;

        npcController?.SetPlayerInRange(false);
        DialogManager.Instance?.ShowPrompt(false);

        mrLedger?.OnPlayerExit();
        specialist?.OnPlayerExit();
    }
}
```

`MrLedgerController.cs` — main quest-giver. First visit auto-triggers; picks intro/revisit/allDone dialog; on end → `QuestManager.NotifyMrLedgerMet()`:
```csharp
using UnityEngine;

/// <summary>
/// ABM Academy — Mr. Ledger (Main NPC) Controller.
/// Attach alongside NPCController on the MrLedgerNPC GameObject.
/// </summary>
[RequireComponent(typeof(NPCController))]
public class MrLedgerController : MonoBehaviour
{
    [Header("Dialogue — create via Right-click > Create > NPC > Dialog")]
    public NPCDialog introDialog;    // First visit
    public NPCDialog revisitDialog;  // After first talk, specialists not all done
    public NPCDialog allDoneDialog;  // After all 6 specialists complete

    [Header("Quest Markers — child GameObjects")]
    public GameObject questMarker;      // "!" before player talks
    public GameObject completedMarker;  // "✓" after player talks

    [Header("Auto-trigger Settings")]
    [Tooltip("Delay in seconds before dialogue auto-fires on first entry")]
    public float autoTriggerDelay = 0.8f;

    private NPCController npcController;
    private bool playerInRange     = false;
    private bool hasMetOnce        = false;
    private bool isTalking         = false;

    void Awake()
    {
        npcController = GetComponent<NPCController>();
    }

    void Start()
    {
        UpdateMarkers();
    }

    void Update()
    {
        // Revisit — player presses E after first meeting
        if (playerInRange && hasMetOnce && !isTalking
            && Input.GetKeyDown(KeyCode.E))
        {
            StartDialogue();
        }
    }

    public void OnPlayerEnter()
    {
        playerInRange = true;

        // First visit only: auto-fire after short delay
        if (!hasMetOnce && !isTalking)
            Invoke(nameof(StartDialogue), autoTriggerDelay);
    }

    public void OnPlayerExit()
    {
        playerInRange = false;
        CancelInvoke(nameof(StartDialogue));
    }

    void StartDialogue()
    {
        if (!playerInRange || isTalking || DialogManager.Instance == null) return;

        isTalking = true;

        var anim = GetComponent<Animator>();
        if (anim != null) anim.SetBool("Wave", true);

        DialogManager.Instance.StartDialog(PickDialog(), OnDialogueEnd);
    }

    NPCDialog PickDialog()
    {
        if (QuestManager.Instance != null && QuestManager.Instance.AllDone()
            && allDoneDialog != null)
            return allDoneDialog;

        if (hasMetOnce && revisitDialog != null)
            return revisitDialog;

        return introDialog;
    }

    void OnDialogueEnd()
    {
        isTalking  = false;
        hasMetOnce = true;

        var anim = GetComponent<Animator>();
        if (anim != null) anim.SetBool("Wave", false);

        // Notify QuestManager — unlocks specialist NPCs and shows their pins
        QuestManager.Instance?.NotifyMrLedgerMet();

        UpdateMarkers();
    }

    void UpdateMarkers()
    {
        bool met = hasMetOnce ||
                   (QuestManager.Instance != null && QuestManager.Instance.IsMrLedgerMet());

        if (questMarker     != null) questMarker.SetActive(!met);
        if (completedMarker != null) completedMarker.SetActive(met);
    }
}
```

`SpecialistNPCController.cs` — one per subject. Unlocks via `QuestManager.onMrLedgerMet`; after briefing → `taskPanel.NotifyDialogComplete(npcID)`:
```csharp
using UnityEngine;

/// <summary>
/// ABM Academy — Specialist NPC Controller (Final).
/// After dialog ends → notifies TaskPanel to show [Start Quiz] button.
/// </summary>
[RequireComponent(typeof(NPCController))]
public class SpecialistNPCController : MonoBehaviour
{
    [Header("Identity")]
    [Tooltip("fabm | bmath | bfin | org | mkt | bes")]
    public string npcID;
    public string displayName;
    public int coinsOnComplete = 40;

    [Header("Dialogue")]
    public NPCDialog briefingDialog;
    public NPCDialog revisitDialog;

    [Header("Quest Markers — child GameObjects")]
    public GameObject lockedMarker;
    public GameObject questMarker;
    public GameObject completedMarker;

    [Header("Task Panel Reference")]
    [Tooltip("Drag the TaskPanel GameObject here")]
    public TaskPanel taskPanel;

    private NPCController npcController;
    private bool isUnlocked = false;
    private bool isComplete = false;
    private bool dialogDone = false;
    private bool playerInRange = false;
    private bool isTalking = false;

    void Awake()
    {
        npcController = GetComponent<NPCController>();
    }

    void Start()
    {
        if (QuestManager.Instance != null && QuestManager.Instance.IsMrLedgerMet())
            isUnlocked = true;

        if (QuestManager.Instance != null && QuestManager.Instance.IsComplete(npcID))
        {
            isComplete = true;
            dialogDone = true;
        }

        if (QuestManager.Instance != null)
            QuestManager.Instance.onMrLedgerMet.AddListener(Unlock);

        UpdateMarkers();
    }

    void OnDestroy()
    {
        if (QuestManager.Instance != null)
            QuestManager.Instance.onMrLedgerMet.RemoveListener(Unlock);
    }

    void Update()
    {
        if (!playerInRange || !isUnlocked || isTalking) return;
        if (Input.GetKeyDown(KeyCode.E))
            StartDialogue();
    }

    public void OnPlayerEnter() => playerInRange = true;
    public void OnPlayerExit() => playerInRange = false;

    void StartDialogue()
    {
        if (DialogManager.Instance == null || isTalking) return;

        isTalking = true;

        var anim = GetComponent<Animator>();
        if (anim != null) anim.SetBool("Wave", true);

        NPCDialog toPlay = (dialogDone && revisitDialog != null)
            ? revisitDialog : briefingDialog;

        DialogManager.Instance.StartDialog(toPlay, OnDialogueEnd);
    }

    void OnDialogueEnd()
    {
        isTalking = false;

        var anim = GetComponent<Animator>();
        if (anim != null) anim.SetBool("Wave", false);

        if (!dialogDone)
        {
            dialogDone = true;

            if (taskPanel != null)
                taskPanel.NotifyDialogComplete(npcID);
            else
                Debug.LogWarning($"[SpecialistNPC] TaskPanel not assigned on {displayName}!");
        }
    }

    public void MarkComplete()
    {
        if (isComplete) return;
        isComplete = true;
        UpdateMarkers();
    }

    void Unlock()
    {
        isUnlocked = true;
        UpdateMarkers();
        Debug.Log($"[SpecialistNPC] {displayName} unlocked.");
    }

    void UpdateMarkers()
    {
        if (lockedMarker != null) lockedMarker.SetActive(!isUnlocked);
        if (questMarker != null) questMarker.SetActive(isUnlocked && !isComplete);
        if (completedMarker != null) completedMarker.SetActive(isComplete);
    }
}
```

### Quiz UI — `Assets/Scripts/UI/Quiz/`

`TaskPanel.cs` — on-screen quest tracker (Phase 1 Mr. Ledger / Phase 2 specialists). Wires Find→Waypoint, Start→`LoadQuiz`; on return runs `HandleQuizReturn`:
```csharp
using UnityEngine;
using UnityEngine.UI;
using TMPro;
using System.Collections.Generic;

/// <summary>
/// ABM Academy — Task Panel (Manual Entry Version).
/// Works with manually placed EntryRoot GameObjects in the Content.
/// </summary>
public class TaskPanel : MonoBehaviour
{
    [Header("Panel Root")]
    public CanvasGroup panelCanvasGroup;
    public Button collapseButton;
    public TMP_Text collapseButtonLabel;

    [Header("Phase 1 — Mr. Ledger")]
    public GameObject phase1Panel;
    public TMP_Text phase1StatusIcon;
    public TMP_Text phase1Label;
    public Button findLedgerButton;

    [Header("Phase 2 — Specialists")]
    public GameObject phase2Panel;

    [Header("Manual Entries — drag all 6 EntryRoot GOs here in order")]
    public TaskPanelEntry[] manualEntries = new TaskPanelEntry[6];

    [Header("Waypoint System")]
    public WaypointSystem waypointSystem;

    [Header("Mr. Ledger World Reference")]
    public Transform mrLedgerTransform;

    [Header("Specialist NPC World References — same order as entries")]
    public Transform[] specialistTransforms = new Transform[6];

    // Order must match manualEntries order
    private readonly string[] npcIDs =
    {
        "fabm", "bmath", "bfin", "org", "mkt", "bes"
    };

    private readonly string[] subjectNames =
    {
        "Fundamentals of Accountancy",
        "Business Math",
        "Business Finance",
        "Organization & Management",
        "Principles of Marketing",
        "Business Enterprise Sim"
    };

    private bool isCollapsed = false;

    void Start()
    {
        collapseButton?.onClick.AddListener(ToggleCollapse);
        findLedgerButton?.onClick.AddListener(OnFindLedgerPressed);

        InitEntries();

        if (QuestManager.Instance != null)
        {
            QuestManager.Instance.onMrLedgerMet.AddListener(OnMrLedgerMet);
            QuestManager.Instance.onAllSpecialistsComplete.AddListener(OnAllDone);
        }

        if (phase2Panel != null)
            phase2Panel.SetActive(false);

        RestoreState();

        if (QuizSceneLoader.HasPendingResult)
            HandleQuizReturn();
    }

    void OnDestroy()
    {
        if (QuestManager.Instance != null)
        {
            QuestManager.Instance.onMrLedgerMet.RemoveListener(OnMrLedgerMet);
            QuestManager.Instance.onAllSpecialistsComplete.RemoveListener(OnAllDone);
        }
    }

    void InitEntries()
    {
        for (int i = 0; i < manualEntries.Length; i++)
        {
            if (manualEntries[i] == null) continue;

            Transform worldPos = i < specialistTransforms.Length
                ? specialistTransforms[i] : null;

            string capturedID = npcIDs[i];
            string capturedSubject = subjectNames[i];
            string capturedName = manualEntries[i].nameLabel != null
                ? manualEntries[i].nameLabel.text : capturedID;
            Transform capturedPos = worldPos;

            manualEntries[i].npcID = capturedID;
            manualEntries[i].subjectName = capturedSubject;
            manualEntries[i].npcWorldTransform = worldPos;

            manualEntries[i].findButton.onClick.RemoveAllListeners();
            manualEntries[i].findButton.onClick.AddListener(() =>
                waypointSystem?.SetWaypoint(capturedPos, capturedName));

            manualEntries[i].startButton.onClick.RemoveAllListeners();
            manualEntries[i].startButton.onClick.AddListener(() =>
                QuizSceneLoader.LoadQuiz(capturedID, capturedSubject));

            manualEntries[i].SetState_Locked();
        }
    }

    void RestoreState()
    {
        if (QuestManager.Instance == null) return;

        if (QuestManager.Instance.IsMrLedgerMet())
            OnMrLedgerMet();

        for (int i = 0; i < manualEntries.Length; i++)
        {
            if (manualEntries[i] == null) continue;
            if (QuestManager.Instance.IsComplete(npcIDs[i]))
                manualEntries[i].SetState_Complete();
        }
    }

    void OnMrLedgerMet()
    {
        if (phase1StatusIcon != null)
        {
            phase1StatusIcon.text = "✓";
            phase1StatusIcon.color = new Color(0.22f, 0.78f, 0.45f);
        }
        if (phase1Label != null)
        {
            phase1Label.text = "Mr. Ledger — Done!";
            phase1Label.color = new Color(0.22f, 0.78f, 0.45f);
        }
        if (findLedgerButton != null)
            findLedgerButton.gameObject.SetActive(false);

        if (phase2Panel != null)
            phase2Panel.SetActive(true);

        for (int i = 0; i < manualEntries.Length; i++)
        {
            if (manualEntries[i] == null) continue;
            if (QuestManager.Instance != null
                && !QuestManager.Instance.IsComplete(npcIDs[i]))
                manualEntries[i].SetState_Available();
        }

        waypointSystem?.ClearWaypoint();
    }

    void OnAllDone()
    {
        Debug.Log("[TaskPanel] All specialists complete!");
    }

    public void NotifyDialogComplete(string npcID)
    {
        var entry = GetEntry(npcID);
        if (entry != null && !entry.IsQuizDone)
            entry.SetState_DialogDone();
    }

    void OnFindLedgerPressed()
    {
        waypointSystem?.SetWaypoint(mrLedgerTransform, "Mr. Ledger");
    }

    void HandleQuizReturn()
    {
        QuizSceneLoader.ConsumeResult(
            out string npcID,
            out int score,
            out int totalQ,
            out int coinsEarned);

        if (coinsEarned > 0)
            QuestManager.Instance?.AddCoins(coinsEarned);

        QuestManager.Instance?.NotifySpecialistComplete(npcID, 0);

        var entry = GetEntry(npcID);
        if (entry != null) entry.SetState_Complete();

        Debug.Log($"[TaskPanel] Quiz return: {npcID} {score}/{totalQ} +{coinsEarned} coins");
    }

    void ToggleCollapse()
    {
        isCollapsed = !isCollapsed;

        if (collapseButtonLabel != null)
            collapseButtonLabel.text = isCollapsed ? "+" : "−";

        if (phase1Panel != null)
            phase1Panel.SetActive(!isCollapsed);

        if (phase2Panel != null)
            phase2Panel.SetActive(!isCollapsed
                && QuestManager.Instance != null
                && QuestManager.Instance.IsMrLedgerMet());
    }

    TaskPanelEntry GetEntry(string npcID)
    {
        for (int i = 0; i < npcIDs.Length; i++)
            if (npcIDs[i] == npcID && i < manualEntries.Length)
                return manualEntries[i];
        return null;
    }
}
```

`TaskPanelEntry.cs` — one specialist row with four visual states:
```csharp
using UnityEngine;
using UnityEngine.UI;
using TMPro;

/// <summary>
/// ABM Academy — Task Panel Entry. Attach to each EntryRoot GameObject in Content.
/// Fields set by TaskPanel.cs at runtime — just wire the UI references.
/// </summary>
public class TaskPanelEntry : MonoBehaviour
{
    [HideInInspector] public string npcID;
    [HideInInspector] public string displayName;
    [HideInInspector] public string subjectName;
    [HideInInspector] public Transform npcWorldTransform;

    [Header("Wire these in Inspector")]
    public TMP_Text statusIcon;
    public TMP_Text nameLabel;
    public Button findButton;
    public Button startButton;
    public GameObject doneLabel;

    private bool dialogDone = false;
    private bool quizDone = false;

    public bool IsDialogDone => dialogDone;
    public bool IsQuizDone => quizDone;

    /// Before Mr. Ledger is met — grayed out, no buttons
    public void SetState_Locked()
    {
        dialogDone = false;
        quizDone = false;

        if (statusIcon != null) { statusIcon.text = "○"; statusIcon.color = Color.gray; }
        if (nameLabel != null) nameLabel.color = Color.gray;
        if (findButton != null) findButton.gameObject.SetActive(false);
        if (startButton != null) startButton.gameObject.SetActive(false);
        if (doneLabel != null) doneLabel.SetActive(false);
    }

    /// Mr. Ledger met — player can find this specialist
    public void SetState_Available()
    {
        if (statusIcon != null) { statusIcon.text = "○"; statusIcon.color = Color.white; }
        if (nameLabel != null) nameLabel.color = Color.white;
        if (findButton != null) findButton.gameObject.SetActive(true);
        if (startButton != null) startButton.gameObject.SetActive(false);
        if (doneLabel != null) doneLabel.SetActive(false);
    }

    /// Dialog done — show Start Quiz button
    public void SetState_DialogDone()
    {
        dialogDone = true;

        if (statusIcon != null) { statusIcon.text = "○"; statusIcon.color = new Color(1f, 0.85f, 0.2f); }
        if (nameLabel != null) nameLabel.color = Color.white;
        if (findButton != null) findButton.gameObject.SetActive(false);
        if (startButton != null) startButton.gameObject.SetActive(true);
        if (doneLabel != null) doneLabel.SetActive(false);
    }

    /// Quiz complete — show done state
    public void SetState_Complete()
    {
        dialogDone = true;
        quizDone = true;

        Color green = new Color(0.22f, 0.78f, 0.45f);
        if (statusIcon != null) { statusIcon.text = "✓"; statusIcon.color = green; }
        if (nameLabel != null) nameLabel.color = green;
        if (findButton != null) findButton.gameObject.SetActive(false);
        if (startButton != null) startButton.gameObject.SetActive(false);
        if (doneLabel != null) doneLabel.SetActive(true);
    }
}
```

`QuizUI.cs` — the quiz screen (used by both quiz paths). Loads questions, colors answers, per-question feedback, records results, fades:
```csharp
using UnityEngine;
using UnityEngine.UI;
using TMPro;
using System.Collections;
using System.Collections.Generic;

/// <summary>
/// ABM Academy — Quiz UI Controller. Attach to the QuizPanel GameObject.
/// </summary>
public class QuizUI : MonoBehaviour
{
    [Header("Header")]
    public Image subjectBadge;
    public TMP_Text subjectLabel;
    public TMP_Text progressText;

    [Header("Question")]
    public TMP_Text questionText;

    [Header("Choices — assign A B C D in order")]
    public Button[] choiceButtons = new Button[4];
    public TMP_Text[] choiceLabels = new TMP_Text[4];
    public Image[] choiceImages = new Image[4];  // backgrounds for color feedback

    [Header("Feedback")]
    public GameObject feedbackPanel;
    public TMP_Text feedbackIcon;   // "✓" or "✗"
    public TMP_Text feedbackText;   // explanation

    [Header("Continue")]
    public Button continueButton;
    public TMP_Text continueLabel;

    [Header("Panel Animation")]
    public CanvasGroup canvasGroup;
    public float fadeSpeed = 0.3f;

    [Header("Colors")]
    public Color correctColor = new Color(0.22f, 0.60f, 0.29f); // green
    public Color wrongColor = new Color(0.75f, 0.22f, 0.22f); // red
    public Color neutralColor = new Color(0.20f, 0.20f, 0.30f); // default button bg
    public Color feedbackCorrectBg = new Color(0.18f, 0.45f, 0.22f);
    public Color feedbackWrongBg = new Color(0.55f, 0.15f, 0.15f);

    private QuizData quizData;
    private int questionIndex;
    private System.Action<bool> onAnswerCallback;
    private System.Action onFinishedCallback;
    private bool hasAnswered;
    private List<QuizResultsUI.ResultEntry> resultEntries = new List<QuizResultsUI.ResultEntry>();

    [Header("Results Screen")]
    public QuizResultsUI resultsUI;   // assign QuizResultsUI component

    // Called by QuizManager.StartQuiz()
    public void OpenQuiz(QuizData data, System.Action<bool> onAnswer, System.Action onFinished)
    {
        quizData = data;
        questionIndex = 0;
        onAnswerCallback = onAnswer;
        onFinishedCallback = onFinished;
        resultEntries.Clear();

        if (subjectBadge != null) subjectBadge.color = data.subjectColor;
        if (subjectLabel != null) subjectLabel.text = data.subjectName;

        gameObject.SetActive(true);
        feedbackPanel.SetActive(false);
        continueButton.gameObject.SetActive(false);

        StartCoroutine(FadeIn());
        LoadQuestion(questionIndex);
    }

    void LoadQuestion(int index)
    {
        if (index >= quizData.questions.Length) return;

        hasAnswered = false;
        var q = quizData.questions[index];

        progressText.text = $"Question {index + 1} of {quizData.questions.Length}";
        questionText.text = q.questionText;

        feedbackPanel.SetActive(false);
        continueButton.gameObject.SetActive(false);

        for (int i = 0; i < choiceButtons.Length; i++)
        {
            int capturedIndex = i; // capture for lambda
            choiceLabels[i].text = $"{ChoiceLetter(i)})  {q.choices[i]}";

            if (choiceImages[i] != null)
                choiceImages[i].color = neutralColor;

            choiceButtons[i].interactable = true;
            choiceButtons[i].onClick.RemoveAllListeners();
            choiceButtons[i].onClick.AddListener(() => OnChoiceSelected(capturedIndex));
        }
    }

    void OnChoiceSelected(int selectedIndex)
    {
        if (hasAnswered) return;
        hasAnswered = true;

        var q = quizData.questions[questionIndex];
        bool correct = selectedIndex == q.correctIndex;

        foreach (var btn in choiceButtons)
            btn.interactable = false;

        if (choiceImages[q.correctIndex] != null)
            choiceImages[q.correctIndex].color = correctColor;

        if (!correct && choiceImages[selectedIndex] != null)
            choiceImages[selectedIndex].color = wrongColor;

        feedbackPanel.SetActive(true);
        if (subjectBadge != null)
            feedbackPanel.GetComponent<Image>().color =
                correct ? feedbackCorrectBg : feedbackWrongBg;

        feedbackIcon.text = correct ? "✓  Correct!" : "✗  Incorrect";
        feedbackText.text = q.explanation;

        resultEntries.Add(new QuizResultsUI.ResultEntry
        {
            questionText = q.questionText,
            yourAnswer = q.choices[selectedIndex],
            correctAnswer = q.choices[q.correctIndex],
            wasCorrect = correct
        });

        onAnswerCallback?.Invoke(correct);

        bool isLast = questionIndex >= quizData.questions.Length - 1;
        continueLabel.text = isLast ? "See Results" : "Next Question";
        continueButton.gameObject.SetActive(true);
        continueButton.onClick.RemoveAllListeners();
        continueButton.onClick.AddListener(isLast ? OnLastContinue : OnNextContinue);
    }

    void OnNextContinue()
    {
        questionIndex++;
        LoadQuestion(questionIndex);
    }

    void OnLastContinue()
    {
        StartCoroutine(FadeOut(() =>
        {
            gameObject.SetActive(false);
            onFinishedCallback?.Invoke();
        }));
    }

    public void ShowResults(int correct, int total, int coinsEarned,
                            bool firstTime, System.Action onDismiss)
    {
        resultsUI?.Show(correct, total, coinsEarned, firstTime,
                        quizData.subjectName, quizData.subjectColor,
                        resultEntries, onDismiss);
    }

    string ChoiceLetter(int i)
    {
        switch (i)
        {
            case 0: return "A";
            case 1: return "B";
            case 2: return "C";
            case 3: return "D";
            default: return "?";
        }
    }

    IEnumerator FadeIn()
    {
        if (canvasGroup == null) yield break;
        canvasGroup.alpha = 0f;
        float elapsed = 0f;
        while (elapsed < fadeSpeed)
        {
            elapsed += Time.deltaTime;
            canvasGroup.alpha = Mathf.Lerp(0f, 1f, elapsed / fadeSpeed);
            yield return null;
        }
        canvasGroup.alpha = 1f;
    }

    IEnumerator FadeOut(System.Action onDone)
    {
        if (canvasGroup == null) { onDone?.Invoke(); yield break; }
        float elapsed = 0f;
        while (elapsed < fadeSpeed)
        {
            elapsed += Time.deltaTime;
            canvasGroup.alpha = Mathf.Lerp(1f, 0f, elapsed / fadeSpeed);
            yield return null;
        }
        canvasGroup.alpha = 0f;
        onDone?.Invoke();
    }
}
```

`QuizResultsUI.cs` — end-of-quiz summary with score, grade, coins panel, review list, retry/continue:
```csharp
using UnityEngine;
using UnityEngine.UI;
using TMPro;
using System.Collections;
using System.Collections.Generic;

/// <summary>
/// ABM Academy — Quiz Results Screen. Shown after all questions answered.
/// </summary>
public class QuizResultsUI : MonoBehaviour
{
    [System.Serializable]
    public class ResultEntry
    {
        public string questionText;
        public string yourAnswer;
        public string correctAnswer;
        public bool wasCorrect;
    }

    [Header("Header")]
    public TMP_Text subjectLabel;
    public Image subjectBadge;

    [Header("Score")]
    public TMP_Text scoreText;      // "2 / 3 Correct"
    public TMP_Text gradeText;      // "Great Job!" / "Keep Practicing!"

    [Header("Coins")]
    public GameObject coinsPanel;
    public TMP_Text coinsText;    // "+30 Coins Earned!"

    [Header("Review List")]
    public Transform reviewContainer;
    public GameObject reviewItemPrefab;

    [Header("Buttons")]
    public Button retryButton;
    public Button continueButton;

    [Header("Panel")]
    public CanvasGroup canvasGroup;
    public float fadeSpeed = 0.3f;

    [Header("Colors")]
    public Color correctColor = new Color(0.22f, 0.60f, 0.29f);
    public Color wrongColor = new Color(0.75f, 0.22f, 0.22f);

    private System.Action onDismissCallback;
    private System.Action onRetryCallback;

    // Called by QuizUI.ShowResults()
    public void Show(int correct, int total, int coinsEarned, bool firstTime,
                     string subject, Color subjectColor,
                     List<ResultEntry> entries, System.Action onDismiss)
    {
        onDismissCallback = onDismiss;

        if (subjectLabel != null) subjectLabel.text = subject;
        if (subjectBadge != null) subjectBadge.color = subjectColor;

        scoreText.text = $"{correct} / {total} Correct";
        gradeText.text = GetGradeMessage(correct, total);

        bool showCoins = coinsEarned > 0 && firstTime;
        if (coinsPanel != null) coinsPanel.SetActive(showCoins);
        if (coinsText != null) coinsText.text = $"+{coinsEarned} Coins Earned!";

        BuildReviewList(entries);

        bool perfect = correct == total;
        if (retryButton != null)
        {
            retryButton.gameObject.SetActive(!perfect);
            retryButton.onClick.RemoveAllListeners();
            retryButton.onClick.AddListener(OnRetryPressed);
        }

        continueButton.onClick.RemoveAllListeners();
        continueButton.onClick.AddListener(OnContinuePressed);
        continueButton.GetComponentInChildren<TMP_Text>().text =
            perfect ? "Continue  ✓" : "Continue";

        gameObject.SetActive(true);
        StartCoroutine(FadeIn());
    }

    void BuildReviewList(List<ResultEntry> entries)
    {
        if (reviewContainer == null || reviewItemPrefab == null) return;

        foreach (Transform child in reviewContainer)
            Destroy(child.gameObject);

        foreach (var entry in entries)
        {
            GameObject item = Instantiate(reviewItemPrefab, reviewContainer);

            SetChildText(item, "StatusIcon", entry.wasCorrect ? "✓" : "✗");
            SetChildText(item, "QuestionText", entry.questionText);
            SetChildText(item, "YourAnswer", $"Your answer: {entry.yourAnswer}");
            SetChildText(item, "CorrectAnswer",
                entry.wasCorrect ? "" : $"Correct: {entry.correctAnswer}");

            var icon = item.transform.Find("StatusIcon")?.GetComponent<TMP_Text>();
            if (icon != null)
                icon.color = entry.wasCorrect ? correctColor : wrongColor;

            var correctLine = item.transform.Find("CorrectAnswer")?.gameObject;
            if (correctLine != null)
                correctLine.SetActive(!entry.wasCorrect);
        }
    }

    void SetChildText(GameObject parent, string childName, string text)
    {
        var child = parent.transform.Find(childName);
        if (child != null)
        {
            var tmp = child.GetComponent<TMP_Text>();
            if (tmp != null) tmp.text = text;
        }
    }

    string GetGradeMessage(int correct, int total)
    {
        float ratio = total > 0 ? (float)correct / total : 0f;
        if (ratio >= 1f) return "Perfect Score! Outstanding!";
        if (ratio >= 0.67f) return "Great Job! Keep it up!";
        if (ratio >= 0.33f) return "Not bad — review and try again!";
        return "Keep studying — you can do it!";
    }

    void OnContinuePressed()
    {
        StartCoroutine(FadeOut(() =>
        {
            gameObject.SetActive(false);
            onDismissCallback?.Invoke();
        }));
    }

    void OnRetryPressed()
    {
        StartCoroutine(FadeOut(() =>
        {
            gameObject.SetActive(false);
            onDismissCallback?.Invoke();
        }));
    }

    IEnumerator FadeIn()
    {
        if (canvasGroup == null) yield break;
        canvasGroup.alpha = 0f;
        float elapsed = 0f;
        while (elapsed < fadeSpeed)
        {
            elapsed += Time.deltaTime;
            canvasGroup.alpha = Mathf.Lerp(0f, 1f, elapsed / fadeSpeed);
            yield return null;
        }
        canvasGroup.alpha = 1f;
    }

    IEnumerator FadeOut(System.Action onDone)
    {
        if (canvasGroup == null) { onDone?.Invoke(); yield break; }
        float elapsed = 0f;
        while (elapsed < fadeSpeed)
        {
            elapsed += Time.deltaTime;
            canvasGroup.alpha = Mathf.Lerp(1f, 0f, elapsed / fadeSpeed);
            yield return null;
        }
        canvasGroup.alpha = 0f;
        onDone?.Invoke();
    }
}
```

`WaypointSystem.cs` — animated NavMesh arrow trail + bobbing pin from player to a target. Double-buffered path, pooled quad segments, scroll/pulse/fade. Includes internal `SharedQuadMesh`:
```csharp
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.AI;

/// <summary>
/// ABM Academy — WaypointSystem with NavMesh Pathfinding Trail.
/// </summary>
public class WaypointSystem : MonoBehaviour
{
    [Header("Trail Visual")]
    public Material arrowMaterial;
    public Color trailColor = new Color(0.0f, 0.72f, 1.0f, 0.92f);
    public Color glowColor = new Color(0.4f, 0.95f, 1.0f, 0.55f);
    public float arrowWidth = 0.7f;
    public float segmentLength = 1.0f;
    [Range(0f, 0.8f)] public float arrowGap = 0.3f;
    public float groundOffset = 0.04f;
    public int maxSegments = 50;
    public float scrollSpeed = 3.0f;
    public float pulseSpeed = 2.2f;
    public float fadeOutDist = 2.5f;

    [Header("NavMesh Sampling")]
    public float pathRefreshInterval = 0.2f;
    public float navSampleRadius = 3.0f;

    [Header("Pin Marker")]
    public GameObject pinMarker;
    public float pinHeight = 2.5f;
    public float pinBobAmount = 0.2f;
    public float pinBobSpeed = 1.6f;

    [Header("Player Reference (auto-resolved via 'Player' tag)")]
    public Transform playerTransform;

    private Transform targetTransform;
    private Vector3 targetPosition;
    private bool hasTarget = false;
    private bool useTransform = false;

    private NavMeshPath navPath;
    private readonly List<Vector3> stablePath = new List<Vector3>(64);
    private readonly List<Vector3> pendingPath = new List<Vector3>(64);

    private readonly List<GameObject> segPool = new List<GameObject>(64);
    private readonly List<MeshRenderer> segRends = new List<MeshRenderer>(64);

    private MaterialPropertyBlock mpb;

    private float scrollAcc = 0f;
    private float pulseTimer = 0f;
    private float pathTimer = 0f;

    private static readonly int ColorID = Shader.PropertyToID("_Color");
    private static readonly int BaseColorID = Shader.PropertyToID("_BaseColor");

    void Awake()
    {
        navPath = new NavMeshPath();
        mpb = new MaterialPropertyBlock();
        if (pinMarker != null) pinMarker.SetActive(false);
    }

    void Start()
    {
        ResolvePlayer();
    }

    void Update()
    {
        if (playerTransform == null) ResolvePlayer();
        if (!hasTarget) return;

        if (useTransform && targetTransform != null)
            targetPosition = targetTransform.position;

        if (pinMarker != null && pinMarker.activeSelf)
        {
            float bob = Mathf.Sin(Time.time * pinBobSpeed) * pinBobAmount;
            pinMarker.transform.position = targetPosition + Vector3.up * (pinHeight + bob);
        }

        pulseTimer += pulseSpeed * Time.deltaTime;

        float stride = segmentLength * (1f + arrowGap);
        scrollAcc = (scrollAcc + scrollSpeed * Time.deltaTime) % stride;

        pathTimer -= Time.deltaTime;
        if (pathTimer <= 0f)
        {
            pathTimer = pathRefreshInterval;
            RecalculatePath();
        }

        DrawTrail();
    }

    public void SetWaypoint(Transform target, string label = "")
    {
        if (target == null) { ClearWaypoint(); return; }
        targetTransform = target;
        targetPosition = target.position;
        useTransform = true;
        hasTarget = true;
        stablePath.Clear();
        pathTimer = 0f;
        ShowPin();
    }

    public void SetWaypoint(Vector3 position, string label = "")
    {
        targetPosition = position;
        targetTransform = null;
        useTransform = false;
        hasTarget = true;
        stablePath.Clear();
        pathTimer = 0f;
        ShowPin();
    }

    public void ClearWaypoint()
    {
        hasTarget = false;
        stablePath.Clear();
        pendingPath.Clear();
        HideAllSegments();
        if (pinMarker != null) pinMarker.SetActive(false);
    }

    void RecalculatePath()
    {
        pendingPath.Clear();
        if (playerTransform == null) return;

        Vector3 from = playerTransform.position;
        Vector3 to = targetPosition;

        if (!NavMesh.SamplePosition(from, out NavMeshHit hFrom, navSampleRadius, NavMesh.AllAreas)) return;
        if (!NavMesh.SamplePosition(to, out NavMeshHit hTo, navSampleRadius, NavMesh.AllAreas)) return;

        NavMesh.CalculatePath(hFrom.position, hTo.position, NavMesh.AllAreas, navPath);

        if (navPath.status == NavMeshPathStatus.PathInvalid) return;
        if (navPath.corners == null || navPath.corners.Length < 2) return;

        foreach (var c in navPath.corners)
            pendingPath.Add(c);

        stablePath.Clear();
        stablePath.AddRange(pendingPath);
    }

    void DrawTrail()
    {
        if (stablePath.Count < 2)
        {
            HideAllSegments();
            return;
        }

        float totalLen = PathLength(stablePath);
        if (totalLen < 0.3f) { HideAllSegments(); return; }

        float stride = segmentLength * (1f + arrowGap);
        float pulse = Mathf.Sin(pulseTimer) * 0.5f + 0.5f;
        Color col = Color.Lerp(trailColor, trailColor + glowColor, pulse);

        int drawn = 0;
        float dist = scrollAcc;

        while (dist < totalLen && drawn < maxSegments)
        {
            if (!SamplePath(stablePath, dist, out Vector3 pos, out Vector3 fwd))
                break;

            float remaining = totalLen - dist;
            float alphaFar = remaining < fadeOutDist
                ? Mathf.Clamp01(remaining / fadeOutDist) : 1f;

            float alphaIn = Mathf.Clamp01(dist / stride);
            float alpha = alphaFar * alphaIn;

            EnsureSegment(drawn);

            Quaternion rot = Quaternion.LookRotation(fwd, Vector3.up)
                           * Quaternion.Euler(90f, 0f, 0f);

            pos.y = groundOffset;
            segPool[drawn].transform.SetPositionAndRotation(pos, rot);
            segPool[drawn].transform.localScale = new Vector3(arrowWidth, segmentLength, 1f);
            segPool[drawn].SetActive(true);

            Color c = col;
            c.a *= alpha;
            segRends[drawn].GetPropertyBlock(mpb);
            mpb.SetColor(ColorID, c);
            mpb.SetColor(BaseColorID, c);
            segRends[drawn].SetPropertyBlock(mpb);

            dist += stride;
            drawn++;
        }

        for (int i = drawn; i < segPool.Count; i++)
            segPool[i].SetActive(false);
    }

    float PathLength(List<Vector3> pts)
    {
        float len = 0f;
        for (int i = 1; i < pts.Count; i++)
            len += Vector3.Distance(pts[i - 1], pts[i]);
        return len;
    }

    bool SamplePath(List<Vector3> pts, float dist, out Vector3 pos, out Vector3 fwd)
    {
        pos = Vector3.zero;
        fwd = Vector3.forward;
        float acc = 0f;
        for (int i = 1; i < pts.Count; i++)
        {
            float seg = Vector3.Distance(pts[i - 1], pts[i]);
            if (acc + seg >= dist)
            {
                float t = seg > 0.0001f ? (dist - acc) / seg : 0f;
                pos = Vector3.Lerp(pts[i - 1], pts[i], t);
                fwd = (pts[i] - pts[i - 1]).normalized;
                if (fwd.sqrMagnitude < 0.001f) fwd = Vector3.forward;
                return true;
            }
            acc += seg;
        }
        return false;
    }

    void EnsureSegment(int index)
    {
        while (segPool.Count <= index)
        {
            var go = BuildSegmentGO();
            segPool.Add(go);
            segRends.Add(go.GetComponent<MeshRenderer>());
        }
    }

    void HideAllSegments()
    {
        foreach (var s in segPool) s.SetActive(false);
    }

    GameObject BuildSegmentGO()
    {
        var go = new GameObject("NavTrailArrow") { layer = gameObject.layer };
        go.transform.SetParent(transform, false);

        var mf = go.AddComponent<MeshFilter>();
        mf.sharedMesh = SharedQuadMesh.Get();

        var mr = go.AddComponent<MeshRenderer>();
        mr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
        mr.receiveShadows = false;
        mr.sharedMaterial = arrowMaterial != null ? arrowMaterial : FallbackMaterial();

        go.SetActive(false);
        return go;
    }

    void ShowPin()
    {
        if (pinMarker == null) return;
        pinMarker.SetActive(true);
        pinMarker.transform.position = targetPosition + Vector3.up * pinHeight;
    }

    void ResolvePlayer()
    {
        var go = GameObject.FindWithTag("Player");
        if (go != null) playerTransform = go.transform;
    }

    Material FallbackMaterial()
    {
        var shader = Shader.Find("Universal Render Pipeline/Unlit")
                  ?? Shader.Find("Unlit/Transparent")
                  ?? Shader.Find("Legacy Shaders/Transparent/Diffuse")
                  ?? Shader.Find("Unlit/Color");

        var mat = new Material(shader) { name = "NavTrail_Fallback" };
        mat.SetInt("_SrcBlend", (int)UnityEngine.Rendering.BlendMode.SrcAlpha);
        mat.SetInt("_DstBlend", (int)UnityEngine.Rendering.BlendMode.One);
        mat.SetInt("_ZWrite", 0);
        mat.renderQueue = 3500;
        mat.color = trailColor;
        mat.enableInstancing = true;
        return mat;
    }
}

/// Shared flat unit quad — UV mapped 0-1, lies in XZ plane.
internal static class SharedQuadMesh
{
    private static Mesh _mesh;
    public static Mesh Get()
    {
        if (_mesh != null) return _mesh;
        _mesh = new Mesh { name = "NavTrailQuad" };
        _mesh.vertices = new[] {
            new Vector3(-0.5f, 0f, -0.5f), new Vector3(0.5f, 0f, -0.5f),
            new Vector3( 0.5f, 0f,  0.5f), new Vector3(-0.5f, 0f, 0.5f)
        };
        _mesh.uv = new[] {
            new Vector2(0,0), new Vector2(1,0),
            new Vector2(1,1), new Vector2(0,1)
        };
        _mesh.triangles = new[] { 0, 2, 1, 0, 3, 2 };
        _mesh.RecalculateNormals();
        return _mesh;
    }
}
```

`TrailArrowMaterialBuilder.cs` (`[RequireComponent(WaypointSystem)]`) — procedurally generates the glowing arrow texture + additive material at runtime:
```csharp
using UnityEngine;

/// <summary>
/// ABM Academy — Trail Arrow Material Builder (Glowing Blue).
/// Generates a glowing cyan-blue arrow texture at runtime and builds a
/// transparent additive material for the WaypointSystem nav trail.
/// </summary>
[RequireComponent(typeof(WaypointSystem))]
public class TrailArrowMaterialBuilder : MonoBehaviour
{
    [Header("Texture")]
    public int textureSize = 128;
    [Range(0.05f, 0.35f)] public float shaftThickness = 0.16f;
    [Range(0.25f, 0.65f)] public float headHeight = 0.42f;
    [Range(1, 12)] public int glowRadius = 6;

    void Awake()
    {
        var ws = GetComponent<WaypointSystem>();
        if (ws.arrowMaterial != null) return;   // manually assigned — skip

        Texture2D tex = BuildArrowTexture();
        ws.arrowMaterial = BuildMaterial(tex);
    }

    Texture2D BuildArrowTexture()
    {
        int s = textureSize;
        var tex = new Texture2D(s, s, TextureFormat.RGBA32, false)
        {
            filterMode = FilterMode.Bilinear,
            wrapMode = TextureWrapMode.Clamp,
            name = "NavTrailArrow_Generated"
        };

        var mask = new float[s * s];
        float halfShaft = shaftThickness * 0.5f;
        float headStart = 1f - headHeight;

        for (int y = 0; y < s; y++)
        {
            float fy = (float)y / (s - 1);
            for (int x = 0; x < s; x++)
            {
                float fx = (float)x / (s - 1) - 0.5f;

                bool inside;
                if (fy < headStart)
                {
                    inside = Mathf.Abs(fx) <= halfShaft;
                }
                else
                {
                    float t = (fy - headStart) / headHeight;
                    float edgeX = Mathf.Lerp(0.5f, 0f, t);
                    inside = Mathf.Abs(fx) <= edgeX;
                }
                mask[y * s + x] = inside ? 1f : 0f;
            }
        }

        float[] glow = GaussianBlur(mask, s, glowRadius);

        var pixels = new Color[s * s];
        for (int i = 0; i < s * s; i++)
        {
            float core = mask[i];
            float halo = Mathf.Clamp01(glow[i]);
            float alpha = Mathf.Clamp01(core + halo * 0.75f);
            float bright = Mathf.Lerp(halo * 0.7f, 1f, core);
            pixels[i] = new Color(bright, bright, bright, alpha);
        }

        tex.SetPixels(pixels);
        tex.Apply(false, false);
        return tex;
    }

    float[] GaussianBlur(float[] src, int s, int r)
    {
        float[] tmp = BoxBlur(src, s, r);
        tmp = BoxBlur(tmp, s, r);
        return BoxBlur(tmp, s, r);
    }

    float[] BoxBlur(float[] src, int s, int r)
    {
        var dst = new float[s * s];
        float inv = 1f / ((2 * r + 1) * (2 * r + 1));
        for (int y = 0; y < s; y++)
        {
            for (int x = 0; x < s; x++)
            {
                float sum = 0f;
                for (int dy = -r; dy <= r; dy++)
                    for (int dx = -r; dx <= r; dx++)
                    {
                        int ny = Mathf.Clamp(y + dy, 0, s - 1);
                        int nx = Mathf.Clamp(x + dx, 0, s - 1);
                        sum += src[ny * s + nx];
                    }
                dst[y * s + x] = sum * inv;
            }
        }
        return dst;
    }

    Material BuildMaterial(Texture2D tex)
    {
        Shader shader =
            Shader.Find("Universal Render Pipeline/Unlit") ??
            Shader.Find("Unlit/Transparent") ??
            Shader.Find("Legacy Shaders/Transparent/Diffuse") ??
            Shader.Find("Unlit/Color");

        var mat = new Material(shader) { name = "NavTrailArrow_Mat" };

        if (mat.HasProperty("_BaseMap"))
        {
            mat.SetTexture("_BaseMap", tex);
            mat.SetFloat("_Surface", 1f);   // Transparent
            mat.SetFloat("_Blend", 0f);   // Alpha
            mat.SetFloat("_AlphaClip", 0f);
            mat.EnableKeyword("_SURFACE_TYPE_TRANSPARENT");
            mat.EnableKeyword("_ALPHAPREMULTIPLY_ON");
        }
        if (mat.HasProperty("_MainTex"))
            mat.SetTexture("_MainTex", tex);

        mat.SetInt("_SrcBlend", (int)UnityEngine.Rendering.BlendMode.SrcAlpha);
        mat.SetInt("_DstBlend", (int)UnityEngine.Rendering.BlendMode.One);  // Additive!
        mat.SetInt("_ZWrite", 0);
        mat.SetInt("_Cull", 0);   // double-sided

        mat.renderQueue = 3500;
        mat.enableInstancing = true;
        mat.doubleSidedGI = false;

        return mat;
    }
}
```

---

## 6. UI, Menus, Audio & Minimap

### `Assets/Scripts/UI/DialogManager.cs`
Singleton dialog box. Typewriter effect (skippable), Next/Close, disables `PlayerController`s while talking, restores FP cursor-lock on close.
```csharp
using UnityEngine;
using UnityEngine.UI;
using System.Collections;
using TMPro;

public class DialogManager : MonoBehaviour
{
    public static DialogManager Instance;

    [Header("UI References")]
    public GameObject interactionPrompt;
    public GameObject dialogPanel;
    public TMP_Text npcNameText;
    public TMP_Text dialogText;
    public Button nextButton;
    public TMP_Text nextButtonLabel;
    public Button closeButton;

    [Header("Typewriter Settings")]
    public float typewriterSpeed = 0.03f;

    private NPCDialog currentDialog;
    private int currentLineIndex = 0;
    private System.Action onDialogEndCallback;
    private Coroutine typewriterCoroutine;
    private bool isTyping = false;

    void Awake()
    {
        if (Instance == null) Instance = this;
        else Destroy(gameObject);
    }

    void Start()
    {
        interactionPrompt.SetActive(false);
        dialogPanel.SetActive(false);

        if (nextButtonLabel == null)
            nextButtonLabel = nextButton.GetComponentInChildren<TMP_Text>();

        if (nextButtonLabel == null)
            Debug.LogError("[DialogManager] nextButtonLabel is not assigned and could not be found on nextButton's children.", this);

        nextButton.onClick.AddListener(NextLine);
        closeButton.onClick.AddListener(CloseDialog);
    }

    public void ShowPrompt(bool show)
    {
        interactionPrompt.SetActive(show);
    }

    public void StartDialog(NPCDialog dialog, System.Action onEnd = null)
    {
        if (dialog == null)
        {
            Debug.LogError("[DialogManager] StartDialog called with a null NPCDialog. Assign the dialog asset in the Inspector.");
            return;
        }

        if (dialog.lines == null || dialog.lines.Length == 0)
        {
            Debug.LogError($"[DialogManager] NPCDialog '{dialog.name}' has no lines. Add at least one line to the asset.");
            return;
        }

        currentDialog = dialog;
        currentLineIndex = 0;
        onDialogEndCallback = onEnd;

        interactionPrompt.SetActive(false);
        dialogPanel.SetActive(true);

        npcNameText.text = dialog.npcName;

        Cursor.lockState = CursorLockMode.None;
        Cursor.visible = true;
        SetPlayerInput(false);

        ShowLine(currentLineIndex);
    }

    void ShowLine(int index)
    {
        if (typewriterCoroutine != null)
            StopCoroutine(typewriterCoroutine);

        typewriterCoroutine = StartCoroutine(
            TypewriterEffect(currentDialog.lines[index]));
    }

    IEnumerator TypewriterEffect(string line)
    {
        isTyping = true;
        dialogText.text = "";
        nextButtonLabel.text = "Skip";

        foreach (char c in line)
        {
            dialogText.text += c;
            yield return new WaitForSeconds(typewriterSpeed);
        }

        isTyping = false;
        nextButtonLabel.text =
            currentLineIndex < currentDialog.lines.Length - 1 ? "Next" : "Close";
    }

    void NextLine()
    {
        if (isTyping)
        {
            StopCoroutine(typewriterCoroutine);
            dialogText.text = currentDialog.lines[currentLineIndex];
            isTyping = false;
            nextButtonLabel.text =
                currentLineIndex < currentDialog.lines.Length - 1 ? "Next" : "Close";
            return;
        }

        currentLineIndex++;

        if (currentLineIndex < currentDialog.lines.Length)
            ShowLine(currentLineIndex);
        else
            CloseDialog();
    }

    public void CloseDialog()
    {
        if (typewriterCoroutine != null)
            StopCoroutine(typewriterCoroutine);

        dialogPanel.SetActive(false);
        SetPlayerInput(true);
        onDialogEndCallback?.Invoke();

        bool isFirstPerson = PlayerPrefs.GetInt("POVMode", 0) == 1;
        if (isFirstPerson)
        {
            Cursor.lockState = CursorLockMode.Locked;
            Cursor.visible = false;
        }
    }

    void SetPlayerInput(bool enable)
    {
        foreach (var p in FindObjectsByType<PlayerController>())
        {
            if (enable) p.EnableController();
            else        p.DisableController();
        }
    }
}
```

### `Assets/Scripts/UI/IntroPopupUI.cs`
First-run welcome popup; fades in, blocks input, on OK shows Mr. Ledger's pin. Skips if already met.
```csharp
using UnityEngine;
using UnityEngine.UI;
using TMPro;
using System.Collections;

public class IntroPopupUI : MonoBehaviour
{
    [Header("UI References")]
    public TMP_Text titleText;
    public TMP_Text messageText;
    public Button okButton;

    [Header("Fade Settings")]
    public float fadeInDuration = 0.5f;
    public float fadeOutDuration = 0.3f;

    const string TITLE =
        "Welcome to Estate Builder!";

    const string MESSAGE =
        "Before your journey begins, you must first speak with\n" +
        "<color=#FFD700><b>Mr. Ledger</b></color> — the Academy Director.\n\n" +
        "He is waiting at the <color=#FFD700><b>Academy Lobby</b></color>.\n\n" +
        "Find him and he will guide you through your quest!";

    private CanvasGroup canvasGroup;

    void Awake()
    {
        canvasGroup = GetComponent<CanvasGroup>();
        if (canvasGroup == null)
            canvasGroup = gameObject.AddComponent<CanvasGroup>();

        canvasGroup.alpha = 0f;
    }

    void Start()
    {
        if (QuestManager.Instance != null && QuestManager.Instance.IsMrLedgerMet())
        {
            gameObject.SetActive(false);
            return;
        }

        titleText.text = TITLE;
        messageText.text = MESSAGE;
        okButton.GetComponentInChildren<TMP_Text>().text = "Got it!";
        okButton.onClick.AddListener(OnOKPressed);

        SetPlayerInput(false);

        StartCoroutine(Fade(0f, 1f, fadeInDuration));
    }

    void OnOKPressed()
    {
        okButton.interactable = false;
        StartCoroutine(FadeAndClose());
    }

    IEnumerator FadeAndClose()
    {
        yield return StartCoroutine(Fade(1f, 0f, fadeOutDuration));
        gameObject.SetActive(false);

        SetPlayerInput(true);

        MinimapPinManager.Instance?.ShowMrLedgerPin();
    }

    IEnumerator Fade(float from, float to, float duration)
    {
        float elapsed = 0f;
        canvasGroup.alpha = from;
        while (elapsed < duration)
        {
            elapsed += Time.deltaTime;
            canvasGroup.alpha = Mathf.Lerp(from, to, elapsed / duration);
            yield return null;
        }
        canvasGroup.alpha = to;
    }

    void SetPlayerInput(bool enabled)
    {
        var players = FindObjectsByType<PlayerController>();
        foreach (var p in players)
        {
            if (enabled) p.EnableController();
            else p.DisableController();
        }
    }
}
```

### `Assets/Scripts/UI/IntroScreenLoader.cs`
Splash/boot loading bar → loads `"MainMenu"`.
```csharp
using System.Collections;
using UnityEngine.UI;
using UnityEngine.SceneManagement;
using UnityEngine;

public class IntroScreenLoader : MonoBehaviour
{
    public Image loadingBarFill;   // drag LoadingBarFill here
    public float loadDuration = 3f; // seconds before moving on
    void Start()
    {
        StartCoroutine(LoadGame());
    }

    IEnumerator LoadGame()
    {
        float elapsed = 0f;

        while (elapsed < loadDuration)
        {
            elapsed += Time.deltaTime;
            loadingBarFill.fillAmount = elapsed / loadDuration;
            yield return null;
        }

        loadingBarFill.fillAmount = 1f;

        SceneManager.LoadScene("MainMenu");
    }
}
```

### `Assets/Scripts/UI/Menu/MainMenuController.cs`
Play → `"GenderMenu"`; Settings → stub.
```csharp
using UnityEngine;
using UnityEngine.SceneManagement;

public class MainMenuController : MonoBehaviour
{
    public void OnPlayButtonClicked()
    {
        SceneManager.LoadScene("GenderMenu");
    }

    public void OnSettingsButtonClicked()
    {
        Debug.Log("Settings clicked");
    }
}
```

### `Assets/Scripts/UI/Menu/PauseMenuController.cs`
Pause menu + options. `static IsMenuOpen` read by cameras. Esc toggle, sliders persist via `AudioManager`/`PlayerPrefs`, POV re-applied on close.
```csharp
using UnityEngine;
using UnityEngine.UI;
using System.Collections;

public class PauseMenuController : MonoBehaviour
{
    [Header("Panels")]
    public GameObject pauseMenuPanel;
    public GameObject optionsPanel;

    [Header("Buttons")]
    public Button menuButton;
    public Button resumeButton;
    public Button optionsButton;
    public Button quitButton;
    public Button backButton;

    [Header("Sliders")]
    public Slider sfxSlider;
    public Slider musicSlider;

    [Header("References")]
    public POVToggleController povToggleController;

    public static bool IsMenuOpen { get; private set; } = false;

    private bool isMenuOpen = false;
    private bool isOptionsOpen = false;
    private Coroutine fadeCoroutine;

    void Start()
    {
        pauseMenuPanel.SetActive(false);
        optionsPanel.SetActive(false);

        sfxSlider.value = PlayerPrefs.GetFloat("SFXVolume", 1f);
        musicSlider.value = PlayerPrefs.GetFloat("MusicVolume", 1f);

        if (AudioManager.Instance != null)
        {
            AudioManager.Instance.SetSFXVolume(sfxSlider.value);
            AudioManager.Instance.SetMusicVolume(musicSlider.value);
        }

        menuButton.onClick.AddListener(ToggleMenu);
        resumeButton.onClick.AddListener(CloseMenu);
        optionsButton.onClick.AddListener(ToggleOptions);
        quitButton.onClick.AddListener(QuitGame);
        backButton.onClick.AddListener(CloseOptions);

        sfxSlider.onValueChanged.AddListener(SetSFXVolume);
        musicSlider.onValueChanged.AddListener(SetMusicVolume);
    }

    void ToggleMenu()
    {
        if (isMenuOpen) CloseMenu();
        else OpenMenu();
    }

    void OpenMenu()
    {
        IsMenuOpen = true;
        isMenuOpen = true;
        pauseMenuPanel.SetActive(true);
        AudioManager.Instance?.PlayButtonClick();

        Cursor.lockState = CursorLockMode.None;
        Cursor.visible = true;

        if (fadeCoroutine != null) StopCoroutine(fadeCoroutine);
        fadeCoroutine = StartCoroutine(FadePanel(pauseMenuPanel, 0f, 1f, 0.2f));
    }

    void CloseMenu()
    {
        IsMenuOpen = false;
        isMenuOpen = false;
        isOptionsOpen = false;
        optionsPanel.SetActive(false);
        AudioManager.Instance?.PlayButtonClick();

        ApplySavedPOV();

        resumeButton.gameObject.SetActive(true);
        optionsButton.gameObject.SetActive(true);
        quitButton.gameObject.SetActive(true);

        if (fadeCoroutine != null) StopCoroutine(fadeCoroutine);
        fadeCoroutine = StartCoroutine(FadePanel(pauseMenuPanel, 1f, 0f, 0.2f, () =>
        {
            pauseMenuPanel.SetActive(false);
        }));
    }

    void ApplySavedPOV()
    {
        bool isFirstPerson = PlayerPrefs.GetInt("POVMode", 0) == 1;

        if (povToggleController != null)
            povToggleController.ApplyCamerasExternal(isFirstPerson);

        Cursor.lockState = CursorLockMode.None;
        Cursor.visible = true;
    }

    void ToggleOptions()
    {
        if (isOptionsOpen) CloseOptions();
        else OpenOptions();
    }

    void OpenOptions()
    {
        isOptionsOpen = true;
        optionsPanel.SetActive(true);
        AudioManager.Instance?.PlayButtonClick();

        resumeButton.gameObject.SetActive(false);
        optionsButton.gameObject.SetActive(false);
        quitButton.gameObject.SetActive(false);
    }

    void CloseOptions()
    {
        isOptionsOpen = false;
        optionsPanel.SetActive(false);
        AudioManager.Instance?.PlayButtonClick();

        resumeButton.gameObject.SetActive(true);
        optionsButton.gameObject.SetActive(true);
        quitButton.gameObject.SetActive(true);
    }

    void SetSFXVolume(float value)
    {
        AudioManager.Instance?.SetSFXVolume(value);
    }

    void SetMusicVolume(float value)
    {
        AudioManager.Instance?.SetMusicVolume(value);
    }

    void QuitGame()
    {
        AudioManager.Instance?.PlayButtonClick();
        Application.Quit();

#if UNITY_EDITOR
        UnityEditor.EditorApplication.isPlaying = false;
#endif
    }

    IEnumerator FadePanel(GameObject panel, float fromAlpha, float toAlpha,
                          float duration, System.Action onComplete = null)
    {
        CanvasGroup cg = panel.GetComponent<CanvasGroup>();
        if (cg == null) cg = panel.AddComponent<CanvasGroup>();

        float elapsed = 0f;
        cg.alpha = fromAlpha;

        while (elapsed < duration)
        {
            elapsed += Time.deltaTime;
            cg.alpha = Mathf.Lerp(fromAlpha, toAlpha, elapsed / duration);
            yield return null;
        }

        cg.alpha = toAlpha;
        onComplete?.Invoke();
    }

    void Update()
    {
        if (Input.GetKeyDown(KeyCode.Escape))
        {
            if (isOptionsOpen) CloseOptions();
            else if (isMenuOpen) CloseMenu();
            else OpenMenu();
        }
    }
}
```

### `Assets/Scripts/UI/Menu/POVToggleController.cs`
First/third-person toggle. Persists `POVMode`, animates knob, switches cameras. Defers switch while pause menu open.
```csharp
using UnityEngine;
using UnityEngine.UI;
using System.Collections;
using TMPro;

public class POVToggleController : MonoBehaviour
{
    [Header("Toggle UI")]
    public Toggle povToggle;
    public RectTransform knob;
    public Image trackImage;

    [Header("Labels")]
    public TMP_Text firstPersonLabel;
    public TMP_Text thirdPersonLabel;

    [Header("Knob Positions")]
    public float knobOffX = -15f;
    public float knobOnX = 15f;

    [Header("Track Colors")]
    public Color offColor = new Color(0.75f, 0.75f, 0.75f, 1f);
    public Color onColor = new Color(0.18f, 0.85f, 0.27f, 1f);

    [Header("Cameras")]
    public GameObject firstPersonCameraObj;
    public GameObject thirdPersonCameraObj;
    public FirstPersonCameraFollow firstPersonFollow;
    public PlayerController playerController;

    private Coroutine animCoroutine;
    private bool isInitialized = false;
    private bool isFirstPerson = false;

    void Start()
    {
        bool savedState = PlayerPrefs.GetInt("POVMode", 0) == 1;

        povToggle.onValueChanged.RemoveAllListeners();
        povToggle.isOn = savedState;
        SetVisualImmediate(savedState);
        ApplyCameras(savedState);

        povToggle.onValueChanged.AddListener(OnToggleChanged);
        isInitialized = true;
    }

    void OnToggleChanged(bool isOn)
    {
        if (!isInitialized) return;

        AudioManager.Instance?.PlayToggleSFX();

        isFirstPerson = isOn;
        PlayerPrefs.SetInt("POVMode", isOn ? 1 : 0);
        UpdateLabelHighlight(isOn);
        ApplyCameras(isOn);

        if (animCoroutine != null) StopCoroutine(animCoroutine);
        animCoroutine = StartCoroutine(AnimateToggle(isOn));
    }

    void ApplyCameras(bool isOn)
    {
        if (PauseMenuController.IsMenuOpen)
        {
            PlayerPrefs.SetInt("POVMode", isOn ? 1 : 0);
            return;
        }

        firstPersonCameraObj.SetActive(isOn);
        thirdPersonCameraObj.SetActive(!isOn);

        if (playerController != null)
            playerController.isFirstPerson = isOn;
    }

    public void ApplyCamerasExternal(bool isOn)
    {
        firstPersonCameraObj.SetActive(isOn);
        thirdPersonCameraObj.SetActive(!isOn);

        if (playerController != null)
            playerController.isFirstPerson = isOn;
    }

    void SetVisualImmediate(bool isOn)
    {
        knob.anchoredPosition = new Vector2(isOn ? knobOnX : knobOffX, 0f);
        trackImage.color = isOn ? onColor : offColor;
        UpdateLabelHighlight(isOn);
    }

    void UpdateLabelHighlight(bool isOn)
    {
        if (firstPersonLabel != null)
        {
            Color c = firstPersonLabel.color;
            c.a = isOn ? 1f : 0.4f;
            firstPersonLabel.color = c;
        }

        if (thirdPersonLabel != null)
        {
            Color c = thirdPersonLabel.color;
            c.a = !isOn ? 1f : 0.4f;
            thirdPersonLabel.color = c;
        }
    }

    IEnumerator AnimateToggle(bool isOn)
    {
        float duration = 0.2f;
        float elapsed = 0f;
        Vector2 fromPos = knob.anchoredPosition;
        Vector2 toPos = new Vector2(isOn ? knobOnX : knobOffX, 0f);
        Color fromColor = trackImage.color;
        Color toColor = isOn ? onColor : offColor;

        while (elapsed < duration)
        {
            elapsed += Time.deltaTime;
            float t = Mathf.SmoothStep(0f, 1f, elapsed / duration);
            knob.anchoredPosition = Vector2.Lerp(fromPos, toPos, t);
            trackImage.color = Color.Lerp(fromColor, toColor, t);
            yield return null;
        }

        knob.anchoredPosition = toPos;
        trackImage.color = toColor;
    }
}
```

### `Assets/Scripts/UI/AudioManager.cs`
Persistent audio singleton; music + SFX sources, volume persistence, SFX helpers.
```csharp
using UnityEngine;

public class AudioManager : MonoBehaviour
{
    public static AudioManager Instance;   // singleton

    [Header("Audio Sources")]
    public AudioSource musicSource;
    public AudioSource sfxSource;

    [Header("Audio Clips")]
    public AudioClip backgroundMusic;
    public AudioClip buttonClickSFX;
    public AudioClip toggleSFX;

    void Awake()
    {
        if (Instance == null)
        {
            Instance = this;
            DontDestroyOnLoad(gameObject);
        }
        else
        {
            Destroy(gameObject);
            return;
        }

        float savedMusic = PlayerPrefs.GetFloat("MusicVolume", 1f);
        float savedSFX = PlayerPrefs.GetFloat("SFXVolume", 1f);

        musicSource.volume = savedMusic;
        sfxSource.volume = savedSFX;

        if (backgroundMusic != null)
        {
            musicSource.clip = backgroundMusic;
            musicSource.Play();
        }
    }

    public void SetMusicVolume(float value)
    {
        musicSource.volume = value;
        PlayerPrefs.SetFloat("MusicVolume", value);
    }

    public void SetSFXVolume(float value)
    {
        sfxSource.volume = value;
        PlayerPrefs.SetFloat("SFXVolume", value);
    }

    public void PlaySFX(AudioClip clip)
    {
        if (clip == null) return;
        sfxSource.PlayOneShot(clip);
    }

    public void PlayButtonClick()
    {
        PlaySFX(buttonClickSFX);
    }

    public void PlayToggleSFX()
    {
        PlaySFX(toggleSFX);
    }
}
```

### Controls — `Assets/Scripts/UI/Controls/`

`VirtualJoystick.cs`:
```csharp
using UnityEngine;
using UnityEngine.EventSystems;

public class VirtualJoystick : MonoBehaviour, IPointerDownHandler, IDragHandler, IPointerUpHandler
{
    public RectTransform background;
    public RectTransform knob;
    public float maxRadius = 80f;

    private Vector2 input = Vector2.zero;

    public float Horizontal => input.x;
    public float Vertical   => input.y;

    public void OnPointerDown(PointerEventData e) => OnDrag(e);

    public void OnDrag(PointerEventData e)
    {
        Vector2 pos;
        if (RectTransformUtility.ScreenPointToLocalPointInRectangle(
                background, e.position, e.pressEventCamera, out pos))
        {
            pos   = Vector2.ClampMagnitude(pos, maxRadius);
            knob.anchoredPosition = pos;
            input = pos / maxRadius;
        }
    }

    public void OnPointerUp(PointerEventData e)
    {
        input = Vector2.zero;
        knob.anchoredPosition = Vector2.zero;
    }
}
```

`MobileButton.cs`:
```csharp
using UnityEngine;
using UnityEngine.EventSystems;

public class MobileButton : MonoBehaviour, IPointerDownHandler, IPointerUpHandler
{
    public bool IsHeld { get; private set; }

    public event System.Action OnPressed;

    public void OnPointerDown(PointerEventData e)
    {
        IsHeld = true;
        OnPressed?.Invoke();
    }

    public void OnPointerUp(PointerEventData e) => IsHeld = false;
}
```

`ClickableSFX.cs`:
```csharp
using UnityEngine;
using UnityEngine.UI;

// Attach to any clickable object to play a sound on click.
public class ClickableSFX : MonoBehaviour
{
    public AudioClip overrideClip;

    private bool isUIButton;

    void Start()
    {
        Button btn = GetComponent<Button>();
        if (btn != null)
        {
            isUIButton = true;
            btn.onClick.AddListener(PlaySound);
        }
    }

    void OnMouseDown()
    {
        if (!isUIButton)
            PlaySound();
    }

    void PlaySound()
    {
        if (overrideClip != null)
            AudioManager.Instance?.PlaySFX(overrideClip);
        else
            AudioManager.Instance?.PlayButtonClick();
    }
}
```

### Minimap — `Assets/Scripts/UI/Minimap/`

`MinimapCamera.cs`:
```csharp
using System.Collections;
using System.Collections.Generic;
using UnityEngine;

public class MinimapCamera : MonoBehaviour
{
    [SerializeField] private Transform target;
    [SerializeField] private float followSpeed = 10f;

    void Update()
    {
        transform.position = Vector3.Lerp(transform.position, target.position, followSpeed * Time.deltaTime);
    }
}
```

`MinimapController.cs` — expandable minimap; `M` key / click toggle, swaps minimap/expand cameras:
```csharp
using UnityEngine;
using UnityEngine.UI;
using System.Collections;

public class MinimapController : MonoBehaviour
{
    [Header("References")]
    public RectTransform minimapPanel;
    public RectTransform expandedPanel;
    public Button minimapClickArea;
    public Button closeButton;

    [Header("Sizes")]
    public Vector2 minimapSize = new Vector2(200, 200);
    public Vector2 expandedSize = new Vector2(700, 700);

    [Header("Camera")]
    public Camera minimapCamera;
    public Camera expandCamera;
    public float minimapZoom = 20f;
    public float expandedZoom = 60f;

    [Header("Overlay")]
    public GameObject mapOverlay;

    private bool isExpanded = false;
    private Coroutine animCoroutine;

    void Start()
    {
        expandedPanel.gameObject.SetActive(false);
        expandCamera.gameObject.SetActive(false);
        minimapClickArea.onClick.AddListener(OpenMap);
        closeButton.onClick.AddListener(CloseMap);
    }

    void OpenMap()
    {
        isExpanded = true;
        expandedPanel.gameObject.SetActive(true);
        expandCamera.gameObject.SetActive(true);
        mapOverlay.SetActive(true);

        if (animCoroutine != null) StopCoroutine(animCoroutine);
        animCoroutine = StartCoroutine(AnimateSize(expandedPanel, expandedSize, 0.25f));
    }

    void CloseMap()
    {
        isExpanded = false;
        expandCamera.gameObject.SetActive(false);
        mapOverlay.SetActive(false);

        if (animCoroutine != null) StopCoroutine(animCoroutine);
        animCoroutine = StartCoroutine(AnimateClose(expandedPanel, 0.2f));
    }

    IEnumerator AnimateSize(RectTransform target, Vector2 toSize, float duration)
    {
        Vector2 fromSize = target.sizeDelta;
        float elapsed = 0f;

        while (elapsed < duration)
        {
            elapsed += Time.deltaTime;
            float t = Mathf.SmoothStep(0f, 1f, elapsed / duration);
            target.sizeDelta = Vector2.Lerp(fromSize, toSize, t);
            yield return null;
        }

        target.sizeDelta = toSize;
    }

    IEnumerator AnimateClose(RectTransform target, float duration)
    {
        Vector2 fromSize = target.sizeDelta;
        Vector2 toSize = minimapSize;
        float elapsed = 0f;

        while (elapsed < duration)
        {
            elapsed += Time.deltaTime;
            float t = Mathf.SmoothStep(0f, 1f, elapsed / duration);
            target.sizeDelta = Vector2.Lerp(fromSize, toSize, t);
            yield return null;
        }

        target.gameObject.SetActive(false);
    }

    void Update()
    {
        if (Input.GetKeyDown(KeyCode.M))
        {
            if (isExpanded) CloseMap();
            else OpenMap();
        }
    }
}
```

`MinimapPinManager.cs` — singleton; the only script that controls pin visibility:
```csharp
using UnityEngine;
using System.Collections.Generic;

/// <summary>
/// ABM Academy — Minimap Pin Manager.
/// The ONLY script that controls minimap pin visibility. QuestManager calls it.
/// </summary>
public class MinimapPinManager : MonoBehaviour
{
    public static MinimapPinManager Instance { get; private set; }

    [System.Serializable]
    public class NPCPin
    {
        public string npcID;            // "mr_ledger", "fabm", etc.
        public GameObject pinObject;    // child GO with SpriteRenderer on MinimapVisible layer
    }

    [Header("Register every NPC pin here")]
    public NPCPin[] pins;

    private Dictionary<string, GameObject> pinMap = new Dictionary<string, GameObject>();

    void Awake()
    {
        if (Instance != null && Instance != this) { Destroy(gameObject); return; }
        Instance = this;

        foreach (var pin in pins)
        {
            if (pin.pinObject != null)
            {
                pinMap[pin.npcID] = pin.pinObject;
                pin.pinObject.SetActive(false); // all hidden at start
            }
        }
    }

    public void SetPinVisible(string npcID, bool visible)
    {
        if (pinMap.TryGetValue(npcID, out GameObject pin))
            pin.SetActive(visible);
        else
            Debug.LogWarning($"[MinimapPinManager] No pin registered for ID: '{npcID}'");
    }

    /// Shows Mr. Ledger's pin — called by IntroPopupUI after OK is pressed
    public void ShowMrLedgerPin()
    {
        SetPinVisible("mr_ledger", true);
    }

    /// Shows all 6 specialist pins — called by QuestManager after Mr. Ledger met
    public void ShowAllSpecialistPins()
    {
        SetPinVisible("fabm",  true);
        SetPinVisible("bmath", true);
        SetPinVisible("bfin",  true);
        SetPinVisible("org",   true);
        SetPinVisible("mkt",   true);
        SetPinVisible("bes",   true);
    }
}
```

---

## 7. Notes & Gotchas for Future Edits

- **DB wipes on launch**: `DatabaseManager.InitDatabase()` calls `File.Delete(dbPath)` every run — remove to enable real save persistence.
- **`player_id = 1` is hard-coded** in `PlayerManager`, `HouseInteractionUI`, `ChooseHouseUI`, and repositories.
- **Filename ≠ class name** (flagged ⚠️ above): `ButPlotButtonBridge.cs`/`BuyPlotButtonBridge`, `CharacterSelector.cs`/`CharacterSelect`, and the swapped `QuizSceneManager.cs`(=`QuizSceneLoader`)/`QuizSceneLoaderr.cs`(=`QuizSceneManager`). For `MonoBehaviour`s Unity expects the file to match the class.
- **Two parallel quiz paths**: the in-scene `QuizManager` and the separate-`QuizScene` (`QuizSceneLoader` + `QuizSceneManager`) path that `TaskPanel` actually triggers. Quiz *content* also has two sources — `QuizData` ScriptableObjects (live) vs. DB `QuizQuestion`/`QuizOption` (`QuizRepository`, unused by the live flow).
- **Specialist ID/coin tables are duplicated** in `QuizManager`, `QuizSceneManager`, `TaskPanel`, and `MinimapPinManager` — change all together.
- **Scene names are string literals** in `IntroScreenLoader`, `MainMenuController`, `CharacterSelect`, and `QuizSceneLoader`.
- **Player input gating contract**: prefer `PlayerController.DisableController()/EnableController()` (blocks input, keeps gravity) over toggling `enabled`.
