using UnityEngine;
using System;
using EstateBuilder.Database;

/// <summary>
/// In-memory bridge between the server player state and the money UI.
///
/// REPLACES the old SQLite version. On GameScene start it fetches /player/me once
/// and caches cash + game day. UI elements still subscribe to OnCashChanged, so
/// HUD.cs needs no changes.
/// </summary>
public class PlayerManager : MonoBehaviour
{
    public static PlayerManager Instance;

    // UI elements listen to this (e.g. HUD.cs).
    public Action<double> OnCashChanged;

    public double CurrentCash { get; private set; }
    public int GameDay { get; private set; } = 1;

    void Awake()
    {
        if (Instance == null) Instance = this;
        else { Destroy(gameObject); return; }
    }

    void Start()
    {
        LoadFromServer();
    }

    /// <summary>Fetch the authoritative player state from the server.</summary>
    public void LoadFromServer(Action onDone = null)
    {
        new PlayerRepository().GetMe(player =>
        {
            CurrentCash = player.cash_balance;
            GameDay = player.game_day <= 0 ? 1 : player.game_day;
            OnCashChanged?.Invoke(CurrentCash);
            onDone?.Invoke();
        },
        err => Debug.LogWarning("[PlayerManager] Could not load player: " + err));
    }

    /// <summary>Re-fire the cached cash value (used by HUD on startup).</summary>
    public void RefreshCash()
    {
        OnCashChanged?.Invoke(CurrentCash);
    }

    // Buy/sell endpoints already mutate the server balance; these mirror the
    // change locally so the HUD updates immediately.
    public void SpendCash(double amount)
    {
        CurrentCash -= amount;
        OnCashChanged?.Invoke(CurrentCash);
    }

    public void AddCash(double amount)
    {
        CurrentCash += amount;
        OnCashChanged?.Invoke(CurrentCash);
    }
}
