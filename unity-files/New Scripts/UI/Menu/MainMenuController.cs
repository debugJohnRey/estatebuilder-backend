using UnityEngine;
using UnityEngine.SceneManagement;

/// <summary>
/// Main menu. With accounts, login + gender happen BEFORE the main menu, so
/// Play now goes straight to the GameScene (the old flow went to GenderMenu).
/// </summary>
public class MainMenuController : MonoBehaviour
{
    public void OnPlayButtonClicked()
    {
        SceneManager.LoadScene("GameScene");
    }

    public void OnSettingsButtonClicked()
    {
        Debug.Log("Settings clicked");
    }
}
