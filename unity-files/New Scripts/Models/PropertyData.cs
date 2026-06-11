namespace EstateBuilder.Models
{
    /// <summary>
    /// Catalog/template of a buyable property (GET /properties).
    /// asset_ref = prefab path under Resources/, image_ref = sprite path.
    ///
    /// PUBLIC FIELDS for JsonUtility. Note is_developable is now a bool (the JSON
    /// value is true/false from PostgreSQL BOOLEAN), where SQLite used 0/1.
    /// </summary>
    [System.Serializable]
    public class PropertyData
    {
        public int    property_id;
        public string name;
        public string description;
        public string type;
        public double base_price;
        public string zone;
        public bool   is_developable;
        public string asset_ref;
        public string image_ref;
    }
}
