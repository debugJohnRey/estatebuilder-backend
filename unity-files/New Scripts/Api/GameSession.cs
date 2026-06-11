using UnityEngine;
using EstateBuilder.Models;

namespace EstateBuilder.Api
{
    /// <summary>
    /// Lightweight, app-lifetime holder for the signed-in player and the
    /// in-flight signup. Static fields survive scene loads (but not an app
    /// restart — on restart the token in <see cref="ApiClient"/> is what keeps
    /// the player logged in, and the GameScene re-fetches player data).
    /// </summary>
    public static class GameSession
    {
        /// <summary>Last known player snapshot (set on login/signup and in GameScene).</summary>
        public static PlayerData Player;

        // Credentials captured on the LoginScene "Sign Up" button, consumed on the
        // GenderScene once the gender is known (the backend needs gender to sign up).
        public static string PendingUsername;
        public static string PendingPassword;

        public static bool HasPendingSignup => !string.IsNullOrEmpty(PendingUsername);

        public static void ClearPendingSignup()
        {
            PendingUsername = null;
            PendingPassword = null;
        }

        // ── Gender helpers ──────────────────────────────────────────────────
        // Backend stores lowercase 'male'/'female' (DB CHECK constraint).
        // Unity (CharacterSpawner / PlayerHUD) expects "Male"/"Female".
        public static string ToApiGender(string display)
            => (display != null && display.ToLower().StartsWith("f")) ? "female" : "male";

        public static string ToDisplayGender(string api)
            => (api != null && api.ToLower().StartsWith("f")) ? "Female" : "Male";

        /// <summary>
        /// Writes the PlayerPrefs keys the rest of the game already relies on
        /// (CharacterSpawner reads "PlayerGender", PlayerHUD reads both).
        /// </summary>
        public static void SavePrefs(string name, string displayGender)
        {
            PlayerPrefs.SetString("PlayerName", name);
            PlayerPrefs.SetString("PlayerGender", displayGender);
            PlayerPrefs.Save();
        }
    }
}
