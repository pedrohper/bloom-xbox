using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Xml;
using System.Xml.Linq;

namespace RetroHub.Core
{
    public sealed class BloomSystem
    {
        internal BloomSystem(string id, string folder, string name, string core, string formats)
        {
            Id = id;
            GameSystem = new GameSystem(folder, name, core + ".dll");
            Formats = formats.Split(' ');
        }

        public string Id { get; }
        public GameSystem GameSystem { get; }
        public IReadOnlyList<string> Formats { get; }

        public bool Accepts(string path) => BloomLibrary.IsRelativePath(path) &&
            Formats.Contains(Path.GetExtension(path).TrimStart('.'), StringComparer.OrdinalIgnoreCase);
    }

    public static class BloomLibrary
    {
        public const string RecordFile = "bloom.xml";
        public const string PublishedPrefix = "Bloom-jogo-";
        public const string PendingPrefix = "Bloom-pendente-";

        public static IReadOnlyList<BloomSystem> Systems { get; } = new[]
        {
            new BloomSystem("nes", "NES", "Nintendo (NES)", "fceumm_libretro", "nes fds unf unif zip 7z"),
            new BloomSystem("snes", "Snes", "Super Nintendo", "snes9x_libretro", "sfc smc zip 7z"),
            new BloomSystem("n64", "N64", "Nintendo 64", "mupen64plus_next_libretro", "n64 z64 v64 zip 7z"),
            new BloomSystem("gc", "GameCube", "GameCube", "dolphin_libretro", "iso gcm gcz rvz ciso"),
            new BloomSystem("wii", "Wii", "Wii", "dolphin_libretro", "iso wbfs rvz gcz wad"),
            new BloomSystem("gbc", "GameboyColor", "Game Boy Color", "gambatte_libretro", "gb gbc sgb zip 7z"),
            new BloomSystem("gba", "GameboyAdvanced", "Game Boy Advance", "mgba_libretro", "gba zip 7z"),
            new BloomSystem("nds", "NDS", "Nintendo DS", "melonds_libretro", "nds zip 7z"),
            new BloomSystem("megadrive", "SegaGenesis", "Mega Drive", "genesis_plus_gx_libretro", "md gen bin smd zip 7z"),
            new BloomSystem("mastersystem", "MasterSystem", "Master System", "genesis_plus_gx_libretro", "sms zip 7z"),
            new BloomSystem("dreamcast", "Dreamcast", "Dreamcast", "flycast_libretro", "gdi cdi chd cue bin raw wav"),
            new BloomSystem("psx", "PS1", "PlayStation", "pcsx_rearmed_libretro", "cue chd pbp m3u bin wav"),
            new BloomSystem("psp", "PSP", "PSP", "ppsspp_libretro", "iso cso pbp chd"),
            new BloomSystem("ps2", "ps2", "PlayStation 2", "xbsx2", "iso chd cso bin cue"),
        };

        public static bool IsRelativePath(string path) => !string.IsNullOrEmpty(path) && path.Length <= 768 &&
            !path.Contains("..") && path.Split('/').All(part => part.Length <= 255 && LibraryPaths.IsSegment(part) &&
                !part.StartsWith(".", StringComparison.Ordinal) &&
                !part.StartsWith(PublishedPrefix, StringComparison.OrdinalIgnoreCase) &&
                !part.StartsWith(PendingPrefix, StringComparison.OrdinalIgnoreCase) &&
                !string.Equals(part, RecordFile, StringComparison.OrdinalIgnoreCase) &&
                !string.Equals(part, "bios", StringComparison.OrdinalIgnoreCase) &&
                !string.Equals(part, "saves", StringComparison.OrdinalIgnoreCase) &&
                !string.Equals(part, "save", StringComparison.OrdinalIgnoreCase));

        public static Uri LocalEndpoint(string text)
        {
            if (text == null || !Uri.TryCreate(text, UriKind.Absolute, out var uri) ||
                uri.Scheme != "http" || uri.Port != 8099 || uri.UserInfo.Length != 0 || uri.HostNameType != UriHostNameType.IPv4 ||
                !uri.Host.StartsWith("192.168.", StringComparison.Ordinal)) return null;
            var canonical = "http://" + uri.Host + ":8099";
            return text == canonical || text == canonical + "/" ? uri : null;
        }

        // Nome curto: o caminho inteiro no Xbox não pode passar de 260 caracteres.
        public static string ManagedFolder(string id, string prefix) => prefix + Fingerprint(id.ToUpperInvariant()).Substring(0, 16);

        public static string Fingerprint(string text)
        {
            using (var hash = SHA256.Create())
                return BitConverter.ToString(hash.ComputeHash(Encoding.UTF8.GetBytes(text))).Replace("-", "").ToLowerInvariant();
        }

        public static string SourceId(Game game)
        {
            if (game.BloomId != null) return game.BloomId;
            var platform = Systems.FirstOrDefault(system => string.Equals(system.GameSystem.Folder, game.System.Folder,
                StringComparison.OrdinalIgnoreCase));
            if (platform == null) return null;
            var rom = game.RomPath.Replace('\\', '/');
            var prefix = platform.GameSystem.Folder + "/";
            var libraryRelative = rom.StartsWith(Catalog.LibraryFolder + "/", StringComparison.OrdinalIgnoreCase);
            if (libraryRelative) rom = rom.Substring(Catalog.LibraryFolder.Length + 1);
            var inSystem = rom.StartsWith(prefix, StringComparison.OrdinalIgnoreCase);
            if (!inSystem && !(libraryRelative && !rom.Contains("/"))) return null;
            var file = inSystem ? rom.Substring(prefix.Length) : rom;
            return platform.Accepts(file) ? platform.Id + "/" + file : null;
        }

        public static bool MatchesContentRange(string value, long offset, long total)
        {
            return value != null && offset >= 0 && offset < total &&
                value == FormattableString.Invariant($"bytes {offset}-{total - 1}/{total}");
        }

        public static string Title(string file) => Path.GetFileNameWithoutExtension(file);

        public static string WriteRecord(BloomSystem system, string entry, IReadOnlyDictionary<string, long> parts)
        {
            ValidateRecord(system, entry, parts);
            return new XElement("bloom", new XAttribute("entry", entry),
                parts.Select(part => new XElement("file", new XAttribute("path", part.Key),
                    new XAttribute("bytes", part.Value)))).ToString();
        }

        public static BloomRecord ReadRecord(BloomSystem system, string xml)
        {
            try
            {
                using (var source = new StringReader(xml))
                using (var reader = XmlReader.Create(source, new XmlReaderSettings
                {
                    DtdProcessing = DtdProcessing.Prohibit,
                    XmlResolver = null,
                    MaxCharactersInDocument = 1024 * 1024
                }))
                {
                    var root = XElement.Load(reader);
                    if (root.Name != "bloom") return null;
                    var entry = (string)root.Attribute("entry");
                    var parts = new Dictionary<string, long>(StringComparer.OrdinalIgnoreCase);
                    foreach (var part in root.Elements())
                    {
                        var path = (string)part.Attribute("path");
                        if (part.Name != "file" || path == null || parts.ContainsKey(path) ||
                            !long.TryParse((string)part.Attribute("bytes"), NumberStyles.None, CultureInfo.InvariantCulture, out var size))
                            return null;
                        parts.Add(path, size);
                    }
                    ValidateRecord(system, entry, parts);
                    return new BloomRecord(system, entry, parts);
                }
            }
            catch (Exception error) when (error is XmlException || error is InvalidDataException)
            {
                return null;
            }
        }

        private static void ValidateRecord(BloomSystem system, string entry, IReadOnlyDictionary<string, long> parts)
        {
            if (!system.Accepts(entry) || !parts.Keys.Contains(entry, StringComparer.Ordinal) || parts.Count > 256 ||
                parts.Any(part => !system.Accepts(part.Key) || part.Value <= 0))
                throw new InvalidDataException("Registro do jogo inválido.");
        }
    }

    public sealed class BloomRecord
    {
        internal BloomRecord(BloomSystem system, string entry, IReadOnlyDictionary<string, long> files)
        {
            System = system;
            Entry = entry;
            Files = files;
        }

        public BloomSystem System { get; }
        public string Entry { get; }
        public IReadOnlyDictionary<string, long> Files { get; }
        public string Id => System.Id + "/" + Entry;
        public string Folder => BloomLibrary.ManagedFolder(Id, BloomLibrary.PublishedPrefix);

        public Game ToGame(GameSystem system) => new Game(system, BloomLibrary.Title(Entry),
            System.GameSystem.Folder + "\\" + Folder + "\\" + Entry.Replace('/', '\\'), null) { BloomId = Id };
    }
}
