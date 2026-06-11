using System;
using System.Collections.Generic;
using UnityEngine;
using EstateBuilder.Api;
using EstateBuilder.Models;

namespace EstateBuilder.Database
{
    /// <summary>
    /// Property catalog + buy/sell over HTTP. REPLACES the old SQLite repository.
    ///
    /// The server enforces cash checks and ownership; the client just reacts to
    /// the response. Buy/sell update the server's cash balance directly, so the
    /// UI mirrors the change locally via PlayerManager for a snappy HUD.
    /// </summary>
    public class PropertyRepository
    {
        public void GetAllProperties(Action<List<PropertyData>> onSuccess, Action<ApiError> onError = null)
        {
            ApiClient.Instance.Get("/properties", json =>
            {
                // Wrap the top-level array so JsonUtility can parse it.
                string wrapped = "{\"items\":" + json + "}";
                var result = JsonUtility.FromJson<PropertyListWrapper>(wrapped);
                onSuccess?.Invoke(result.items ?? new List<PropertyData>());
            }, onError);
        }

        /// <summary>
        /// POST /player/me/buy. onError fires on 400 ("Not enough cash") etc.
        /// </summary>
        public void BuyProperty(int propertyId, Action<BuyResponse> onSuccess, Action<ApiError> onError = null)
        {
            var body = new BuyRequest { property_id = propertyId };
            ApiClient.Instance.Post("/player/me/buy", body, json =>
            {
                var res = JsonUtility.FromJson<BuyResponse>(json);
                onSuccess?.Invoke(res);
            }, onError);
        }

        /// <summary>
        /// POST /player/me/sell. Requires the matching backend route (see the
        /// instructions doc — the original plan didn't include one).
        /// </summary>
        public void SellProperty(int playerPropertyId, double salePrice,
                                 Action<SellResponse> onSuccess, Action<ApiError> onError = null)
        {
            var body = new SellRequest { player_property_id = playerPropertyId, sale_price = salePrice };
            ApiClient.Instance.Post("/player/me/sell", body, json =>
            {
                var res = JsonUtility.FromJson<SellResponse>(json);
                onSuccess?.Invoke(res);
            }, onError);
        }
    }
}
