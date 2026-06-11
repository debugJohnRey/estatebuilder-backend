using System;
using UnityEngine;
using EstateBuilder.Api;
using EstateBuilder.Models;

namespace EstateBuilder.Database
{
    /// <summary>
    /// Player data access over HTTP. Identity comes from the JWT — there is no
    /// more player_id parameter (the server reads it from the token).
    ///
    /// REPLACES the old SQLite PlayerRepository. Calls are asynchronous: results
    /// arrive via the onSuccess callback, not a return value.
    /// </summary>
    public class PlayerRepository
    {
        public void GetMe(Action<PlayerData> onSuccess, Action<ApiError> onError = null)
        {
            ApiClient.Instance.Get("/player/me", json =>
            {
                var player = JsonUtility.FromJson<PlayerData>(json);
                GameSession.Player = player;
                onSuccess?.Invoke(player);
            }, onError);
        }

        /// <summary>
        /// Persist player state (cash / net worth / game day). Buy and sell have
        /// their own endpoints that already update cash, so you usually only need
        /// this for things like advancing the day or saving net worth.
        /// </summary>
        public void UpdateMe(double cashBalance, double netWorth, int gameDay,
                             Action onSuccess = null, Action<ApiError> onError = null)
        {
            var body = new UpdatePlayerRequest
            {
                cash_balance = cashBalance,
                net_worth = netWorth,
                game_day = gameDay
            };
            ApiClient.Instance.Put("/player/me", body, _ => onSuccess?.Invoke(), onError);
        }
    }
}
