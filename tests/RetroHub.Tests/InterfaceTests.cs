using System.Collections.Generic;
using System.Threading.Tasks;
using RetroHub.Core;
using Xunit;

namespace RetroHub.Tests
{
    public sealed class InterfaceTests
    {
        [Theory]
        [InlineData(1, "wait")]
        [InlineData(2, "wait reload wait")]
        [InlineData(3, "wait reload wait timeout")]
        public async Task ColdStartCanRecoverOnceAndStopsWhenReady(int readyAt, string expected)
        {
            var events = new List<string>();
            var ticks = 0;
            await InterfaceStartup.WaitForPageAsync(() => ticks < readyAt, () =>
            {
                events.Add("wait");
                ticks++;
                return Task.CompletedTask;
            }, () => events.Add("reload"), () => events.Add("timeout"));

            Assert.Equal(expected, string.Join(" ", events));
        }

        [Theory]
        [InlineData("album", "open")]
        [InlineData("settings", "open")]
        [InlineData("controls", "open")]
        [InlineData("user", "open")]
        [InlineData("move", "move")]
        [InlineData("unknown", null)]
        [InlineData("../tab", null)]
        public void MissingOrCorruptUsbCueUsesOnlyBundledSounds(string cue, string expected)
        {
            Assert.Equal(expected, SoundCues.Bundled(cue));
        }
    }
}
