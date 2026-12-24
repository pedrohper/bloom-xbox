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
        private bool guestSaves;
        private bool openingPort;
        private JsonObject improvements = new JsonObject();
        private Guid? launchAttempt;
        private bool leftForLaunch;
        private bool launching => launchAttempt.HasValue;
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

        private readonly HashSet<string> missingCues = new HashSet<string>();
        private readonly Dictionary<string, StorageFile> recordings = new Dictionary<string, StorageFile>();

        // Track sent by the page and the house recording that plays it, kept out of the public package.
        private static readonly Dictionary<string, string> HouseMusic = new Dictionary<string, string>
        {
            ["dia"] = "inicio", ["noite"] = "inicio-noite", ["biblioteca"] = "biblioteca", ["saves"] = "saves", ["party"] = "party"
        };
        private MediaPlayer music;
        private string musicTrack = "";
        private bool effectsEnabled;

        private void StopEffects()
        {
            effectsEnabled = false;
            foreach (var player in cues.Values) player.Dispose();
            cues.Clear();
        }

        private void StopAudio()
        {
            StopEffects();
            music?.Dispose();
            music = null;
            musicTrack = "";
        }

        private void ClearAudio()
        {
            StopAudio();
            soundPack.Clear();
            missingCues.Clear();
            recordings.Clear();
        }

        private void MusicUnavailable(MediaPlayer failed)
        {
            if (failed != music || musicTrack == "") return;
            music?.Dispose();
            music = null;
            Send("musicUnavailable", new JsonObject { ["track"] = JsonValue.CreateStringValue(musicTrack) });
        }

        private void ConfigureAudio(string track, bool effects, bool reset)
        {
            if (reset || !active || !visible) StopAudio();
            if (!active || !visible) return;
            if (!effects) StopEffects();
            effectsEnabled = effects;
            if (musicTrack == track) return;
            music?.Dispose();
            music = null;
            musicTrack = track;
            if (track != "ssd" && !HouseMusic.ContainsKey(track)) return;
            recordings.TryGetValue(track, out var recording);
            if (track == "ssd" && recording == null)
            {
                MusicUnavailable(null);
                return;
            }
            try
            {
                music = new MediaPlayer { AutoPlay = false, Volume = 0.18, IsLoopingEnabled = true };
                music.CommandManager.IsEnabled = false;
                var dispatcher = Dispatcher;
                music.MediaFailed += (failed, args) =>
                {
                    _ = dispatcher.RunAsync(CoreDispatcherPriority.Normal, () => MusicUnavailable(failed));
                };
                music.Source = recording != null ? MediaSource.CreateFromStorageFile(recording) :
                    MediaSource.CreateFromUri(new Uri("ms-appx:///Web/audio/" + track + ".mp3"));
                music.Play();
            }
            catch (Exception) { MusicUnavailable(music); }
        }

        private async Task LoadHouseMusicAsync()
        {
            try
            {
                var folder = await ApplicationData.Current.LocalFolder.TryGetItemAsync("nativos") as StorageFolder;
                if (folder == null) return;
                foreach (var track in HouseMusic)
                    if (await folder.TryGetItemAsync("musica-" + track.Value + ".mp3") is StorageFile file) recordings[track.Key] = file;
            }
            catch (Exception) { /* Music is optional. */ }
        }

        private async Task LoadSoundPackAsync()
        {
            await LoadHouseMusicAsync();
            if (catalog.Avatars == null) return;
            // The public package has no recordings, so the SSD may carry the day and night tracks.
            foreach (var track in new[] { "ssd", "dia", "noite" })
            {
                if (recordings.ContainsKey(track)) continue;
                try
                {
                    var name = track == "ssd" ? "music.wav" : track + ".wav";
                    if (await catalog.Avatars.TryGetItemAsync(name) is StorageFile file) recordings[track] = file;
                }
                catch (Exception) { /* The packaged tracks remain available. */ }
            }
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
            if (!effectsEnabled || !active || !visible || fallback == null) return;

            cues.TryGetValue(name, out var player);
            try
            {
                if (player == null)
                {
                    player = new MediaPlayer { AutoPlay = false, Volume = 0.65 };
                    cues.Add(name, player);
                    player.CommandManager.IsEnabled = false;
                    if (name != fallback && !missingCues.Contains(name))
                    {
                        var dispatcher = Dispatcher;
                        player.MediaFailed += (failed, args) =>
                        {
                            _ = dispatcher.RunAsync(CoreDispatcherPriority.Normal, () => RetryBundledCue(name, failed));
                        };
                        player.Source = soundPack.TryGetValue(name, out var file)
                            ? MediaSource.CreateFromStorageFile(file)
                            : MediaSource.CreateFromUri(new Uri("ms-appx:///Web/audio/switch-" + name + ".wav"));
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
            // SSD overrides the optional private package. The original WAV is always last.
            if (soundPack.Remove(name) || (name != SoundCues.Bundled(name) && missingCues.Add(name)))
                PlayCue(name);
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
            Application.Current.Suspending += SuspendLibrary;
            Application.Current.Resuming += async (sender, args) => await Dispatcher.RunAsync(CoreDispatcherPriority.Normal, () =>
            {
                librarySuspended = false;
                UpdateInput();
            });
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
                if (started && catalogLoaded) await CheckSaveProbeAsync();
                CloseDiagnostics();
                if (pageReady && catalogLoaded)
                    ShowLastGame("De volta ao bloom.", attempt);
                else
                    returnedAttempt = attempt;
            }
            if (started)
                return;

            started = true;
            await Task.WhenAll(StartBrowserAsync(), LoadCatalogAsync(), LoadLibraryConfigAsync());
            await CheckSaveProbeAsync();
        }

        private void OnWindowActivated(object sender, WindowActivatedEventArgs args)
        {
            active = args.WindowActivationState != CoreWindowActivationState.Deactivated;
            UpdateInput();
        }

        private void UpdateInput()
        {
            // LaunchUriAsync may never finish if the emulator freezes. Coming back releases the input.
            if (!visible || !active) leftForLaunch = launching;
            else if (leftForLaunch)
            {
                leftForLaunch = false;
                launchAttempt = null;
            }
            input.SetActive(visible && active);
            if (!visible || !active)
            {
                StopAudio();
                _ = StopLibraryAsync();
            }
            Send("active", new JsonObject { ["active"] = JsonValue.CreateBooleanValue(visible && active) });
            if (visible && active)
                InputAnchor.Focus(FocusState.Programmatic);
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
                core.NavigationStarting += (sender, args) =>
                {
                    args.Cancel = args.Uri != Home;
                    if (!args.Cancel) StopAudio();
                };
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
                        StopAudio();
                        libraryProfile = false;
                        _ = StopLibraryAsync();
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

        private CoverIndex localCovers;
        private StorageFolder coverFolder;

        // Covers may come inside a private package or from BloomAvatars/Capas on the SSD.
        private async Task LoadLocalCoversAsync()
        {
            localCovers = CoverIndex.Read("");
            coverFolder = null;
            try
            {
                var web = await Package.Current.InstalledLocation.GetFolderAsync("Web");
                if (await web.TryGetItemAsync("covers") is StorageFolder packaged &&
                    await UseCoversAsync(packaged, await web.TryGetItemAsync("covers.tsv") as StorageFile)) return;
            }
            catch (Exception) { /* An optional pack must never prevent loading games. */ }
            try
            {
                if (catalog.Avatars != null && await catalog.Avatars.TryGetItemAsync("Capas") is StorageFolder usb)
                    await UseCoversAsync(usb, await usb.TryGetItemAsync("covers.cfg") as StorageFile);
            }
            catch (Exception) { /* The SSD may be removed while reading. */ }
        }

        private async Task<bool> UseCoversAsync(StorageFolder folder, StorageFile index)
        {
            if (index == null || (await index.GetBasicPropertiesAsync()).Size > 2097152) return false;
            localCovers = CoverIndex.Read(await FileIO.ReadTextAsync(index));
            coverFolder = folder;
            return true;
        }

        private async Task LoadCatalogAsync(bool preserve = false)
        {
            catalogLoaded = false;
            if (!preserve) libraryOriginals.Clear();
            try
            {
                ClearAudio();
                await catalog.LoadAsync();
                await LoadSoundPackAsync();
                lastError = catalog.Issue ?? lastError;
            }
            catch (Exception error)
            {
                lastError = UsbCatalog.Describe("Falha ao acessar unidades USB", error);
            }

            await LoadLocalCoversAsync();
            guestSaves = await PrepareGuestSavesAsync();
            improvements = await ReadImprovementsAsync();
            await PublishCatalogAsync(preserve);
        }

        private async Task PublishCatalogAsync(bool preserve)
        {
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
                        ["base"] = JsonValue.CreateStringValue(item.game.OriginalKey ?? ""),
                        ["kind"] = JsonValue.CreateStringValue(item.game.Kind ?? ""),
                        ["libraryId"] = JsonValue.CreateStringValue(BloomLibrary.SourceId(item.game) ?? ""),
                        ["libraryOwned"] = JsonValue.CreateBooleanValue(item.game.BloomId != null),
                        ["core"] = JsonValue.CreateStringValue(item.game.System.Core.Replace("_libretro.dll", "").Replace(".dll", "")),
                        ["cover"] = JsonValue.CreateBooleanValue(item.game.CoverPath != null ||
                            localCovers.Find(system.Name, item.game.RomPath) != null)
                    };
                    games.Add(game);
                }
                systems.Add(new JsonObject { ["name"] = JsonValue.CreateStringValue(system.Name), ["games"] = games });
            }
            serializedSystems = systems;
            catalogLoaded = true;
            SendCatalog(preserve);
            await SendLibraryStateAsync();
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
                if (path == "/index.html" || path == "/app.css" || path == "/app.js" || path == "/plus.js" || path == "/launch.js" || path == "/memories.js" || path == "/nativos.js" || path == "/lojas.js" || path == "/icons.js" || path == "/store.js" || path == "/genres.js" || path == "/details.js" || path == "/details.css" || path == "/guide.js" || path == "/favorites.js" || path == "/progress.js" || path == "/library.js" || path == "/pad.js" ||
                    path == "/score.js" || path == "/party.svg" || path == "/logo-xbox.svg" || path == "/logo-switch.svg" || path == "/mark-xbox.svg" || path == "/mark-switch.svg" || path == "/profile.svg" || path == "/fredoka.woff2" || path == "/nunito.woff2")
                {
                    var contentType = path.EndsWith(".svg", StringComparison.Ordinal) ? "image/svg+xml" :
                        path.EndsWith(".woff2", StringComparison.Ordinal) ? "font/woff2" :
                        path == "/index.html" ? "text/html; charset=utf-8" :
                        path.EndsWith(".css", StringComparison.Ordinal) ? "text/css; charset=utf-8" : "text/javascript; charset=utf-8";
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
                // Sinopses da biblioteca: ficam só no console, como as capas. Sem o arquivo, a ficha abre sem elas.
                if (path == "/sobre.js")
                {
                    var folder = await ApplicationData.Current.LocalFolder.TryGetItemAsync("nativos") as StorageFolder;
                    var about = folder == null ? null : await folder.TryGetItemAsync("sobre.js") as StorageFile;
                    if (about != null && (await about.GetBasicPropertiesAsync()).Size <= 4194304)
                    {
                        args.Response = sender.Environment.CreateWebResourceResponse(await about.OpenReadAsync(), 200, "OK",
                            "Content-Type: text/javascript; charset=utf-8\r\nX-Content-Type-Options: nosniff");
                        return;
                    }
                }
                // Capas dos jogos comprados do Switch: ficam só no console, fora do pacote público.
                if (path.StartsWith("/nativo/", StringComparison.Ordinal) &&
                    System.Text.RegularExpressions.Regex.IsMatch(path.Substring(8), "^[0-9a-f]{16}\\z"))
                {
                    var folder = await ApplicationData.Current.LocalFolder.TryGetItemAsync("nativos") as StorageFolder;
                    var cover = folder == null ? null : await folder.TryGetItemAsync(path.Substring(8) + ".webp") as StorageFile;
                    if (cover != null && (await cover.GetBasicPropertiesAsync()).Size <= 4194304)
                    {
                        args.Response = sender.Environment.CreateWebResourceResponse(await cover.OpenReadAsync(), 200, "OK",
                            "Content-Type: image/webp\r\nX-Content-Type-Options: nosniff\r\nCache-Control: private, max-age=300");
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
                    var fallback = localCovers?.Find(game.System.Name, game.RomPath);
                    const string headers = "\r\nX-Content-Type-Options: nosniff\r\nCache-Control: private, max-age=300";
                    if (game.CoverPath != null)
                    {
                        try
                        {
                            var stream = await catalog.ReadCoverAsync(game);
                            args.Response = sender.Environment.CreateWebResourceResponse(stream, 200, "OK",
                                "Content-Type: " + LibraryPaths.CoverContentType(game.CoverPath) + headers);
                            return;
                        }
                        catch (Exception) when (fallback != null) { /* Missing or unreadable USB thumbnail. */ }
                    }
                    if (fallback != null)
                    {
                        var file = await coverFolder.GetFileAsync(fallback + ".webp");
                        args.Response = sender.Environment.CreateWebResourceResponse(await file.OpenReadAsync(),
                            200, "OK", "Content-Type: image/webp" + headers);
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

        private static Uri PartyAddress(string extras)
        {
            if (!JsonObject.TryParse(extras, out var index) ||
                !index.TryGetValue("party", out var party)) return null;
            var url = party.GetObject().GetNamedString("url", "");
            return System.Text.RegularExpressions.Regex.IsMatch(url, @"^http://192\.168\.[0-9]{1,3}\.[0-9]{1,3}:8197/$") &&
                Uri.TryCreate(url, UriKind.Absolute, out var address) && address.HostNameType == UriHostNameType.IPv4 ? address : null;
        }
        private void OpenLan()
        {
            if (lan == null) lan = new System.Net.Http.HttpClient(
                new System.Net.Http.HttpClientHandler { AllowAutoRedirect = false, UseCookies = false, UseProxy = false })
                { Timeout = TimeSpan.FromSeconds(3), MaxResponseContentBufferSize = 262144 };
        }

        // A chave fica só no console e serve apenas para os favoritos. Sem ela ou sem rede, a página tenta depois.
        private async Task SyncFavoritesAsync(string body)
        {
            var answer = new JsonObject();
            try
            {
                var address = catalogLoaded && body.Length <= 262144 ? PartyAddress(catalog.Extras) : null;
                var folder = await ApplicationData.Current.LocalFolder.TryGetItemAsync("nativos") as StorageFolder;
                var file = folder == null ? null : await folder.TryGetItemAsync("favoritos.key") as StorageFile;
                if (address == null || file == null) return;
                OpenLan();
                using (var request = new System.Net.Http.HttpRequestMessage(System.Net.Http.HttpMethod.Post, new Uri(address, "favorites")))
                {
                    request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue(
                        "Bearer", (await FileIO.ReadTextAsync(file)).Trim());
                    request.Content = new System.Net.Http.StringContent(body);
                    request.Content.Headers.ContentType = new System.Net.Http.Headers.MediaTypeHeaderValue("application/json");
                    using (var response = await lan.SendAsync(request))
                        if (response.IsSuccessStatusCode && JsonObject.TryParse(await response.Content.ReadAsStringAsync(), out var data))
                            answer = data;
                }
            }
            catch (Exception) { }
            finally { Send("favoritesState", new JsonObject { ["answer"] = answer }); }
        }

        // No arbitrary URLs, redirects, cookies, device identity or save credentials.
        private async Task PollPartyAsync()
        {
            if (polling || !active || !visible || !catalogLoaded) return;
            polling = true;
            try
            {
                var currentIndex = catalog.Extras;
                var address = PartyAddress(currentIndex);
                if (address == null) return;
                OpenLan();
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
                    await SendLibraryStateAsync();
                    break;
                case "libraryProfile":
                case "librarySync":
                case "libraryTem":
                case "libraryDownload":
                case "libraryRemove":
                case "libraryPause":
                    await HandleLibraryAsync(message.GetNamedString("type"), message);
                    break;
                case "party":
                    await PollPartyAsync();
                    break;
                case "favorites":
                    await SyncFavoritesAsync(message.GetNamedString("body", ""));
                    break;
                case "ambient":
                    if (catalogLoaded)
                        ConfigureAudio(message.GetNamedBoolean("enabled", false) ? message.GetNamedString("track", "ssd") : "",
                            message.GetNamedBoolean("effects", true), message.GetNamedBoolean("reset", false));
                    break;
                case "sound":
                    PlayCue(message.GetNamedString("name", ""));
                    break;
                case "rescan":
                    if (!catalogLoaded || launching) break;
                    await StopLibraryAsync();
                    catalogLoaded = false;
                    lastError = null;
                    await LoadCatalogAsync();
                    break;
                case "diagnostics":
                    diagnosticsOpen = true;
                    RefreshDiagnostics();
                    break;
                case "port":
                    await OpenPortAsync(message.GetNamedString("port", ""));
                    break;
                case "launch":
                    if (!catalogLoaded) break;
                    var id = message.GetNamedNumber("id", -1);
                    if (id >= 0 && id < catalog.Games.Count && id == Math.Truncate(id) &&
                        Guid.TryParseExact(message.GetNamedString("attempt", ""), "D", out var attempt))
                        await LaunchAsync(catalog.Games[(int)id], attempt, message.GetNamedString("player", ""));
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
                Send("input", new JsonObject { ["key"] = JsonValue.CreateStringValue(key),
                    ["pad"] = JsonValue.CreateStringValue(input.Family), ["model"] = JsonValue.CreateStringValue(input.Model) });
            }
        }

        private void SendCatalog(bool preserve = false)
        {
            if (!pageReady || !catalogLoaded)
                return;
            Send("catalog", new JsonObject
            {
                ["systems"] = serializedSystems,
                ["preserve"] = JsonValue.CreateBooleanValue(preserve),
                ["returnedAttempt"] = JsonValue.CreateStringValue(returnedAttempt ?? ""),
                ["capacity"] = JsonValue.CreateStringValue(catalog.Capacity),
                ["improvements"] = improvements,
                ["guestSaves"] = JsonValue.CreateBooleanValue(guestSaves),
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

        // Diagnóstico de instalação. Só roda com uma cópia de teste enviada ao
        // LocalState. A ROM recebe um nome único antes de chegar ao RetroArch.
        private async Task CheckSaveProbeAsync()
        {
            if (catalog.Root == null || !visible || !active || launching) return;
            var local = ApplicationData.Current.LocalFolder;
            const string probe = "probe-saves";
            try
            {
                if (settings.TryGetValue(probe, out object value) && value is string name)
                {
                    var test = await catalog.Root.GetFolderAsync(name);
                    var saves = await test.GetFolderAsync("saves");
                    var folders = new List<StorageFolder> { saves };
                    folders.AddRange(await saves.GetFoldersAsync());
                    foreach (var folder in folders)
                    {
                        var sram = await folder.TryGetItemAsync(name + ".srm") as StorageFile;
                        if (sram == null || (await sram.GetBasicPropertiesAsync()).Size == 0) continue;
                        await WriteProbeResultAsync(local, "SRAM OK " + sram.Path);
                        settings.Remove(probe);
                        return;
                    }
                    await WriteProbeResultAsync(local, "Sem SRAM em " + test.Path);
                    settings.Remove(probe);
                    return;
                }
                var source = await local.TryGetItemAsync("teste-saves.sfc") as StorageFile;
                if (source == null) return;
                var id = "BloomTest-" + Guid.NewGuid().ToString("N");
                var root = await catalog.Root.CreateFolderAsync(id, CreationCollisionOption.FailIfExists);
                foreach (var dir in PlayerSaves.Required) await root.CreateFolderAsync(dir);
                var cfg = await root.CreateFileAsync(PlayerSaves.ConfigFile);
                await FileIO.WriteTextAsync(cfg, PlayerSaves.Config(root.Path));
                var copy = await source.CopyAsync(root, id + ".sfc", NameCollisionOption.FailIfExists);
                await source.RenameAsync(id + ".sfc", NameCollisionOption.FailIfExists);
                settings[probe] = id;
                await WriteProbeResultAsync(local, "Teste " + root.Path);
                var command = "retroarch -L cores\\mednafen_supafaust_libretro.dll --max-frames=360 --appendconfig \"" +
                    cfg.Path + "\" \"" + copy.Path + "\"";
                var uri = new Uri("retroarch:?cmd=" + Uri.EscapeDataString(command) + "&launchOnExit=retrohub:");
                if (!await Launcher.LaunchUriAsync(uri)) await WriteProbeResultAsync(local, "RetroArch indisponível");
            }
            catch (Exception error)
            {
                lastError = UsbCatalog.Describe("Teste de saves", error);
                try { await WriteProbeResultAsync(local, lastError); }
                catch (Exception) { RefreshDiagnostics(); }
            }
        }

        private static async Task WriteProbeResultAsync(StorageFolder local, string result)
        {
            var file = await local.CreateFileAsync("teste-saves.txt", CreationCollisionOption.ReplaceExisting);
            await FileIO.WriteTextAsync(file, result);
        }

        private async Task<JsonObject> ReadImprovementsAsync()
        {
            try
            {
                var local = await ApplicationData.Current.LocalFolder.GetFolderAsync("nativos");
                var file = await local.GetFileAsync("melhorias.json");
                return JsonObject.Parse(await FileIO.ReadTextAsync(file));
            }
            catch (Exception) { return new JsonObject(); }
        }

        // Só estes três aplicativos podem ser abertos pela interface.
        private async Task OpenPortAsync(string port)
        {
            if (!catalogLoaded || launching || openingPort || !visible || !active) return;
            string family;
            switch (port)
            {
                case "sonic": family = "sonic3air.uwp_cxys8e84jkwkt"; break;
                case "world": family = "SMWRP_pnvy2ce9083nt"; break;
                case "bt3": family = "Tenkaichi3DecompUWP.Game_52ywkb2d5ycg6"; break;
                default: return;
            }
            openingPort = true;
            try
            {
                await StopLibraryAsync();
                var manager = new Windows.Management.Deployment.PackageManager();
                var package = manager.FindPackagesForUser("", family).FirstOrDefault();
                if (package != null)
                {
                    var apps = await package.GetAppListEntriesAsync();
                    var app = apps.FirstOrDefault(x => x.AppUserModelId == family + "!App");
                    if (app != null && visible && active && await app.LaunchAsync()) return;
                }
            }
            catch (Exception error) { lastError = UsbCatalog.Describe("Port", error); }
            finally { openingPort = false; }
            SendStatus("O Xbox não abriu o port. Use Meus jogos e apps no Dev Mode.");
        }

        // Só liga depois de testado neste console: instalar.py envia o arquivo saves-por-pessoa.on.
        private async Task<bool> PrepareGuestSavesAsync()
        {
            try
            {
                var folder = await ApplicationData.Current.LocalFolder.TryGetItemAsync("nativos") as StorageFolder;
                if (catalog.Root == null || folder == null || await folder.TryGetItemAsync("saves-por-pessoa.on") == null)
                    return false;
                foreach (var guest in PlayerSaves.Guests)
                    await PlayerConfigAsync(guest);
                return true;
            }
            catch (Exception error)
            {
                lastError = UsbCatalog.Describe("Saves por pessoa desligados", error);
                return false;
            }
        }

        private async Task<string> PlayerConfigAsync(string player)
        {
            var all = await catalog.Root.CreateFolderAsync(PlayerSaves.Folder, CreationCollisionOption.OpenIfExists);
            var home = await all.CreateFolderAsync(player, CreationCollisionOption.OpenIfExists);
            foreach (var name in PlayerSaves.Required)
                await home.CreateFolderAsync(name, CreationCollisionOption.OpenIfExists);
            // A letra do SSD pode mudar entre uma conexão e outra.
            var text = PlayerSaves.Config(home.Path);
            var file = await home.CreateFileAsync(PlayerSaves.ConfigFile, CreationCollisionOption.OpenIfExists);
            if (await FileIO.ReadTextAsync(file) != text)
                await FileIO.WriteTextAsync(file, text);
            return file.Path;
        }

        private async Task LaunchAsync(Game game, Guid attempt, string player)
        {
            if (launching || openingPort || !visible || !active)
            {
                LaunchError(game, attempt, "Aguarde o Bloom ficar ativo e tente novamente.");
                return;
            }

            launchAttempt = attempt;
            leftForLaunch = false;
            var ownSaves = guestSaves && !LaunchLink.UsesXbsx2(game) && PlayerSaves.HasOwn(player);
            if (player != "" && !ownSaves)
            {
                LaunchError(game, attempt, "Os saves de " + player + " não estão disponíveis. Nada foi aberto.");
                return;
            }
            SendStatus((ownSaves ? "Saves de " + player : "Saves compartilhados neste Xbox") + " · Abrindo " + game.Name + "…");
            var emulator = LaunchLink.UsesXbsx2(game) ? "XBSX2" : "RetroArch";
            settings.TryGetValue(LastGame, out object previous);
            var saved = false;
            var launched = false;
            try
            {
                await StopLibraryAsync();
                var uri = LaunchLink.Create(catalog.Drive, game, attempt, ownSaves ? await PlayerConfigAsync(player) : null);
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
                // A newer launch owns the last game and the input lock.
                var current = !launching || launchAttempt == attempt;
                if (saved && !launched && current)
                {
                    if (previous == null)
                        settings.Remove(LastGame);
                    else
                        settings[LastGame] = previous;
                }
                if (launchAttempt == attempt) launchAttempt = null;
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
            StopAudio();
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
                "Jogos: " + catalog.Games.Count(game => game.OriginalKey == null),
                "Mods: " + catalog.Games.Count(game => game.OriginalKey != null),
                "Controle: " + (input.Connected ? "conectado " + input.Hardware : "não encontrado"),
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
