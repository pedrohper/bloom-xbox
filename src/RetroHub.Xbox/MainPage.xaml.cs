using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;
using RetroHub.Core;
using Windows.ApplicationModel;
using Windows.Data.Json;
using Windows.Storage;
using Windows.Media.Core;
using Windows.Media.Playback;
using Windows.System;
using Windows.UI.Core;
using Windows.UI.Xaml;
using Windows.UI.Xaml.Controls;

namespace RetroHub.Xbox
{
    public sealed partial class MainPage : Page
    {
        private const string Origin = "https://retrohub.invalid";
        private const string Home = Origin + "/index.html";
        private const string LastGame = "lastGame";
        private readonly GamepadInput input = new GamepadInput();
        private readonly UsbCatalog catalog = new UsbCatalog();
        private readonly Windows.Foundation.Collections.IPropertySet settings = ApplicationData.Current.LocalSettings.Values;

        private bool started;
        private bool visible;
        private bool active;
        private bool pageReady;
        private bool catalogLoaded;
        private bool launching;
        private bool diagnosticsOpen;
        private int returnCount;
        private string returnedAttempt;
        private string browserVersion = "Indisponível";
        private string lastError;
        private string nativeError;
        private JsonArray serializedSystems;
        private readonly Dictionary<string, MediaPlayer> cues = new Dictionary<string, MediaPlayer>();
        private bool rendererRetried;

        private readonly Dictionary<string, StorageFile> soundPack = new Dictionary<string, StorageFile>();

        private MediaPlayer music;
        private bool musicEnabled;
        private async Task LoadSoundPackAsync()
        {
            foreach (var player in cues.Values) player.Dispose();
            cues.Clear();
            music?.Dispose();
            music = null;
            soundPack.Clear();
            if (catalog.Avatars == null) return;
            try
            {
                var track = await catalog.Avatars.TryGetItemAsync("music.wav") as StorageFile;
                if (track != null)
                {
                    music = new MediaPlayer { AutoPlay = false, Volume = 0.18, IsLoopingEnabled = true };
                    music.CommandManager.IsEnabled = false;
                    music.Source = MediaSource.CreateFromStorageFile(track);
                }
            }
            catch (Exception) { music = null; }
            foreach (var name in new[] { "album", "settings", "controls", "user" })
            {
                try
                {
                    var file = await catalog.Avatars.TryGetItemAsync("switch-" + name + ".wav") as StorageFile;
                    if (file != null) soundPack[name] = file;
                }
                catch (Exception) { /* The built-in cues remain available. */ }
            }
        }

        private void PlayCue(string name)
        {
            var fallback = SoundCues.Bundled(name);
            if (!active || !visible || fallback == null) return;

            cues.TryGetValue(name, out var player);
            try
            {
                if (player == null)
                {
                    player = new MediaPlayer { AutoPlay = false, Volume = 0.65 };
                    cues.Add(name, player);
                    player.CommandManager.IsEnabled = false;
                    if (soundPack.TryGetValue(name, out var file))
                    {
                        var dispatcher = Dispatcher;
                        player.MediaFailed += (failed, args) =>
                        {
                            _ = dispatcher.RunAsync(CoreDispatcherPriority.Normal, () => RetryBundledCue(name, failed));
                        };
                        player.Source = MediaSource.CreateFromStorageFile(file);
                    }
                    else
                        player.Source = MediaSource.CreateFromUri(new Uri("ms-appx:///Web/" + fallback + ".wav"));
                }
                else
                    player.PlaybackSession.Position = TimeSpan.Zero;
                player.Play();
            }
            catch (Exception error)
            {
                lastError = UsbCatalog.Describe("Som indisponível", error);
                RetryBundledCue(name, player);
            }
        }

        private void RetryBundledCue(string name, MediaPlayer failed)
        {
            // A late MediaFailed event from a previous SSD scan must not evict the new player.
            if (!cues.TryGetValue(name, out var current) || current != failed) return;
            cues.Remove(name);
            failed.Dispose();
            if (soundPack.Remove(name)) PlayCue(name);
        }

        public MainPage()
        {
            InitializeComponent();
            var window = Window.Current;
            window.Activated += OnWindowActivated;
            window.VisibilityChanged += (sender, args) =>
            {
                visible = args.Visible;
                UpdateInput();
            };
            Window.Current.CoreWindow.KeyDown += OnKeyDown;
            SystemNavigationManager.GetForCurrentView().BackRequested += (sender, args) => args.Handled = true;
            input.Pressed += OnInput;
        }

        public async void ActivatePage(bool returning, string attempt)
        {
            visible = Window.Current.Visible;
            active = true;
            UpdateInput();
            input.Reset();

            if (returning)
            {
                returnCount++;
                CloseDiagnostics();
                if (pageReady && catalogLoaded)
                    ShowLastGame("De volta ao bloom.", attempt);
                else
                    returnedAttempt = attempt;
            }
            if (started)
                return;

            started = true;
            await Task.WhenAll(StartBrowserAsync(), LoadCatalogAsync());
        }

        private void OnWindowActivated(object sender, WindowActivatedEventArgs args)
        {
            active = args.WindowActivationState != CoreWindowActivationState.Deactivated;
            UpdateInput();
        }

        private void UpdateInput()
        {
            input.SetActive(visible && active);
            if (visible && active && musicEnabled) music?.Play();
            else music?.Pause();
            Send("active", new JsonObject { ["active"] = JsonValue.CreateBooleanValue(visible && active) });
            if (visible && active)
                InputAnchor.Focus(FocusState.Programmatic);
            else
                foreach (var cue in cues.Values) cue.Pause();
        }

        private void OnKeyDown(CoreWindow sender, KeyEventArgs args)
        {
            // WinRT polling owns the controller. Block its parallel XAML key events.
            if (args.VirtualKey >= VirtualKey.GamepadA && args.VirtualKey <= VirtualKey.GamepadRightThumbstickLeft)
            {
                args.Handled = true;
                return;
            }

            // InputAnchor owns XAML focus. Forward only navigation keys to the local page.
            switch (args.VirtualKey)
            {
                case VirtualKey.Left: case VirtualKey.Right: case VirtualKey.Up: case VirtualKey.Down:
                case VirtualKey.Enter: case VirtualKey.Space: case VirtualKey.Escape: case VirtualKey.Back:
                case VirtualKey.X: case VirtualKey.Y: case VirtualKey.F2: case VirtualKey.F10:
                case VirtualKey.Q: case VirtualKey.E: case VirtualKey.PageUp: case VirtualKey.PageDown:
                    args.Handled = true;
                    if (!launching && visible && active)
                        Send("keyboard", new JsonObject {
                            ["key"] = JsonValue.CreateStringValue(args.VirtualKey.ToString()),
                            ["repeat"] = JsonValue.CreateBooleanValue(args.KeyStatus.WasKeyDown)
                        });
                    break;
            }
        }

        private async Task StartBrowserAsync()
        {
            try
            {
                var init = Browser.EnsureCoreWebView2Async().AsTask();
                if (await Task.WhenAny(init, Task.Delay(TimeSpan.FromSeconds(15))) != init)
                {
                    ShowNativeError("WebView2 demorou para iniciar.", "0x800705B4");
                    return;
                }
                await init;
                var core = Browser.CoreWebView2;
                if (core == null)
                {
                    ShowNativeError("WebView2 indisponível.", "0x80004005");
                    return;
                }

                browserVersion = core.Environment.BrowserVersionString;
                core.Settings.AreDefaultContextMenusEnabled = false;
                core.Settings.AreDevToolsEnabled = false;
                core.Settings.AreHostObjectsAllowed = false;
                core.Settings.IsStatusBarEnabled = false;
                core.NavigationStarting += (sender, args) => args.Cancel = args.Uri != Home;
                core.FrameNavigationStarting += (sender, args) => args.Cancel = true;
                core.NewWindowRequested += (sender, args) => args.Handled = true;
                core.NavigationCompleted += (sender, args) =>
                {
                    if (!args.IsSuccess)
                        ShowNativeError("Falha ao abrir a interface.", args.WebErrorStatus.ToString());
                };
                core.ProcessFailed += (sender, args) =>
                {
                    var kind = args.ProcessFailedKind;
                    lastError = "WebView2: " + kind;
                    if (kind == CoreWebView2ProcessFailedKind.RenderProcessExited && !rendererRetried)
                    {
                        rendererRetried = true;
                        pageReady = false;
                        core.Reload();
                    }
                    else if (kind == CoreWebView2ProcessFailedKind.BrowserProcessExited ||
                             kind == CoreWebView2ProcessFailedKind.RenderProcessExited)
                        ShowNativeError("O processo do WebView2 falhou.", kind.ToString());
                };
                core.AddWebResourceRequestedFilter(Origin + "/*", CoreWebView2WebResourceContext.All);
                core.WebResourceRequested += ServeResource;
                core.WebMessageReceived += OnWebMessage;
                core.Navigate(Home);
                await InterfaceStartup.WaitForPageAsync(
                    () => !pageReady && nativeError == null,
                    () => Task.Delay(TimeSpan.FromSeconds(12)),
                    () =>
                    {
                        NativeStatus.Text = "A interface demorou. Tentando de novo…";
                        core.Reload();
                    },
                    () => ShowNativeError("A interface não respondeu.", "0x800705B4"));
            }
            catch (Exception error)
            {
                ShowNativeError("Falha ao iniciar o WebView2.", "0x" + error.HResult.ToString("X8"));
            }
        }

        private async Task LoadCatalogAsync()
        {
            try
            {
                await catalog.LoadAsync();
                await LoadSoundPackAsync();
                lastError = catalog.Issue ?? lastError;
            }
            catch (Exception error)
            {
                lastError = UsbCatalog.Describe("Falha ao acessar unidades USB", error);
            }

            var systems = new JsonArray();
            var grouped = catalog.Games.Select((game, id) => new { game, id }).ToLookup(item => item.game.System);
            foreach (var system in catalog.Systems)
            {
                var games = new JsonArray();
                foreach (var item in grouped[system])
                {
                    var game = new JsonObject
                    {
                        ["id"] = JsonValue.CreateNumberValue(item.id),
                        ["name"] = JsonValue.CreateStringValue(item.game.Name),
                        ["key"] = JsonValue.CreateStringValue(item.game.Key),
                        ["year"] = JsonValue.CreateNumberValue(item.game.Year),
                        ["description"] = JsonValue.CreateStringValue(item.game.Description),
                        ["developer"] = JsonValue.CreateStringValue(item.game.Developer),
                        ["core"] = JsonValue.CreateStringValue(item.game.System.Core.Replace("_libretro.dll", "").Replace(".dll", "")),
                        ["cover"] = JsonValue.CreateBooleanValue(item.game.CoverPath != null)
                    };
                    games.Add(game);
                }
                systems.Add(new JsonObject { ["name"] = JsonValue.CreateStringValue(system.Name), ["games"] = games });
            }
            serializedSystems = systems;
            catalogLoaded = true;
            SendCatalog();
            RefreshDiagnostics();
        }

        private async void ServeResource(CoreWebView2 sender, CoreWebView2WebResourceRequestedEventArgs args)
        {
            var deferral = args.GetDeferral();
            try
            {
                var request = new Uri(args.Request.Uri);
                if (request.GetLeftPart(UriPartial.Authority) != Origin || args.Request.Method != "GET")
                {
                    args.Response = sender.Environment.CreateWebResourceResponse(null, 403, "Forbidden", "");
                    return;
                }

                var path = request.AbsolutePath;
                if (path == "/index.html" || path == "/app.css" || path == "/app.js" || path == "/plus.js" || path == "/launch.js" ||
                    path == "/score.js" || path == "/party.svg" || path == "/profile.svg" || path == "/fredoka.woff2" || path == "/nunito.woff2")
                {
                    var contentType = path.EndsWith(".svg", StringComparison.Ordinal) ? "image/svg+xml" :
                        path.EndsWith(".woff2", StringComparison.Ordinal) ? "font/woff2" :
                        path == "/index.html" ? "text/html; charset=utf-8" :
                        path == "/app.css" ? "text/css; charset=utf-8" : "text/javascript; charset=utf-8";
                    var web = await Package.Current.InstalledLocation.GetFolderAsync("Web");
                    var file = await web.GetFileAsync(path.Substring(1));
                    args.Response = sender.Environment.CreateWebResourceResponse(await file.OpenReadAsync(), 200, "OK",
                        "Content-Type: " + contentType + "\r\nX-Content-Type-Options: nosniff");
                    return;
                }

                if (path == "/wallpaper.jpg" && catalog.Avatars != null)
                {
                    var wallpaper = await catalog.Avatars.TryGetItemAsync("wallpaper.jpg") as StorageFile;
                    if (wallpaper != null && (await wallpaper.GetBasicPropertiesAsync()).Size <= 8388608)
                    {
                        args.Response = sender.Environment.CreateWebResourceResponse(await wallpaper.OpenReadAsync(), 200, "OK",
                            "Content-Type: image/jpeg\r\nX-Content-Type-Options: nosniff");
                        return;
                    }
                }
                if (path.StartsWith("/avatar/", StringComparison.Ordinal) && catalog.Avatars != null &&
                    int.TryParse(path.Substring(8), NumberStyles.None, CultureInfo.InvariantCulture, out int avatar) &&
                    avatar >= 1 && avatar <= 999)
                {
                    var icon = await catalog.Avatars.TryGetItemAsync(avatar.ToString("D2", CultureInfo.InvariantCulture) + (avatar > 17 ? ".jpg" : ".png")) as StorageFile;
                    if (icon != null)
                    {
                        args.Response = sender.Environment.CreateWebResourceResponse(await icon.OpenReadAsync(), 200, "OK",
                             (avatar > 17 ? "Content-Type: image/jpeg" : "Content-Type: image/png") + "\r\nX-Content-Type-Options: nosniff");
                        return;
                    }
                }
                if (path.StartsWith("/square/", StringComparison.Ordinal) && catalog.Artwork != null &&
                    int.TryParse(path.Substring(8), NumberStyles.None, CultureInfo.InvariantCulture, out int square) &&
                    square > 0 && square <= 99999)
                {
                    var image = await catalog.Artwork.TryGetItemAsync(square.ToString(CultureInfo.InvariantCulture) + ".webp") as StorageFile;
                    if (image != null && (await image.GetBasicPropertiesAsync()).Size <= 4194304)
                    {
                        args.Response = sender.Environment.CreateWebResourceResponse(await image.OpenReadAsync(), 200, "OK",
                            "Content-Type: image/webp\r\nX-Content-Type-Options: nosniff\r\nCache-Control: private, max-age=300");
                        return;
                    }
                }
                if (path.StartsWith("/cover/", StringComparison.Ordinal) &&
                    int.TryParse(path.Substring(7), NumberStyles.None, CultureInfo.InvariantCulture, out int id) &&
                    id < catalog.Games.Count)
                {
                    var game = catalog.Games[id];
                    if (game.CoverPath != null)
                    {
                        var stream = await catalog.ReadCoverAsync(game);
                        args.Response = sender.Environment.CreateWebResourceResponse(stream, 200, "OK",
                            "Content-Type: " + LibraryPaths.CoverContentType(game.CoverPath) +
                            "\r\nX-Content-Type-Options: nosniff\r\nCache-Control: private, max-age=300");
                        return;
                    }
                }
                args.Response = sender.Environment.CreateWebResourceResponse(null, 404, "Not Found", "");
            }
            catch (Exception error)
            {
                lastError = UsbCatalog.Describe("Falha ao carregar recurso da interface", error);
                RefreshDiagnostics();
                args.Response = sender.Environment.CreateWebResourceResponse(null, 404, "Not Found", "");
            }
            finally
            {
                deferral.Complete();
            }
        }

        private bool polling;
        private System.Net.Http.HttpClient lan;

        // No arbitrary URLs, redirects, cookies, device identity or save credentials.
        private async Task PollPartyAsync()
        {
            if (polling || !active || !visible || !catalogLoaded) return;
            polling = true;
            try
            {
                var currentIndex = catalog.Extras;
                if (!JsonObject.TryParse(currentIndex, out var index) ||
                    !index.TryGetValue("party", out var party)) return;
                var url = party.GetObject().GetNamedString("url", "");
                if (!System.Text.RegularExpressions.Regex.IsMatch(url, @"^http://192\.168\.[0-9]{1,3}\.[0-9]{1,3}:8197/$") ||
                    !Uri.TryCreate(url, UriKind.Absolute, out var address) || address.HostNameType != UriHostNameType.IPv4) return;
                if (lan == null) lan = new System.Net.Http.HttpClient(
                    new System.Net.Http.HttpClientHandler { AllowAutoRedirect = false, UseCookies = false, UseProxy = false })
                    { Timeout = TimeSpan.FromSeconds(3), MaxResponseContentBufferSize = 262144 };
                var text = await lan.GetStringAsync(new Uri(address, "screen"));
                if (currentIndex != catalog.Extras) return;
                if (JsonObject.TryParse(text, out var data))
                    Send("partyState", new JsonObject { ["state"] = data });
                else Send("partyState", new JsonObject());
            }
            catch (Exception) { Send("partyState", new JsonObject()); }
            finally { polling = false; }
        }

        private async void OnWebMessage(CoreWebView2 sender, CoreWebView2WebMessageReceivedEventArgs args)
        {
            if (args.Source != Home ||
                !JsonObject.TryParse(args.WebMessageAsJson, out var message))
                return;

            switch (message.GetNamedString("type", ""))
            {
                case "ready":
                    nativeError = null;
                    Browser.Visibility = Visibility.Visible;
                    pageReady = true;
                    NativeScreen.Visibility = Visibility.Collapsed;
                    UpdateInput();
                    SendCatalog();
                    break;
                case "party":
                    await PollPartyAsync();
                    break;
                case "ambient":
                    musicEnabled = message.GetNamedBoolean("enabled", false);
                    if (musicEnabled && visible && active) music?.Play();
                    else music?.Pause();
                    break;
                case "sound":
                    PlayCue(message.GetNamedString("name", ""));
                    break;
                case "rescan":
                    if (!catalogLoaded || launching) break;
                    catalogLoaded = false;
                    lastError = null;
                    await LoadCatalogAsync();
                    break;
                case "diagnostics":
                    diagnosticsOpen = true;
                    RefreshDiagnostics();
                    break;
                case "launch":
                    if (!catalogLoaded) break;
                    var id = message.GetNamedNumber("id", -1);
                    if (id >= 0 && id < catalog.Games.Count && id == Math.Truncate(id) &&
                        Guid.TryParseExact(message.GetNamedString("attempt", ""), "D", out var attempt))
                        await LaunchAsync(catalog.Games[(int)id], attempt);
                    break;
                case "last":
                    ShowLastGame();
                    break;
                case "closeDiagnostics":
                    CloseDiagnostics();
                    break;
            }
        }

        private void OnInput(string key)
        {
            if (launching) return;
            if (key == "menu" && (!pageReady || diagnosticsOpen))
            {
                diagnosticsOpen = !diagnosticsOpen;
                RefreshDiagnostics();
            }
            else
            {
                Send("input", new JsonObject { ["key"] = JsonValue.CreateStringValue(key) });
            }
        }

        private void SendCatalog()
        {
            if (!pageReady || !catalogLoaded)
                return;
            Send("catalog", new JsonObject
            {
                ["systems"] = serializedSystems,
                ["returnedAttempt"] = JsonValue.CreateStringValue(returnedAttempt ?? ""),
                ["capacity"] = JsonValue.CreateStringValue(catalog.Capacity),
                ["artIndex"] = JsonValue.CreateStringValue(catalog.ArtIndex),
                ["avatarIndex"] = JsonValue.CreateStringValue(catalog.AvatarIndex),
                ["extras"] = JsonValue.CreateStringValue(catalog.Extras),
                ["avatars"] = JsonValue.CreateBooleanValue(catalog.Avatars != null),
                ["last"] = JsonValue.CreateNumberValue(FindLastGame()),
                ["message"] = JsonValue.CreateStringValue(catalog.Games.Count == 0 ?
                    catalog.Issue ?? lastError ?? "Nenhum jogo encontrado." :
                    catalog.Issue ?? (returnCount > 0 ? "De volta ao bloom." : ""))
            });
            returnedAttempt = null;
        }

        private int FindLastGame()
        {
            var key = settings.TryGetValue(LastGame, out object value) ? value as string : null;
            return catalog.Games.FindIndex(game => string.Equals(game.Key, key, StringComparison.OrdinalIgnoreCase));
        }

        private void ShowLastGame(string status = null, string attempt = null)
        {
            var id = FindLastGame();
            Send("select", new JsonObject
            {
                ["id"] = JsonValue.CreateNumberValue(id),
                ["attempt"] = JsonValue.CreateStringValue(attempt ?? ""),
                ["message"] = JsonValue.CreateStringValue(status ?? (id < 0 ? "Último jogo indisponível." : ""))
            });
        }

        private async Task LaunchAsync(Game game, Guid attempt)
        {
            if (launching || !visible || !active)
            {
                LaunchError(game, attempt, "Aguarde o Bloom ficar ativo e tente novamente.");
                return;
            }

            launching = true;
            SendStatus("Saves compartilhados neste Xbox · Abrindo " + game.Name + "…");
            var emulator = LaunchLink.UsesXbsx2(game) ? "XBSX2" : "RetroArch";
            settings.TryGetValue(LastGame, out object previous);
            var saved = false;
            var launched = false;
            try
            {
                var uri = LaunchLink.Create(catalog.Drive, game, attempt);
                var support = await Launcher.QueryUriSupportAsync(uri, LaunchQuerySupportType.Uri);
                if (support == LaunchQuerySupportStatus.AppNotInstalled || support == LaunchQuerySupportStatus.NotSupported)
                {
                    LaunchError(game, attempt, emulator + " indisponível para este protocolo. (" + support + ")");
                    return;
                }
                if (!active || !visible)
                {
                    LaunchError(game, attempt, "Abertura interrompida. Tente novamente.");
                    return;
                }

                settings[LastGame] = game.Key;
                saved = true;
                launched = await Launcher.LaunchUriAsync(uri);
                if (!launched)
                    LaunchError(game, attempt, "O Xbox não conseguiu chamar o " + emulator + ". (LaunchUriAsync: false)");
                else
                    Send("launched", new JsonObject {
                        ["id"] = JsonValue.CreateNumberValue(catalog.Games.IndexOf(game)),
                        ["attempt"] = JsonValue.CreateStringValue(attempt.ToString())
                    });
            }
            catch (Exception error)
            {
                LaunchError(game, attempt, UsbCatalog.Describe("Falha ao chamar o " + emulator, error));
            }
            finally
            {
                if (saved && !launched)
                {
                    if (previous == null)
                        settings.Remove(LastGame);
                    else
                        settings[LastGame] = previous;
                }
                launching = false;
            }
        }

        private void LaunchError(Game game, Guid attempt, string message)
        {
            Send("launchFailed", new JsonObject {
                ["attempt"] = JsonValue.CreateStringValue(attempt.ToString()),
                ["id"] = JsonValue.CreateNumberValue(catalog.Games.IndexOf(game)),
                ["message"] = JsonValue.CreateStringValue(message)
            });
            lastError = message;
            SendStatus(message);
            RefreshDiagnostics();
        }

        private void SendStatus(string message) =>
            Send("status", new JsonObject { ["message"] = JsonValue.CreateStringValue(message) });

        private void CloseDiagnostics()
        {
            diagnosticsOpen = false;
            RefreshDiagnostics();
        }

        private void ShowNativeError(string message, string code)
        {
            nativeError = message + " (" + code + ")";
            NativeStatus.Text = nativeError;
            NativeScreen.Visibility = Visibility.Visible;
            Browser.Visibility = Visibility.Collapsed;
            pageReady = false;
            RefreshDiagnostics();
        }

        private void RefreshDiagnostics()
        {
            var version = Package.Current.Id.Version;
            var last = FindLastGame();
            var details = new[]
            {
                "App: " + version.Major + "." + version.Minor + "." + version.Build + "." + version.Revision,
                "WebView2: " + browserVersion,
                "USB: " + catalog.Unit,
                "Sistemas: " + catalog.Systems.Count,
                "Jogos: " + catalog.Games.Count,
                "Controle: " + (input.Connected ? "conectado" : "não encontrado"),
                "Comando do último jogo: " + (last < 0 ? "nenhuma" :
                    Uri.UnescapeDataString(LaunchLink.Create(catalog.Drive, catalog.Games[last]).OriginalString)),
                "Último erro: " + (nativeError ?? lastError ?? "nenhum")
            };
            if (nativeError != null)
            {
                NativeDetails.Text = string.Join("\n", details);
                return;
            }
            Send("diagnostics", new JsonObject
            {
                ["open"] = JsonValue.CreateBooleanValue(diagnosticsOpen),
                ["details"] = JsonValue.CreateStringValue(string.Join("\n", details))
            });
        }

        private void Send(string type, JsonObject body)
        {
            if (!pageReady)
                return;
            body["type"] = JsonValue.CreateStringValue(type);
            Browser.CoreWebView2.PostWebMessageAsJson(body.Stringify());
        }
    }
}
