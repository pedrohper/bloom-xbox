using System;
using System.Diagnostics;
using System.Linq;
using Windows.Gaming.Input;
using Windows.UI.Xaml;

namespace RetroHub.Xbox
{
    internal sealed class GamepadInput
    {
        private static readonly (GamepadButtons button, string name)[] Actions =
        {
            (GamepadButtons.A, "a"), (GamepadButtons.B, "b"), (GamepadButtons.Y, "y"),
            (GamepadButtons.X, "x"), (GamepadButtons.View, "view"),
            (GamepadButtons.LeftShoulder, "lb"), (GamepadButtons.RightShoulder, "rb"),
            (GamepadButtons.Menu, "menu")
        };

        private readonly DispatcherTimer timer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(30) };
        private readonly Stopwatch clock = Stopwatch.StartNew();
        private Gamepad controller;
        private bool waitForRelease = true;
        private GamepadButtons previous;
        private string direction;
        private long repeatAt;

        public GamepadInput() => timer.Tick += Poll;

        public event Action<string> Pressed;
        public bool Connected => Gamepad.Gamepads.Count > 0;

        public void SetActive(bool active)
        {
            if (timer.IsEnabled == active)
                return;
            if (active)
                timer.Start();
            else
                timer.Stop();
            Reset();
        }

        public void Reset()
        {
            waitForRelease = true;
            previous = GamepadButtons.None;
            direction = null;
        }

        private void Poll(object sender, object args)
        {
            var pads = Gamepad.Gamepads;
            if (controller == null || !pads.Contains(controller))
            {
                controller = pads.FirstOrDefault();
                Reset();
            }
            if (controller == null)
                return;

            var reading = controller.GetCurrentReading();
            // Only hand over a neutral controller, so a held button cannot fire twice.
            if (!waitForRelease && reading.Buttons == GamepadButtons.None && ReadDirection(reading) == null)
            {
                foreach (var pad in pads)
                {
                    if (pad == controller) continue;
                    var other = pad.GetCurrentReading();
                    if (other.Buttons == GamepadButtons.None && ReadDirection(other) == null) continue;
                    controller = pad;
                    reading = other;
                    previous = GamepadButtons.None;
                    direction = null;
                    break;
                }
            }
            var nextDirection = ReadDirection(reading);
            if (waitForRelease)
            {
                waitForRelease = nextDirection != null || Actions.Any(action => reading.Buttons.HasFlag(action.button));
                return;
            }

            var pressed = reading.Buttons & ~previous;
            previous = reading.Buttons;
            foreach (var action in Actions)
            {
                if ((pressed & action.button) != 0)
                    Pressed?.Invoke(action.name);
            }

            var now = clock.ElapsedMilliseconds;
            if (nextDirection == null || (nextDirection == direction && now < repeatAt))
            {
                direction = nextDirection;
                return;
            }
            repeatAt = now + (nextDirection == direction ? 115 : 330);
            direction = nextDirection;
            Pressed?.Invoke(direction);
        }

        private string ReadDirection(GamepadReading reading)
        {
            if (reading.LeftTrigger > 0.65) return "lt";
            if (reading.RightTrigger > 0.65) return "rt";
            var buttons = reading.Buttons;
            if ((buttons & GamepadButtons.DPadUp) != 0) return "up";
            if ((buttons & GamepadButtons.DPadDown) != 0) return "down";
            if ((buttons & GamepadButtons.DPadLeft) != 0) return "left";
            if ((buttons & GamepadButtons.DPadRight) != 0) return "right";

            var x = reading.LeftThumbstickX;
            var y = reading.LeftThumbstickY;
            var limit = direction == null ? 0.56 : 0.40;
            if (Math.Max(Math.Abs(x), Math.Abs(y)) < limit)
                return null;
            return Math.Abs(x) > Math.Abs(y) ? (x < 0 ? "left" : "right") : (y < 0 ? "down" : "up");
        }
    }
}
