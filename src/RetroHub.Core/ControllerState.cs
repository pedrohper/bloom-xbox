using System;

namespace RetroHub.Core
{
    // A new state is created for each pad on connection or app activation.
    public sealed class ControllerState
    {
        private bool waitForRelease = true;
        private string direction;
        private long repeatAt;

        public string Stick(double x, double y)
        {
            var limit = direction == null ? 0.56 : 0.40;
            if (Math.Max(Math.Abs(x), Math.Abs(y)) < limit)
                return null;
            return Math.Abs(x) > Math.Abs(y) ? (x < 0 ? "left" : "right") : (y < 0 ? "down" : "up");
        }

        public string Read(string action, string nextDirection, long now, bool allowRepeat = true)
        {
            if (waitForRelease)
            {
                waitForRelease = action != null || nextDirection != null;
                return null;
            }
            if (action != null)
            {
                waitForRelease = true;
                direction = null;
                return action;
            }
            var repeat = nextDirection == direction;
            direction = nextDirection;
            if (direction == null || (repeat && (!allowRepeat || now < repeatAt)))
                return null;
            repeatAt = now + (repeat ? 115 : 330);
            return direction;
        }
    }
}
