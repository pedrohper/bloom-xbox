using System;
using System.Collections.Generic;
using System.Diagnostics;
using RetroHub.Core;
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
        private readonly Dictionary<Gamepad, ControllerState> states = new Dictionary<Gamepad, ControllerState>();

        public GamepadInput() => timer.Tick += Poll;

        public event Action<string> Pressed;
        public string Family { get; private set; } = "xbox";
        public string Model { get; private set; } = "";
        public string Hardware { get; private set; } = "";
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
            states.Clear();
            controller = null;
        }

        private void Poll(object sender, object args)
        {
            var pads = Gamepad.Gamepads;
            foreach (var removed in states.Keys.Where(pad => !pads.Contains(pad)).ToList())
                states.Remove(removed);

            // Sample every pad, including held buttons on an inactive one.
            // Send at most one action per frame. A new press outranks drift.
            string key = null;
            var now = clock.ElapsedMilliseconds;
            foreach (var pad in pads)
            {
                if (!states.TryGetValue(pad, out var state))
                    states[pad] = state = new ControllerState();
                var reading = pad.GetCurrentReading();
                string button = null;
                foreach (var action in Actions)
                {
                    if ((reading.Buttons & action.button) == 0) continue;
                    button = action.name;
                    break;
                }
                var input = state.Read(button, ReadDirection(reading, state), now, pad == controller);
                if (input == null || (key != null && button == null)) continue;
                key = input;
                if (pad != controller) Identify(pad);
                controller = pad;
            }
            if (key != null) Pressed?.Invoke(key);
        }

        // Windows reports who made the controller. Without it, keep the Xbox names.
        private void Identify(Gamepad pad)
        {
            Family = "xbox";
            Model = Hardware = "";
            try
            {
                var raw = RawGameController.FromGameController(pad);
                if (raw == null) return;
                Family = ControllerFamily.FromVendor(raw.HardwareVendorId);
                Model = raw.DisplayName ?? "";
                Hardware = raw.HardwareVendorId.ToString("X4") + ":" + raw.HardwareProductId.ToString("X4") + " " + Model;
            }
            catch (Exception)
            {
                // The name on screen is cosmetic. Input keeps working.
            }
        }

        private static string ReadDirection(GamepadReading reading, ControllerState state)
        {
            if (reading.LeftTrigger > 0.65) return "lt";
            if (reading.RightTrigger > 0.65) return "rt";
            var buttons = reading.Buttons;
            if ((buttons & GamepadButtons.DPadUp) != 0) return "up";
            if ((buttons & GamepadButtons.DPadDown) != 0) return "down";
            if ((buttons & GamepadButtons.DPadLeft) != 0) return "left";
            if ((buttons & GamepadButtons.DPadRight) != 0) return "right";

            return state.Stick(reading.LeftThumbstickX, reading.LeftThumbstickY);
        }
    }
}
