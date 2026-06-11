using System.Collections.Generic;

namespace EstateBuilder.Models
{
    // ── Auth ────────────────────────────────────────────────────────────────
    [System.Serializable]
    public class LoginRequest
    {
        public string username;
        public string password;
    }

    [System.Serializable]
    public class SignupRequest
    {
        public string username;
        public string password;
        public string name;
        public string gender;   // 'male' | 'female'
    }

    [System.Serializable]
    public class AuthResponse
    {
        public string token;
        public PlayerData player;
    }

    // ── Buy / Sell ──────────────────────────────────────────────────────────
    [System.Serializable]
    public class BuyRequest
    {
        public int property_id;
    }

    [System.Serializable]
    public class BuyResponse
    {
        public bool success;
        public int player_property_id;
    }

    [System.Serializable]
    public class SellRequest
    {
        public int player_property_id;
        public double sale_price;
    }

    [System.Serializable]
    public class SellResponse
    {
        public bool success;
    }

    // ── Player update (PUT /player/me) ───────────────────────────────────────
    [System.Serializable]
    public class UpdatePlayerRequest
    {
        public double cash_balance;
        public double net_worth;
        public int game_day;
    }

    // ── Array wrapper ────────────────────────────────────────────────────────
    // JsonUtility cannot parse a top-level JSON array, so array responses are
    // wrapped as {"items":[...]} before parsing.
    [System.Serializable]
    public class PropertyListWrapper
    {
        public List<PropertyData> items;
    }
}
