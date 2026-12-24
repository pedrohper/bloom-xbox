using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using RetroHub.Core;
using Windows.Data.Json;
using Windows.Storage;

namespace RetroHub.Xbox
{
    internal sealed class LibraryClient
    {
        internal const int JsonLimit = 4 * 1024 * 1024;
        internal static readonly TimeSpan RequestTimeout = TimeSpan.FromSeconds(15);
        private readonly HttpClient http;
        public string Source { get; }

        private LibraryClient(Uri server, string name, AuthenticationHeaderValue credentials)
        {
            Source = BloomLibrary.Fingerprint(server.AbsoluteUri + "\n" + name);
            http = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false, UseProxy = false, UseCookies = false })
            {
                BaseAddress = server,
                Timeout = Timeout.InfiniteTimeSpan
            };
            http.DefaultRequestHeaders.Authorization = credentials;
        }

        public static async Task<LibraryClient> OpenAsync()
        {
            try
            {
                var folder = await ApplicationData.Current.LocalFolder.TryGetItemAsync("nativos") as StorageFolder;
                var file = folder == null ? null : await folder.TryGetItemAsync("biblioteca.json") as StorageFile;
                if (file == null || (await file.GetBasicPropertiesAsync()).Size > 8192) return null;
                var config = JsonObject.Parse(await FileIO.ReadTextAsync(file));
                var uri = BloomLibrary.LocalEndpoint(config.GetNamedString("url", ""));
                var name = config.GetNamedString("nome", "");
                var password = config.GetNamedString("senha", "");
                if (uri == null || string.IsNullOrWhiteSpace(name) || name.Contains(":") || password.Length == 0 ||
                    name.Any(char.IsControl) || password.Any(char.IsControl)) return null;
                var basic = Convert.ToBase64String(Encoding.UTF8.GetBytes(name + ":" + password));
                return new LibraryClient(uri, name, new AuthenticationHeaderValue("Basic", basic));
            }
            catch (Exception) { return null; }
        }

        public Task<JsonObject> SyncAsync(string body, CancellationToken token) =>
            ReadJsonAsync(HttpMethod.Post, "retro/biblioteca", body, token);

        public Task<JsonObject> InventoryAsync(string device, CancellationToken token)
        {
            if (device != "xbox" && device != "switch" && device != "celular")
                throw new InvalidDataException("Aparelho inválido.");
            var body = new JsonObject { ["aparelho"] = JsonValue.CreateStringValue(device) };
            return ReadJsonAsync(HttpMethod.Post, "retro/tem", body.Stringify(), token);
        }

        public Task<JsonObject> ListAsync(CancellationToken token) =>
            ReadJsonAsync(HttpMethod.Get, "retro/lista.json?ps2=1", null, token);

        private async Task<JsonObject> ReadJsonAsync(HttpMethod method, string path, string body, CancellationToken token)
        {
            using (var request = new HttpRequestMessage(method, path))
            using (var deadline = CancellationTokenSource.CreateLinkedTokenSource(token))
            {
                if (body != null)
                {
                    if (Encoding.UTF8.GetByteCount(body) > JsonLimit)
                        throw new InvalidDataException("A lista é grande demais para sincronizar.");
                    request.Content = new StringContent(body, Encoding.UTF8, "application/json");
                }
                deadline.CancelAfter(RequestTimeout);
                using (var response = await http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, deadline.Token))
                {
                    if (response.StatusCode == HttpStatusCode.Unauthorized || response.StatusCode == HttpStatusCode.Forbidden)
                        throw new InvalidDataException("O servidor recusou o acesso deste Xbox. Confira a configuração da biblioteca.");
                    response.EnsureSuccessStatusCode();
                    if (response.Content.Headers.ContentLength > JsonLimit)
                        throw new InvalidDataException("A resposta da biblioteca é grande demais.");
                    using (var source = await response.Content.ReadAsStreamAsync())
                    using (var data = new MemoryStream())
                    {
                        var buffer = new byte[16384];
                        int read;
                        while ((read = await source.ReadAsync(buffer, 0, buffer.Length, deadline.Token)) > 0)
                        {
                            if (data.Length + read > JsonLimit)
                                throw new InvalidDataException("A resposta da biblioteca é grande demais.");
                            data.Write(buffer, 0, read);
                        }
                        return JsonObject.Parse(Encoding.UTF8.GetString(data.ToArray()));
                    }
                }
            }
        }

        public async Task<HttpResponseMessage> OpenPartAsync(HttpMethod method, BloomSystem system, string path,
            long offset, string tag, CancellationToken token)
        {
            var escaped = string.Join("/", path.Split('/').Select(Uri.EscapeDataString));
            using (var request = new HttpRequestMessage(method, "retro/arquivo/" + system.Id + "/" + escaped))
            using (var deadline = CancellationTokenSource.CreateLinkedTokenSource(token))
            {
                if (offset > 0)
                {
                    request.Headers.Range = new RangeHeaderValue(offset, null);
                    request.Headers.IfRange = new RangeConditionHeaderValue(EntityTagHeaderValue.Parse(tag));
                }
                deadline.CancelAfter(RequestTimeout);
                return await http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, deadline.Token);
            }
        }
    }

    internal sealed class LibraryGame
    {
        public BloomSystem System { get; private set; }
        public string Entry { get; private set; }
        public string Id => System.Id + "/" + Entry;
        public long Bytes { get; private set; }
        public IReadOnlyList<string> Parts { get; private set; }

        public static LibraryGame Read(JsonObject row)
        {
            var system = BloomLibrary.Systems.FirstOrDefault(item => item.Id == row.GetNamedString("console", ""));
            var file = row.GetNamedString("arquivo", "");
            var bytes = row.GetNamedNumber("bytes", 0);
            var parts = new List<string> { file };
            foreach (var value in row.GetNamedArray("partes", new JsonArray()))
                parts.Add(value.GetString());
            if (system == null || parts.Count > 256 || !parts.All(system.Accepts) ||
                parts.Distinct(StringComparer.OrdinalIgnoreCase).Count() != parts.Count ||
                !(bytes > 0 && bytes <= 9007199254740991 && bytes == Math.Truncate(bytes)) ||
                (new[] { ".cue", ".gdi", ".m3u" }.Contains(Path.GetExtension(file), StringComparer.OrdinalIgnoreCase) && parts.Count == 1))
                return null;
            return new LibraryGame { System = system, Entry = file, Bytes = (long)bytes, Parts = parts };
        }

        public JsonObject ToJson() => new JsonObject
        {
            ["console"] = JsonValue.CreateStringValue(System.Id),
            ["arquivo"] = JsonValue.CreateStringValue(Entry),
            ["bytes"] = JsonValue.CreateNumberValue(Bytes),
            ["titulo"] = JsonValue.CreateStringValue(BloomLibrary.Title(Entry)),
            ["discos"] = JsonValue.CreateNumberValue(Parts.Count)
        };
    }
}
