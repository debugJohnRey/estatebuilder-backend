using System;
using System.Text;
using System.Collections;
using UnityEngine;
using UnityEngine.Networking;
using UnityEngine.SceneManagement;

namespace EstateBuilder.Api
{
    /// <summary>
    /// Error surfaced from a failed HTTP call. <see cref="status"/> is the HTTP
    /// status code (0 if the request never reached the server), <see cref="message"/>
    /// is the server's {"error":"..."} body when present, otherwise the transport error.
    /// </summary>
    public class ApiError
    {
        public long status;
        public string message;

        public ApiError(long status, string message)
        {
            this.status = status;
            this.message = message;
        }

        public override string ToString() => $"[{status}] {message}";
    }

    /// <summary>
    /// Central HTTP client for the Bun.js backend. Singleton, survives scene loads.
    /// Attaches the JWT automatically and persists it in PlayerPrefs.
    ///
    /// Put ONE of these in your first (boot/Intro) scene — every other script
    /// reaches it through <see cref="Instance"/>.
    /// </summary>
    public class ApiClient : MonoBehaviour
    {
        public static ApiClient Instance { get; private set; }

        [Header("Server")]
        [Tooltip("Base URL of your Bun.js backend. No trailing slash. e.g. https://estate.fly.dev")]
        public string baseUrl = "https://your-server-url.com";

        [Header("Auth")]
        [Tooltip("When true, any 401 response clears the saved token and returns to the login scene.")]
        public bool autoHandleUnauthorized = true;
        public string loginSceneName = "LoginScene";

        private const string TokenKey = "jwt_token";
        private string _token = "";

        public bool HasToken => !string.IsNullOrEmpty(_token);
        public string Token => _token;

        void Awake()
        {
            if (Instance != null && Instance != this) { Destroy(gameObject); return; }
            Instance = this;
            DontDestroyOnLoad(gameObject);

            _token = PlayerPrefs.GetString(TokenKey, "");
        }

        // ── Token management ────────────────────────────────────────────────
        public void SetToken(string token)
        {
            _token = token ?? "";
            PlayerPrefs.SetString(TokenKey, _token);
            PlayerPrefs.Save();
        }

        public void ClearToken()
        {
            _token = "";
            PlayerPrefs.DeleteKey(TokenKey);
            PlayerPrefs.Save();
        }

        // ── Verb helpers ────────────────────────────────────────────────────
        public void Get(string path, Action<string> onSuccess, Action<ApiError> onError = null)
            => StartCoroutine(Send(path, UnityWebRequest.kHttpVerbGET, null, onSuccess, onError));

        public void Post(string path, object body, Action<string> onSuccess, Action<ApiError> onError = null)
            => StartCoroutine(Send(path, UnityWebRequest.kHttpVerbPOST, body, onSuccess, onError));

        public void Put(string path, object body, Action<string> onSuccess, Action<ApiError> onError = null)
            => StartCoroutine(Send(path, UnityWebRequest.kHttpVerbPUT, body, onSuccess, onError));

        public void Delete(string path, Action<string> onSuccess, Action<ApiError> onError = null)
            => StartCoroutine(Send(path, UnityWebRequest.kHttpVerbDELETE, null, onSuccess, onError));

        // ── Core ────────────────────────────────────────────────────────────
        private IEnumerator Send(string path, string method, object body,
                                 Action<string> onSuccess, Action<ApiError> onError)
        {
            using (var req = new UnityWebRequest(baseUrl + path, method))
            {
                req.downloadHandler = new DownloadHandlerBuffer();

                if (body != null)
                {
                    string json = JsonUtility.ToJson(body);
                    req.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(json));
                }

                req.SetRequestHeader("Content-Type", "application/json");
                if (HasToken) req.SetRequestHeader("Authorization", "Bearer " + _token);

                yield return req.SendWebRequest();

                long code = req.responseCode;
                bool ok = req.result == UnityWebRequest.Result.Success && code >= 200 && code < 300;

                if (ok)
                {
                    onSuccess?.Invoke(req.downloadHandler.text);
                    yield break;
                }

                var err = new ApiError(code, ExtractError(req));

                if (code == 401 && autoHandleUnauthorized)
                {
                    Debug.LogWarning("[ApiClient] 401 Unauthorized — clearing token and returning to login.");
                    ClearToken();
                    onError?.Invoke(err);
                    SceneManager.LoadScene(loginSceneName);
                    yield break;
                }

                Debug.LogWarning($"[ApiClient] {method} {path} failed: {err}");
                onError?.Invoke(err);
            }
        }

        private string ExtractError(UnityWebRequest req)
        {
            string raw = req.downloadHandler != null ? req.downloadHandler.text : null;
            if (!string.IsNullOrEmpty(raw))
            {
                try
                {
                    var parsed = JsonUtility.FromJson<ServerError>(raw);
                    if (parsed != null && !string.IsNullOrEmpty(parsed.error))
                        return parsed.error;
                }
                catch { /* body wasn't the {error:...} shape — fall through */ }
            }
            return string.IsNullOrEmpty(req.error) ? "Request failed" : req.error;
        }

        [Serializable]
        private class ServerError { public string error; }
    }
}
