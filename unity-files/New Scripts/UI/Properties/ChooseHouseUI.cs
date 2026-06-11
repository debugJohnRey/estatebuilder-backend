using UnityEngine;
using UnityEngine.UI;
using EstateBuilder.Models;
using EstateBuilder.Database;

/// <summary>
/// The property store panel. REPLACES the SQLite version: properties are loaded
/// from GET /properties and buying goes through POST /player/me/buy. Both are
/// asynchronous, so the work happens in callbacks.
/// </summary>
public class ChooseHouseUI : MonoBehaviour
{
    public GameObject cardPrefab;
    public Transform  content;
    public Button     closeBtn;
    public GameObject notEnoughCashPanel;

    private bool isReady = false;
    private Transform currentPlot;

    void Start()
    {
        closeBtn.onClick.AddListener(ClosePanel);
        isReady = true;
        gameObject.SetActive(false);
    }

    void OnEnable()
    {
        if (!isReady) return;
        LoadProperties();
    }

    public void OpenPanel(Transform plotTransform)
    {
        currentPlot = plotTransform;
        if (notEnoughCashPanel != null) notEnoughCashPanel.SetActive(false);
        gameObject.SetActive(true);
    }

    public void ClosePanel()
    {
        gameObject.SetActive(false);
    }

    void LoadProperties()
    {
        foreach (Transform child in content)
            Destroy(child.gameObject);

        new PropertyRepository().GetAllProperties(properties =>
        {
            foreach (PropertyData property in properties)
            {
                GameObject card = Instantiate(cardPrefab, content);
                card.GetComponent<PropertyCard>().Setup(property, OnBuyClicked);
            }
        },
        err => Debug.LogWarning("[ChooseHouseUI] Failed to load properties: " + err));
    }

    void OnBuyClicked(PropertyData property)
    {
        // Capture the plot now — the buy response arrives a frame or more later.
        Transform plot = currentPlot;

        new PropertyRepository().BuyProperty(property.property_id, resp =>
        {
            if (resp == null || !resp.success || resp.player_property_id <= 0) return;

            TerrainPlacer.Instance.Place(property, plot, resp.player_property_id);
            PlayerManager.Instance.SpendCash(property.base_price);

            if (PlotTrigger.ActivePlot != null)
            {
                PlotTrigger.ActivePlot.buyButton.SetActive(false);
                PlotTrigger.ActivePlot.gameObject.SetActive(false);
            }
            ClosePanel();
        },
        err =>
        {
            // The server returns 400 "Not enough cash" — show the panel for that.
            if (notEnoughCashPanel != null) notEnoughCashPanel.SetActive(true);
            Debug.Log("[ChooseHouseUI] Buy failed: " + err);
        });
    }
}
