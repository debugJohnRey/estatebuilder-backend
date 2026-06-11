using UnityEngine;
using UnityEngine.UI;
using TMPro;
using UnityEngine.SceneManagement;
using EstateBuilder.Api;
using EstateBuilder.Database;

/// <summary>
/// GenderScene controller (class name kept as CharacterSelect so existing scene
/// wiring on the GenderMenu object is preserved). The name now comes from the
/// account (username); this scene only collects gender.
///
///   • New player (came from "Sign Up"): on Confirm the account is created via
///     POST /auth/signup using the stashed credentials + chosen gender.
///   • Returning player (somehow here without a pending signup): just stores the
///     gender locally and continues. (Gender can't be changed server-side via the
///     current PUT /player/me, which only updates cash / net worth / game day.)
/// </summary>
public class CharacterSelect : MonoBehaviour
{
    [Header("Confirm")]
    [SerializeField] private Button confirmButton;

    [Header("Gender Buttons")]
    [SerializeField] private Button maleButton;
    [SerializeField] private Button femaleButton;

    [Header("Character Outline GameObjects")]
    [Tooltip("Blue neon outline — shown when Male is selected.")]
    [SerializeField] private GameObject maleOutlineObject;
    [Tooltip("Pink neon outline — shown when Female is selected.")]
    [SerializeField] private GameObject femaleOutlineObject;

    [Header("Button Tint Colours")]
    [SerializeField] private Color selectedButtonColor = new Color(0.55f, 0.55f, 0.55f, 1f);
    [SerializeField] private Color defaultButtonColor = Color.white;

    [Header("Feedback (optional)")]
    [SerializeField] private GameObject loadingIndicator;
    [SerializeField] private TMP_Text errorText;

    [Header("Scene to load after confirm")]
    [SerializeField] private string nextScene = "MainMenu";

    private string selectedGender = ""; // "Male" / "Female"

    void Start()
    {
        maleButton.onClick.AddListener(() => SelectGender("Male", maleButton, maleOutlineObject));
        femaleButton.onClick.AddListener(() => SelectGender("Female", femaleButton, femaleOutlineObject));
        confirmButton.onClick.AddListener(ConfirmSelection);

        if (errorText != null) errorText.text = "";
        if (loadingIndicator != null) loadingIndicator.SetActive(false);

        ResetVisuals();
        confirmButton.interactable = false;
    }

    void SelectGender(string gender, Button clickedBtn, GameObject outlineToShow)
    {
        selectedGender = gender;

        ResetVisuals();
        clickedBtn.image.color = selectedButtonColor;
        if (outlineToShow != null) outlineToShow.SetActive(true);

        confirmButton.interactable = true;
    }

    void ResetVisuals()
    {
        if (maleButton != null) maleButton.image.color = defaultButtonColor;
        if (femaleButton != null) femaleButton.image.color = defaultButtonColor;
        if (maleOutlineObject != null) maleOutlineObject.SetActive(false);
        if (femaleOutlineObject != null) femaleOutlineObject.SetActive(false);
    }

    void ConfirmSelection()
    {
        if (string.IsNullOrEmpty(selectedGender)) return;

        // Returning player without a pending signup — just store and continue.
        if (!GameSession.HasPendingSignup)
        {
            string nm = GameSession.Player != null && !string.IsNullOrEmpty(GameSession.Player.name)
                ? GameSession.Player.name
                : PlayerPrefs.GetString("PlayerName", "Player");
            GameSession.SavePrefs(nm, selectedGender);
            SceneManager.LoadScene(nextScene);
            return;
        }

        // New player — create the account now that we have the gender.
        string username = GameSession.PendingUsername;
        string apiGender = GameSession.ToApiGender(selectedGender);

        SetBusy(true);
        new AuthRepository().Signup(username, GameSession.PendingPassword, username, apiGender,
            res =>
            {
                GameSession.SavePrefs(username, selectedGender);
                GameSession.ClearPendingSignup();
                SetBusy(false);
                SceneManager.LoadScene(nextScene);
            },
            err =>
            {
                SetBusy(false);
                if (errorText != null) errorText.text = err.message;   // e.g. "Username already taken"
                Debug.LogWarning("[CharacterSelect] Signup failed: " + err);
            });
    }

    void SetBusy(bool busy)
    {
        confirmButton.interactable = !busy;
        maleButton.interactable = !busy;
        femaleButton.interactable = !busy;
        if (loadingIndicator != null) loadingIndicator.SetActive(busy);
    }
}
