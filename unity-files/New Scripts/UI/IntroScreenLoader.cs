using System.Collections;
using UnityEngine.UI;
using UnityEngine.SceneManagement;
using UnityEngine;
using EstateBuilder.Api;

/// <summary>
/// Splash/boot loading bar. After the bar fills, routes based on auth:
///   • token already saved  → MainMenu  (player stays logged in across sessions)
///   • no token             → LoginScene
///
/// Requires an ApiClient in this scene (it loads the saved token on Awake).
/// </summary>
public class IntroScreenLoader : MonoBehaviour
{
    public Image loadingBarFill;     // drag LoadingBarFill here
    public float loadDuration = 3f;  // seconds before moving on

    [Header("Routing")]
    public string loginScene = "LoginScene";
    public string mainMenuScene = "MainMenu";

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
            if (loadingBarFill != null) loadingBarFill.fillAmount = elapsed / loadDuration;
            yield return null;
        }

        if (loadingBarFill != null) loadingBarFill.fillAmount = 1f;

        bool loggedIn = ApiClient.Instance != null && ApiClient.Instance.HasToken;
        SceneManager.LoadScene(loggedIn ? mainMenuScene : loginScene);
    }
}
