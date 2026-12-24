using System;
using System.Collections.Generic;
using System.IO;
using System.Text.RegularExpressions;
using System.Xml;
using System.Xml.Linq;

namespace RetroHub.Core
{
    public sealed class GameSystem
    {
        internal GameSystem(string folder, string name, string core)
        {
            Folder = folder;
            Name = name;
            Core = core;
        }

        public string Folder { get; }
        public string Name { get; }
        public string Core { get; }
    }

    public sealed class Game
    {
        internal Game(GameSystem system, string name, string romPath, string coverPath)
        {
            System = system;
            Name = name;
            RomPath = romPath;
            CoverPath = coverPath;
        }

        public GameSystem System { get; }
        public string Name { get; }
        public string RomPath { get; }
        public string CoverPath { get; }
        public string Description { get; internal set; }
        public string Developer { get; internal set; }
        public int Year { get; internal set; }
        // Only mods have an original. It is the key of the untouched game.
        public string OriginalKey { get; internal set; }
        public string BloomId { get; internal set; }
        public string Kind { get; internal set; }
        public string Key => System.Folder + "|" + RomPath;
    }

    public static class Catalog
    {
        public const string LibraryFolder = "RetroPassLibrary";

        private static readonly Regex CoreArgument = new Regex(
            @"(?:^|\s)-L\s+""?(?:[^""\r\n]*[\\/])?([A-Za-z0-9_][A-Za-z0-9_.-]*\.dll)(?=[""\s]|$)",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

        public static void ReadMarker(string xml)
        {
            var sources = ReadRoot(xml, "retropass").Element("dataSources");
            if (sources?.Element("dataSource") == null)
                throw new InvalidDataException("RetroPass.xml sem fontes.");
            // The configured collection has one full library. Other sources are selections.
        }

        public static IReadOnlyList<GameSystem> ReadSystems(string xml)
        {
            var systems = new List<GameSystem>();
            var folders = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var system in ReadRoot(xml, "systemList").Elements("system"))
            {
                var folder = Field(system, "name");
                var core = CoreArgument.Match(Field(system, "command"));
                if (!LibraryPaths.IsSegment(folder) || !core.Success || !folders.Add(folder))
                    throw new InvalidDataException("Sistema inválido em es_systems.cfg.");

                var name = Field(system, "fullname");
                systems.Add(new GameSystem(folder, name.Length == 0 ? folder : name, core.Groups[1].Value));
            }

            if (systems.Count == 0)
                throw new InvalidDataException("es_systems.cfg sem sistemas.");
            return systems;
        }

        public static IReadOnlyList<Game> ReadGames(GameSystem system, string xml, out int ignored) =>
            Read(system, xml, false, out ignored);

        // mods.xml uses the gamelist format, plus the original game and the kind of change.
        public static IReadOnlyList<Game> ReadMods(GameSystem system, string xml, out int ignored) =>
            Read(system, xml, true, out ignored);

        private static IReadOnlyList<Game> Read(GameSystem system, string xml, bool mods, out int ignored)
        {
            var games = new List<Game>();
            var paths = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            ignored = 0;
            foreach (var entry in ReadRoot(xml, "gameList").Elements("game"))
            {
                var rom = LibraryPaths.Rom(Field(entry, "path"));
                var name = Field(entry, "name");
                var original = mods ? LibraryPaths.Rom(Field(entry, "original")) : null;
                if (rom == null || name.Length == 0 || mods && (original == null ||
                    string.Equals(original, rom, StringComparison.OrdinalIgnoreCase)) || !paths.Add(rom))
                {
                    ignored++;
                    continue;
                }

                var thumbnail = Field(entry, "thumbnail");
                var cover = LibraryPaths.Cover(thumbnail);
                if (thumbnail.Length > 0 && cover == null)
                    ignored++;
                var date = Field(entry, "releasedate");
                var description = Field(entry, "desc");
                var developer = Field(entry, "developer");
                games.Add(new Game(system, name, rom, cover)
                {
                    Year = date.Length >= 4 && int.TryParse(date.Substring(0, 4), out var year) && year >= 1950 && year <= 2100 ? year : 0,
                    Developer = developer.Length <= 100 ? developer : "",
                    OriginalKey = original == null ? null : system.Folder + "|" + original,
                    Kind = mods ? Field(entry, "kind") : "",
                    Description = description.Length > 340 ? description.Substring(0, 340) + "…" : description
                });
            }
            return games;
        }

        private static XElement ReadRoot(string text, string rootName)
        {
            using (var source = new StringReader(text))
            using (var reader = XmlReader.Create(source, new XmlReaderSettings
            {
                DtdProcessing = DtdProcessing.Prohibit,
                XmlResolver = null,
                MaxCharactersInDocument = 24 * 1024 * 1024
            }))
            {
                var root = XDocument.Load(reader).Root;
                if (root == null || root.Name != rootName)
                    throw new InvalidDataException("Lista inválida. Elemento esperado: " + rootName);
                return root;
            }
        }

        private static string Field(XElement entry, string name) =>
            entry.Element(name)?.Value.Trim() ?? "";
    }
}
