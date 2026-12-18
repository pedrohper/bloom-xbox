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

            // RetroPass uses an alias for Dolphin. RetroArch ships the original DLL.
            var core = string.Equals(game.System.Core, "gcwii_libretro.dll", StringComparison.OrdinalIgnoreCase)
                ? "dolphin_libretro.dll"
                : game.System.Core;
            var command = UsesXbsx2(game)
                ? "xbsx2:?cmd=xbsx2.exe"
                : "retroarch:?cmd=retroarch -L cores\\" + core;
            var rom = drive + ":\\" + game.RomPath;
            return new Uri(command + " \"" + Uri.EscapeDataString(rom) + "\"&launchOnExit=retrohub:");
        }
    }
}
