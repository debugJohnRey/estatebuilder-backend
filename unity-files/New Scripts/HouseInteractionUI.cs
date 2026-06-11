using UnityEngine;
using UnityEngine.UI;
using EstateBuilder.Database;

/// <summary>
/// Owned-house panel. REPLACES the SQLite version: selling goes through
/// POST /player/me/sell. The house is only removed from the world after the
/// server confirms the sale.
/// </summary>
public class HouseInteractionUI : MonoBehaviour
{
    public static HouseInteractionUI Instance;

    public GameObject panel;
    public Button sellButton;
    public Button rentButton;

    private HouseTrigger currentHouse;

    void Awake()
    {
        if (Instance == null) Instance = this;
        panel.SetActive(false);
    }

    void Start()
    {
        sellButton.onClick.AddListener(OnSellClicked);
        rentButton.onClick.AddListener(OnRentClicked);
    }

    public void OpenPanel(HouseTrigger house)
    {
        currentHouse = house;
        panel.SetActive(true);
    }

    public void ClosePanel()
    {
        currentHouse = null;
        panel.SetActive(false);
    }

    void OnSellClicked()
    {
        if (currentHouse == null) return;

        // Capture the house — the panel may close / change before the response.
        HouseTrigger house = currentHouse;
        sellButton.interactable = false;

        new PropertyRepository().SellProperty(house.playerPropertyId, house.propertyValue, resp =>
        {
            sellButton.interactable = true;
            if (resp == null || !resp.success) return;

            PlayerManager.Instance.AddCash(house.propertyValue);

            // Turn the original plot back on so it can be rebuilt.
            if (house.associatedPlot != null)
                house.associatedPlot.SetActive(true);

            Destroy(house.gameObject);
            ClosePanel();
            Debug.Log("House Sold!");
        },
        err =>
        {
            sellButton.interactable = true;
            Debug.LogWarning("[HouseInteractionUI] Sell failed: " + err);
        });
    }

    void OnRentClicked()
    {
        // Rent logic to be built later.
        Debug.Log("Rent button clicked!");
    }
}
