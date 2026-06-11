namespace EstateBuilder.Models
{
    /// <summary>
    /// Player snapshot returned by the API (/auth/login, /auth/signup, /player/me).
    ///
    /// IMPORTANT: these are PUBLIC FIELDS, not C# properties. Unity's JsonUtility
    /// only (de)serializes public fields — the old "{ get; set; }" version could
    /// not be parsed from JSON.
    /// </summary>
    [System.Serializable]
    public class PlayerData
    {
        public int    player_id;
        public string name;
        public string gender;        // server uses 'male' / 'female'
        public double cash_balance;
        public double net_worth;
        public int    game_day;
    }
}
