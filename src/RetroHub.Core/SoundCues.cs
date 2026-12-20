namespace RetroHub.Core
{
    public static class SoundCues
    {
        public static string Bundled(string name)
        {
            switch (name)
            {
                case "move": case "open": case "back": case "star": case "tab":
                    return name;
                case "settings": case "controls": case "album": case "user":
                    return "open";
                default:
                    return null;
            }
        }
    }
}
