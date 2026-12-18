using System;

namespace RetroHub.Core
{
    public static class LaunchLink
    {
        public static bool UsesXbsx2(Game game) =>
            string.Equals(game.System.Core, "xbsx2.dll", StringComparison.OrdinalIgnoreCase);

        public static Uri Create(char drive, Game game)
        {
            if ((drive < 'A' || drive > 'Z') && (drive < 'a' || drive > 'z'))
                throw new ArgumentOutOfRangeException(nameof(drive));

            var command = UsesXbsx2(game)
                ? "xbsx2:?cmd=xbsx2.exe"
                : "retroarch:?cmd=retroarch -L cores\\" + game.System.Core;
            var rom = drive + ":\\" + game.RomPath;
            return new Uri(command + " \"" + Uri.EscapeDataString(rom) + "\"&launchOnExit=retrohub:");
        }
    }
}
