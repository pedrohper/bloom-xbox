using Windows.ApplicationModel.Activation;
using Windows.UI.Xaml;

namespace RetroHub.Xbox
{
    sealed partial class App : Application
    {
        public App()
        {
            InitializeComponent();
            RequiresPointerMode = ApplicationRequiresPointerMode.WhenRequested;
        }

        protected override void OnLaunched(LaunchActivatedEventArgs args)
        {
            if (!args.PrelaunchActivated)
                ActivateMainPage(false);
        }

        protected override void OnActivated(IActivatedEventArgs args)
        {
            if (args is ProtocolActivatedEventArgs protocol && protocol.Uri?.Scheme == "retrohub")
                ActivateMainPage(true, RetroHub.Core.LaunchLink.ReturnedAttempt(protocol.Uri));
            else if (args.Kind == ActivationKind.File)
                ActivateMainPage(false);
            else
                base.OnActivated(args);
        }

        protected override void OnFileActivated(FileActivatedEventArgs args) => ActivateMainPage(false);

        private static void ActivateMainPage(bool returning, string attempt = null)
        {
            var window = Window.Current;
            if (!(window.Content is MainPage page))
            {
                page = new MainPage();
                window.Content = page;
            }
            window.Activate();
            page.ActivatePage(returning, attempt);
        }
    }
}
