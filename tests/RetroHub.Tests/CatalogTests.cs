using System;
using System.IO;
using System.Linq;
using System.Xml;
using RetroHub.Core;
using Xunit;

namespace RetroHub.Tests
{
    public sealed class CatalogTests
    {
        private const string Systems = """
            <systemList>
              <system><name>Ilha</name><fullname>Ilha Arcade</fullname><command>-L %HOME%\\cores\\ilha_libretro.dll</command></system>
              <system><name>PS2</name><fullname>PlayStation 2</fullname><command>-L "%HOME%\cores\xbsx2.dll"</command></system>
            </systemList>
            """;

        private const string Games = """
            <gameList>
              <game><path>../Ilha/A &amp; B's #50% + bônus, (ação) %23.iso</path><name>A &amp; B</name><thumbnail>/media/Ilha/a.png</thumbnail></game>
              <game><path>../ilha/a &amp; b's #50% + BÔNUS, (AÇÃO) %23.iso</path><name>Duplicado</name></game>
              <game><path>./Outro.cue</path><name>Outro</name><thumbnail>../fora.jpg</thumbnail></game>
              <game><path>../../fora.zip</path><name>Ignorado</name></game>
              <folder><path>./Pasta</path><name>Pasta</name></folder>
            </gameList>
            """;

        [Fact]
        public void OptionalGameMetadataIsBounded()
        {
            var xml = Games.Replace("<name>Outro</name>", "<name>Outro</name><releasedate>19961201</releasedate><developer>Studio</developer><desc>" + new string('a', 500) + "</desc>");
            var games = Catalog.ReadGames(Catalog.ReadSystems(Systems)[0], xml, out _);
            Assert.Equal(0, games[0].Year);
            Assert.Equal(1996, games[1].Year);
            Assert.Equal("Studio", games[1].Developer);
            Assert.Equal(341, games[1].Description.Length);
        }

        [Fact]
        public void ModsPointToTheirOriginalAndUnsafeOnesAreIgnored()
        {
            var system = Catalog.ReadSystems(Systems)[0];
            var mods = Catalog.ReadMods(system, """
                <gameList>
                  <game><path>../Mods/Ilha/B.iso</path><name>B</name><original>../Ilha/A.iso</original><kind>Coop e multiplayer</kind></game>
                  <game><path>../Mods/Ilha/A.iso</path><name>A</name><original>../Ilha/A.iso</original></game>
                  <game><path>../Mods/Ilha/C.iso</path><name>Sem original</name></game>
                  <game><path>../Mods/Ilha/D.iso</path><name>Fora</name><original>../../fora.iso</original></game>
                  <game><path>../Ilha/A.iso</path><name>Igual ao original</name><original>../Ilha/A.iso</original></game>
                </gameList>
                """, out int ignored);
            Assert.Equal(new[] { "B", "A" }, mods.Select(mod => mod.Name));
            Assert.Equal(3, ignored);
            Assert.Equal(@"Ilha|Ilha\A.iso", mods[0].OriginalKey);
            Assert.Equal(@"Ilha|Mods\Ilha\B.iso", mods[0].Key);
            Assert.Equal("Coop e multiplayer", mods[0].Kind);
            Assert.Null(Catalog.ReadGames(system, Games, out _)[0].OriginalKey);
        }

        [Fact]
        public void ReadsTheFullLibraryOnceAndKeepsSafePaths()
        {
            Catalog.ReadMarker("""
                <retropass version="1.6"><dataSources>
                  <dataSource><relativePath>RetroPassLibrary</relativePath></dataSource>
                  <dataSource><relativePath>Selecao</relativePath></dataSource>
                </dataSources></retropass>
                """);
            var systems = Catalog.ReadSystems(Systems);
            Assert.Equal(new[] { "Ilha Arcade", "PlayStation 2" }, systems.Select(s => s.Name));
            Assert.Equal("ilha_libretro.dll", systems[0].Core);
            var games = Catalog.ReadGames(systems[0], Games, out int ignored);
            Assert.Equal(3, ignored);
            Assert.Equal(2, games.Count);
            Assert.Equal(@"Ilha\A & B's #50% + bônus, (ação) %23.iso", games[0].RomPath);
            Assert.Equal(@"media\Ilha\a.png", games[0].CoverPath);
            Assert.Equal(@"RetroPassLibrary\Outro.cue", games[1].RomPath);
            Assert.Null(games[1].CoverPath);
        }

        [Theory]
        [InlineData("/../externo.png")]
        [InlineData("//servidor/pasta.png")]
        [InlineData("C:/externo.png")]
        [InlineData("/media/A.png:fluxo")]
        [InlineData("/media/.. /externo.png")]
        [InlineData("/media/NUL.png")]
        [InlineData("/media/a.svg")]
        public void RejectsUnsupportedCoverPaths(string path) => Assert.Null(LibraryPaths.Cover(path));

        [Fact]
        public void RejectsInvalidXmlAndUntrustedCommands()
        {
            Assert.Throws<InvalidDataException>(() => Catalog.ReadMarker("<retropass/>"));
            Assert.Throws<XmlException>(() => Catalog.ReadMarker("<!DOCTYPE retropass SYSTEM 'file:///none'><retropass/>"));
            Assert.Throws<InvalidDataException>(() => Catalog.ReadSystems(Systems.Replace("ilha_libretro.dll", "ilha.exe")));
            Assert.Throws<InvalidDataException>(() => Catalog.ReadSystems(Systems.Replace("<name>Ilha", "<name>../Ilha")));
        }

        [Theory]
        [InlineData("gcwii_libretro.dll")]
        [InlineData("GCWII_libretro.dll")]
        [InlineData("dolphin_libretro.dll")]
        public void UsesInstalledDolphinCoreForRetroPassAlias(string core)
        {
            var system = Catalog.ReadSystems(Systems.Replace("ilha_libretro.dll", core))[0];
            var game = Catalog.ReadGames(system, Games, out _)[0];
            var link = Uri.UnescapeDataString(LaunchLink.Create('E', game).OriginalString);
            Assert.Contains(@"cores\dolphin_libretro.dll", link);
            Assert.EndsWith("&launchOnExit=retrohub:", link);
        }

        [Theory]
        [InlineData(0, "retroarch", @"retroarch -L cores\ilha_libretro.dll")]
        [InlineData(1, "xbsx2", "xbsx2.exe")]
        public void LaunchUriPreservesQueryBoundariesAndDecodesTheRomOnce(int system, string scheme, string command)
        {
            var game = Catalog.ReadGames(Catalog.ReadSystems(Systems)[system], Games, out _)[0];
            var uri = LaunchLink.Create('R', game);
            Assert.Equal(scheme, uri.Scheme);
            Assert.Empty(uri.Fragment);
            foreach (var link in new[] { uri.OriginalString, uri.AbsoluteUri })
            {
                var parts = link.Substring(link.IndexOf('?') + 1).Split('&');
                Assert.Equal(2, parts.Length);
                Assert.Equal("cmd=" + command + " \"R:\\" + game.RomPath + "\"", Uri.UnescapeDataString(parts[0]));
                Assert.Equal("launchOnExit=retrohub:", parts[1]);
                foreach (var escaped in new[] { "%26", "%27", "%23", "%25", "%2B", "%2C", "%28", "%29", "%C3" })
                    Assert.Contains(escaped, parts[0]);
            }
        }

        [Fact]
        public void GuestSavesUseAnExtraConfigurationThatNeverReachesTheOwner()
        {
            var systems = Catalog.ReadSystems(Systems);
            var game = Catalog.ReadGames(systems[0], Games, out _)[0];
            var link = LaunchLink.Create('R', game, null, @"R:\BloomSaves\Ronaldo\retroarch.cfg");
            var command = Uri.UnescapeDataString(link.OriginalString.Split('&')[0]);
            Assert.EndsWith("--appendconfig \"R:\\BloomSaves\\Ronaldo\\retroarch.cfg\" \"R:\\" + game.RomPath + "\"", command);
            var ps2 = Catalog.ReadGames(systems[1], Games, out _)[0];
            Assert.Throws<ArgumentException>(() => LaunchLink.Create('R', ps2, null, @"R:\x.cfg"));

            var config = PlayerSaves.Config(@"R:\BloomSaves\Ronaldo");
            Assert.Contains("savefile_directory = \"R:\\BloomSaves\\Ronaldo\\saves\"", config);
            Assert.Contains("cloud_sync_enable = \"false\"", config);
            Assert.Contains("config_save_on_exit = \"false\"", config);
            Assert.False(PlayerSaves.HasOwn("Pedro"));
            Assert.False(PlayerSaves.HasOwn(""));
        }

        [Theory]
        [InlineData(0)]
        [InlineData(1)]
        public void EmulatorReturnIdentifiesOnlyTheDispatchedAttempt(int system)
        {
            var game = Catalog.ReadGames(Catalog.ReadSystems(Systems)[system], Games, out _)[0];
            var attempt = Guid.NewGuid();
            var link = LaunchLink.Create('R', game, attempt);
            var callback = new Uri(link.AbsoluteUri.Split('&')[1].Substring("launchOnExit=".Length));
            Assert.Equal(attempt.ToString(), LaunchLink.ReturnedAttempt(callback));
            Assert.Null(LaunchLink.ReturnedAttempt(new Uri("retrohub:")));
            Assert.Null(LaunchLink.ReturnedAttempt(new Uri("retrohub:invalid")));
            Assert.Null(LaunchLink.ReturnedAttempt(new Uri("file:///" + attempt)));
        }
    }
}
