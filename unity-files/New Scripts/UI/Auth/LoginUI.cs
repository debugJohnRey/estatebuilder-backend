using UnityEngine;
using UnityEngine.UI;
using TMPro;
using UnityEngine.SceneManagement;
using EstateBuilder.Api;
using EstateBuilder.Database;

/// <summary>
/// LoginScene controller. Username doubles as the player's name.
///
///   Log In  → POST /auth/login → MainMenu  (returning players already have a gender)
///   Sign Up → stash credentials → GenderScene, where the account is created
///             once a gender is chosen (the backend needs gender to sign up).
/// </summary>
public class LoginUI : MonoBehaviour
{
    [Header("Inputs")]
    [SerializeField] private TMP_InputField usernameInput;
    [SerializeField] private TMP_InputField passwordInput;

    [Header("Buttons")]
    [SerializeField] private Button loginButton;
    [SerializeField] private Button signupButton;

    [Header("Feedback (optional)")]
    [SerializeField] private TMP_Text errorText;
    [SerializeField] private GameObject loadingIndicator;

    [Header("Scenes")]
    [SerializeField] private string genderScene = "GenderMenu";
    [SerializeField] private string mainMenuScene = "MainMenu";

    void Start()
    {
        loginButton.onClick.AddListener(OnLoginClicked);
        signupButton.onClick.AddListener(OnSignupClicked);

        if (errorText != null) errorText.text = "";
        if (loadingIndicator != null) loadingIndicator.SetActive(false);
    }

    void OnLoginClicked()
    {
        string username = usernameInput.text.Trim();
        string password = passwordInput.text;
        if (!Validate(username, password)) return;

        SetBusy(true);
        new AuthRepository().Login(username, password,
            res =>
            {
                SetBusy(false);
                string display = GameSession.ToDisplayGender(res.player != null ? res.player.gender : "male");
                string name = res.player != null && !string.IsNullOrEmpty(res.player.name) ? res.player.name : username;
                GameSession.SavePrefs(name, display);
                SceneManager.LoadScene(mainMenuScene);
            },
            err =>
            {
                SetBusy(false);
                ShowError(err.message);
            });
    }

    void OnSignupClicked()
    {
        string username = usernameInput.text.Trim();
        string password = passwordInput.text;
        if (!Validate(username, password)) return;

        // Defer account creation until the gender is chosen on the next scene.
        GameSession.PendingUsername = username;
        GameSession.PendingPassword = password;
        SceneManager.LoadScene(genderScene);
    }

    bool Validate(string username, string password)
    {
        if (string.IsNullOrEmpty(username) || string.IsNullOrEmpty(password))
        {
            ShowError("Enter a username and password.");
            return false;
        }
        return true;
    }

    void ShowError(string msg)
    {
        if (errorText != null) errorText.text = msg;
    }

    void SetBusy(bool busy)
    {
        loginButton.interactable = !busy;
        signupButton.interactable = !busy;
        if (loadingIndicator != null) loadingIndicator.SetActive(busy);
    }
}
