using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using RetroHub.Core;
using Windows.ApplicationModel;
using Windows.Data.Json;

namespace RetroHub.Xbox
{
    public sealed partial class MainPage
    {
        private const string InventorySetting = "bloomLibraryInventory";
        private LibraryClient libraryClient;
        private LibraryDrive libraryDrive;
        private Task libraryJob;
        private CancellationTokenSource libraryWork;
        private CancellationTokenSource libraryNetwork;
        private CancellationTokenSource libraryPresence;
        private bool libraryBusy, librarySuspended, libraryProfile;
        private Dictionary<string, LibraryGame> libraryRemote = new Dictionary<string, LibraryGame>(StringComparer.OrdinalIgnoreCase);
        private readonly HashSet<string> libraryOriginals = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        private bool LibraryCanWork => libraryClient != null && libraryProfile && visible && active &&
            !librarySuspended && !launching && !openingPort && catalogLoaded;

        private async Task LoadLibraryConfigAsync()
        {
            libraryClient = await LibraryClient.OpenAsync();
            if (libraryClient != null) libraryDrive = new LibraryDrive(libraryClient);
            await SendLibraryStateAsync();
        }

        private async void SuspendLibrary(object sender, SuspendingEventArgs args)
        {
            librarySuspended = true;
            var deferral = args.SuspendingOperation.GetDeferral();
            try
            {
                var job = StopLibraryAsync();
                await Task.WhenAny(job, Task.Delay(TimeSpan.FromSeconds(3)));
            }
            finally { deferral.Complete(); }
        }

        private async Task StopLibraryAsync()
        {
            libraryNetwork?.Cancel();
            libraryPresence?.Cancel();
            libraryWork?.Cancel();
            if (libraryJob != null) await libraryJob;
        }

        private IEnumerable<string> LibraryLocalIds() => catalog.Games.Select(BloomLibrary.SourceId)
            .Where(id => id != null).Concat(libraryOriginals).Distinct(StringComparer.OrdinalIgnoreCase)
            .OrderBy(id => id, StringComparer.OrdinalIgnoreCase);

        private static JsonArray LibraryStrings(IEnumerable<string> values)
        {
            var result = new JsonArray();
            foreach (var value in values) result.Add(JsonValue.CreateStringValue(value));
            return result;
        }

        private async Task SendLibraryStateAsync()
        {
            if (libraryClient == null || !pageReady || !catalogLoaded) return;
            var inventory = await ReadLibraryInventoryAsync();
            Send("libraryState", new JsonObject
            {
                ["enabled"] = JsonValue.CreateBooleanValue(true),
                ["ssd"] = JsonValue.CreateBooleanValue(catalog.Root != null),
                ["local"] = LibraryStrings(LibraryLocalIds()),
                ["baixados"] = LibraryStrings(catalog.BloomGames.Keys),
                ["livre"] = inventory?["livre"] ?? JsonValue.CreateNullValue(),
                ["total"] = inventory?["total"] ?? JsonValue.CreateNullValue()
            });
        }

        private async Task<JsonObject> ReadLibraryInventoryAsync()
        {
            var drive = catalog.Root;
            if (drive == null) return null;
            try
            {
                var space = await LibraryDrive.SpaceAsync(drive);
                if (catalog.Root != drive || !catalogLoaded) return null;
                return new JsonObject
                {
                    ["livre"] = JsonValue.CreateNumberValue(space.Item1),
                    ["total"] = JsonValue.CreateNumberValue(space.Item2),
                    ["jogos"] = LibraryStrings(LibraryLocalIds())
                };
            }
            catch (Exception) { return null; }
        }

        private async Task HandleLibraryAsync(string type, JsonObject message)
        {
            if (type == "libraryProfile")
            {
                libraryProfile = message.GetNamedBoolean("enabled", false);
                if (!libraryProfile) await StopLibraryAsync();
                return;
            }
            if (type == "librarySync")
            {
                await QueryLibraryAsync(message);
                return;
            }
            if (type == "libraryTem")
            {
                await QueryPresenceAsync(message);
                return;
            }
            if (type == "libraryPause")
            {
                libraryWork?.Cancel();
                return;
            }
            if (libraryJob != null || !LibraryCanWork || catalog.Root == null)
            {
                SendLibraryJob(message.GetNamedString("id", ""), "paused", "Aguarde o Xbox e confira o SSD.");
                return;
            }

            using (var work = new CancellationTokenSource())
            {
                libraryWork = work;
                libraryJob = RunLibraryJobAsync(type, message.GetNamedString("id", ""), work.Token);
                try { await libraryJob; }
                finally
                {
                    libraryJob = null;
                    libraryWork = null;
                }
            }
        }

        private async Task QueryPresenceAsync(JsonObject message)
        {
            var result = new JsonObject { ["request"] = JsonValue.CreateNumberValue(message.GetNamedNumber("request", 0)) };
            if (LibraryCanWork)
            {
                libraryPresence?.Cancel();
                using (var network = new CancellationTokenSource())
                {
                    libraryPresence = network;
                    try
                    {
                        result["answer"] = await libraryClient.InventoryAsync(message.GetNamedString("aparelho", ""), network.Token);
                    }
                    catch (Exception) { result["error"] = JsonValue.CreateStringValue("Inventário do aparelho indisponível."); }
                    finally { if (libraryPresence == network) libraryPresence = null; }
                }
            }
            Send("libraryTemResult", result);
        }

        private async Task QueryLibraryAsync(JsonObject message)
        {
            var request = message.GetNamedNumber("request", 0);
            var result = new JsonObject { ["request"] = JsonValue.CreateNumberValue(request) };
            if (libraryBusy || !LibraryCanWork)
            {
                Send("librarySyncResult", result);
                return;
            }
            libraryBusy = true;
            using (var network = new CancellationTokenSource())
            {
                libraryNetwork = network;
                try
                {
                    await SyncLibraryAsync(message.GetNamedString("body", "{}"), result, network.Token);
                }
                catch (Exception error) when (error is InvalidDataException || error is FormatException)
                {
                    result["error"] = JsonValue.CreateStringValue(error is InvalidDataException ? error.Message : "Resposta inválida da biblioteca.");
                }
                catch (Exception)
                {
                    result["error"] = JsonValue.CreateStringValue("Biblioteca sem conexão. As mudanças ficam guardadas neste Xbox.");
                }
                finally
                {
                    libraryNetwork = null;
                    libraryBusy = false;
                }
            }
            Send("librarySyncResult", result);
        }

        private async Task SyncLibraryAsync(string text, JsonObject result, CancellationToken token)
        {
            if (text.Length > LibraryClient.JsonLimit || !JsonObject.TryParse(text, out var body))
                throw new InvalidDataException("Mudanças demais para sincronizar.");
            if (body.ContainsKey("inventario")) body.Remove("inventario");
            var inventory = libraryJob == null ? await ReadLibraryInventoryAsync() : null;
            var inventoryStamp = inventory == null ? null :
                BloomLibrary.Fingerprint(libraryClient.Source + "\n" + inventory.Stringify());
            if (inventoryStamp != null && !(settings.TryGetValue(InventorySetting, out var previous) &&
                string.Equals(inventoryStamp, previous as string, StringComparison.Ordinal)))
                body["inventario"] = inventory;
            var answer = await libraryClient.SyncAsync(body.Stringify(), token);
            if (answer.GetNamedString("eu", "") != "xbox" || !answer.TryGetValue("aparelhos", out var devices) ||
                devices.ValueType != JsonValueType.Array)
                throw new InvalidDataException("A configuração da biblioteca precisa identificar o Xbox no servidor.");
            result["answer"] = answer;
            if (inventoryStamp != null && body.ContainsKey("inventario")) settings[InventorySetting] = inventoryStamp;

            var list = await libraryClient.ListAsync(token);
            if (!list.TryGetValue("jogos", out var games) || games.ValueType != JsonValueType.Array)
                throw new InvalidDataException("O servidor não enviou a lista de jogos.");
            var remote = new Dictionary<string, LibraryGame>(StringComparer.OrdinalIgnoreCase);
            var publicList = new JsonArray();
            foreach (var value in games.GetArray())
            {
                LibraryGame game;
                try { game = LibraryGame.Read(value.GetObject()); }
                catch (Exception) { continue; }
                if (game == null || remote.ContainsKey(game.Id)) continue;
                remote.Add(game.Id, game);
                publicList.Add(game.ToJson());
            }
            token.ThrowIfCancellationRequested();
            libraryRemote = remote;
            result["jogos"] = publicList;
            if (inventory != null) await SendLibraryStateAsync();
        }

        private async Task RunLibraryJobAsync(string type, string id, CancellationToken token)
        {
            var state = "done";
            string message = null;
            long missing = 0;
            var changed = false;
            var removing = false;
            try
            {
                if (type == "libraryRemove")
                {
                    if (!catalog.BloomGames.TryGetValue(id, out var record))
                    {
                        SendLibraryJob(id, "original", "Este jogo já estava no SSD. O Bloom não apaga.");
                        return;
                    }
                    removing = true;
                    await LibraryDrive.RemoveAsync(catalog.Root, record, token);
                    catalog.UnregisterBloomGame(id);
                    changed = true;
                }
                else
                {
                    if (!libraryRemote.TryGetValue(id, out var game))
                        throw new InvalidDataException("Este jogo não está na lista atual do servidor.");
                    if (LibraryLocalIds().Contains(id, StringComparer.OrdinalIgnoreCase))
                    {
                        SendLibraryJob(id, "original", "Este jogo já estava no SSD. O Bloom não apaga.");
                        return;
                    }
                    var last = DateTime.MinValue;
                    var record = await libraryDrive.DownloadAsync(catalog.Root, game, (done, total) =>
                    {
                        if (done != total && DateTime.UtcNow - last < TimeSpan.FromMilliseconds(500)) return;
                        last = DateTime.UtcNow;
                        SendLibraryJob(id, "downloading", null, done, total);
                    }, token);
                    if (record != null)
                    {
                        catalog.RegisterBloomGame(record);
                        changed = true;
                    }
                    else
                    {
                        libraryOriginals.Add(id);
                        await SendLibraryStateAsync();
                        state = "original";
                        message = "Este jogo já estava no SSD. O Bloom não apaga.";
                    }
                }
            }
            catch (LibrarySpaceException error) { state = "space"; missing = error.Missing; message = error.Message; }
            catch (OperationCanceledException) when (token.IsCancellationRequested) { state = "paused"; }
            catch (InvalidDataException error) { state = "error"; message = error.Message; }
            catch (Exception) { state = "error"; message = "Não foi possível terminar. Confira a rede e o SSD."; }

            if (changed) await PublishCatalogAsync(true);
            else if (removing) await LoadCatalogAsync(true);
            SendLibraryJob(id, state, message, missing: missing);
        }

        private void SendLibraryJob(string id, string state, string message, long done = 0, long total = 0, long missing = 0)
        {
            Send("libraryJob", new JsonObject
            {
                ["id"] = JsonValue.CreateStringValue(id),
                ["state"] = JsonValue.CreateStringValue(state),
                ["message"] = JsonValue.CreateStringValue(message ?? ""),
                ["done"] = JsonValue.CreateNumberValue(done),
                ["total"] = JsonValue.CreateNumberValue(total),
                ["missing"] = JsonValue.CreateNumberValue(missing)
            });
        }
    }
}
