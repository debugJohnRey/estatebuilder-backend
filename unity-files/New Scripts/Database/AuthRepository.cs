using System;
using UnityEngine;
using EstateBuilder.Api;
using EstateBuilder.Models;

namespace EstateBuilder.Database
{
    /// <summary>
    /// Player auth calls (no token required). On success the JWT is stored in
    /// ApiClient and the player snapshot is cached in GameSession.
    /// </summary>
    public class AuthRepository
    {
        public void Login(string username, string password,
                          Action<AuthResponse> onSuccess, Action<ApiError> onError = null)
        {
            var body = new LoginRequest { username = username, password = password };
            ApiClient.Instance.Post("/auth/login", body, json =>
            {
                var res = JsonUtility.FromJson<AuthResponse>(json);
                ApiClient.Instance.SetToken(res.token);
                GameSession.Player = res.player;
                onSuccess?.Invoke(res);
            }, onError);
        }

        /// <param name="apiGender">'male' or 'female' (use GameSession.ToApiGender).</param>
        public void Signup(string username, string password, string name, string apiGender,
                           Action<AuthResponse> onSuccess, Action<ApiError> onError = null)
        {
            var body = new SignupRequest
            {
                username = username,
                password = password,
                name = name,
                gender = apiGender
            };
            ApiClient.Instance.Post("/auth/signup", body, json =>
            {
                var res = JsonUtility.FromJson<AuthResponse>(json);
                ApiClient.Instance.SetToken(res.token);
                GameSession.Player = res.player;
                onSuccess?.Invoke(res);
            }, onError);
        }
    }
}
