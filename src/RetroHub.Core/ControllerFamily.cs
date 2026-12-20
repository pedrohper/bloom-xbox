namespace RetroHub.Core
{
    /// <summary>Which button names match the controller, from its USB vendor ID.</summary>
    public static class ControllerFamily
    {
        // Adapters usually report an Xbox controller, so the interface also lets the player choose.
        public static string FromVendor(int vendor)
        {
            switch (vendor)
            {
                case 0x054C: return "playstation";
                case 0x057E: return "nintendo";
                default: return "xbox";
            }
        }
    }
}
