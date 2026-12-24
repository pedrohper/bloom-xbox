using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Xml;
using RetroHub.Core;
using Windows.Data.Json;
using Windows.Storage;
using Windows.Storage.Streams;

namespace RetroHub.Xbox
{
    internal sealed class UsbCatalog
    {
        private StorageFolder library;
        private IReadOnlyList<GameSystem> configuredSystems = Array.Empty<GameSystem>();
        public StorageFolder Root { get; private set; }
        public StorageFolder Avatars { get; private set; }
        public StorageFolder Artwork { get; private set; }
        public string ArtIndex { get; private set; } = "";
        public string AvatarIndex { get; private set; } = "";
        public string Extras { get; private set; } = "";
        public string Capacity { get; private set; } = "";
        public char Drive { get; private set; }
        public string Unit { get; private set; } = "SSD não encontrado";
        public string Issue { get; private set; }
        public List<GameSystem> Systems { get; } = new List<GameSystem>();
        public List<Game> Games { get; } = new List<Game>();
        public Dictionary<string, BloomRecord> BloomGames { get; } = new Dictionary<string, BloomRecord>(StringComparer.OrdinalIgnoreCase);

        // Older SSD indexes include the administrator QR. Never forward it to WebView.
        private static string PublicExtras(string raw)
        {
            if (!JsonObject.TryParse(raw, out var index)) return "";
            if (!index.TryGetValue("party", out var entry)) return raw;
            var guest = new JsonObject();
            if (entry.ValueType == JsonValueType.Object)
            {
                var party = entry.GetObject();
                foreach (var field in new[] { "url", "qr", "audit" })
                    if (party.TryGetValue(field, out var value)) guest[field] = value;
            }
            index["party"] = guest;
            return index.Stringify();
        }

        public async Task LoadAsync()
        {
            Capacity = "";
            Systems.Clear();
            configuredSystems = Array.Empty<GameSystem>();
            Games.Clear();
            BloomGames.Clear();
            Issue = null;
            Root = null;
            Avatars = null;
            Artwork = null;
            ArtIndex = "";
            AvatarIndex = "";
            Extras = "";
            Unit = "SSD não encontrado";
            var devices = await KnownFolders.RemovableDevices.GetFoldersAsync();
            var foundMarker = false;
            foreach (var device in devices)
            {
                try
                {
                    var marker = await device.TryGetItemAsync("RetroPass.xml") as StorageFile;
                    if (marker == null)
                        continue;

                    foundMarker = true;
                    Unit = string.IsNullOrEmpty(device.Path) ? device.Name : device.Path;
                    Catalog.ReadMarker(await FileIO.ReadTextAsync(marker));
                    var folder = await device.TryGetItemAsync(Catalog.LibraryFolder) as StorageFolder;
                    if (folder == null)
                        throw new InvalidDataException("Pasta RetroPassLibrary ausente.");

                    var drivePath = Path.GetPathRoot(folder.Path);
                    if (drivePath == null || drivePath.Length != 3 || drivePath[1] != ':')
                        throw new InvalidDataException("A unidade do SSD não tem uma letra.");
                    var config = await folder.GetFileAsync("es_systems.cfg");
                    configuredSystems = Catalog.ReadSystems(await FileIO.ReadTextAsync(config));

                    library = folder;
                    Root = device;
                    // Optional artwork must never prevent the catalog from loading.
                    try { Avatars = await device.TryGetItemAsync("BloomAvatars") as StorageFolder; }
                    catch (Exception) { Avatars = null; }
                    if (Avatars != null)
                    {
                        try
                        {
                            var file = await Avatars.TryGetItemAsync("Bloom.cfg") as StorageFile;
                            if (file != null && (await file.GetBasicPropertiesAsync()).Size <= 4194304)
                                Extras = PublicExtras(await FileIO.ReadTextAsync(file));
                        }
                        catch (Exception) { Extras = ""; }
                        try
                        {
                            var list = await Avatars.TryGetItemAsync("avatars.cfg") as StorageFile;
                            if (list != null && (await list.GetBasicPropertiesAsync()).Size <= 262144)
                                AvatarIndex = await FileIO.ReadTextAsync(list);
                        }
                        catch (Exception) { AvatarIndex = ""; }
                        // A separate optional pack survives regeneration of the saves index.
                        try
                        {
                            var folderArt = await Avatars.TryGetItemAsync("Art") as StorageFolder;
                            if (folderArt != null)
                            {
                                var manifest = await folderArt.GetFileAsync("index.cfg");
                                if ((await manifest.GetBasicPropertiesAsync()).Size <= 1048576)
                                {
                                    ArtIndex = await FileIO.ReadTextAsync(manifest);
                                    Artwork = folderArt;
                                }
                            }
                        }
                        catch (Exception) { ArtIndex = ""; Artwork = null; }
                    }
                    try
                    {
                        var space = await LibraryDrive.SpaceAsync(device);
                        Capacity = (space.Item1 >> 30) + " GiB livres de " + (space.Item2 >> 30) + " GiB";
                    }
                    catch (Exception) { Capacity = ""; }
                    Drive = drivePath[0];
                    Issue = null;
                    await ReadGamesAsync(configuredSystems);
                    await ReadBloomGamesAsync();
                    return;
                }
                catch (Exception error)
                {
                    Issue = Describe("Falha ao ler o SSD", error);
                }
            }

            if (Issue == null && !foundMarker)
                Issue = "Conecte o SSD com RetroPass.xml na raiz.";
        }

        private async Task ReadGamesAsync(IReadOnlyList<GameSystem> systems)
        {
            var invalid = 0;
            var unavailable = 0;
            string detail = null;
            foreach (var system in systems)
            {
                try
                {
                    var folder = await library.GetFolderAsync(system.Folder);
                    var list = await folder.GetFileAsync("gamelist.xml");
                    var games = Catalog.ReadGames(system, await FileIO.ReadTextAsync(list), out int ignored);
                    invalid += ignored;
                    Systems.Add(system);
                    Games.AddRange(games.OrderBy(game => game.Name, StringComparer.CurrentCultureIgnoreCase));
                    try
                    {
                        // Optional. A broken mod list never hides the original games.
                        if (await folder.TryGetItemAsync("mods.xml") is StorageFile mods)
                        {
                            Games.AddRange(Catalog.ReadMods(system, await FileIO.ReadTextAsync(mods), out ignored));
                            invalid += ignored;
                        }
                    }
                    catch (Exception error)
                    {
                        detail = Describe("mods.xml de " + system.Name, error);
                        unavailable++;
                    }
                }
                catch (Exception error) when (error is IOException || error is UnauthorizedAccessException ||
                                              error is XmlException || error is InvalidDataException)
                {
                    unavailable++;
                    detail = Describe("gamelist.xml de " + system.Name, error);
                }
            }

            if (invalid > 0)
                Issue = invalid + " entradas ou capas ignoradas.";
            if (unavailable > 0)
                Issue = (Issue == null ? "" : Issue + " ") + unavailable + " listas indisponíveis. " + detail;
        }

        private async Task ReadBloomGamesAsync()
        {
            foreach (var platform in BloomLibrary.Systems)
            {
                var fallback = platform.GameSystem;
                try
                {
                    if (!(await Root.TryGetItemAsync(fallback.Folder) is StorageFolder folder)) continue;
                    foreach (var item in await folder.GetFoldersAsync())
                    {
                        if (!item.Name.StartsWith(BloomLibrary.PublishedPrefix, StringComparison.OrdinalIgnoreCase)) continue;
                        try
                        {
                            var record = await LibraryDrive.ReadRecordAsync(platform, item);
                            if (record == null || BloomGames.ContainsKey(record.Id)) continue;
                            if (await LibraryDrive.IsCompleteAsync(item, record)) RegisterBloomGame(record);
                            else BloomGames.Add(record.Id, record);
                        }
                        catch (Exception) { /* Uma pasta do Bloom com erro não impede a leitura das outras. */ }
                    }
                }
                catch (Exception) { /* A biblioteca do RetroPass continua disponível. */ }
            }
        }

        public void RegisterBloomGame(BloomRecord record)
        {
            BloomGames[record.Id] = record;
            if (Games.Any(game => string.Equals(game.BloomId, record.Id, StringComparison.OrdinalIgnoreCase))) return;
            var fallback = record.System.GameSystem;
            var system = configuredSystems.FirstOrDefault(item => string.Equals(item.Folder, fallback.Folder,
                StringComparison.OrdinalIgnoreCase)) ?? fallback;
            if (!Systems.Contains(system)) Systems.Add(system);
            Games.Add(record.ToGame(system));
        }

        public void UnregisterBloomGame(string id)
        {
            BloomGames.Remove(id);
            var index = Games.FindIndex(game => string.Equals(game.BloomId, id, StringComparison.OrdinalIgnoreCase));
            if (index < 0) return;
            var system = Games[index].System;
            Games.RemoveAt(index);
            if (!Games.Any(game => game.System == system)) Systems.Remove(system);
        }

        public async Task<IRandomAccessStream> ReadCoverAsync(Game game)
        {
            var parts = game.CoverPath.Split('\\');
            var folder = library;
            for (int i = 0; i < parts.Length - 1; i++)
                folder = await folder.GetFolderAsync(parts[i]);

            var file = await folder.GetFileAsync(parts[parts.Length - 1]);
            var prefix = library.Path.TrimEnd('\\') + "\\";
            if (string.IsNullOrEmpty(file.Path) || !file.Path.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
                throw new UnauthorizedAccessException("Capa fora de RetroPassLibrary.");
            return await file.OpenReadAsync();
        }

        internal static string Describe(string context, Exception error)
        {
            // .NET's exception text stays useful for invalid XML/paths. Other WinRT messages
            // can contain the full filename, so use the type and HRESULT for I/O failures.
            var detail = error is InvalidDataException || error is XmlException
                ? error.Message
                : error is UnauthorizedAccessException ? "Acesso negado." : error.GetType().Name;
            return context + ". " + detail + " (0x" + error.HResult.ToString("X8") + ")";
        }
    }
}
