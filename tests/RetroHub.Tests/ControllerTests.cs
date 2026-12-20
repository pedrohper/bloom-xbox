using RetroHub.Core;
using Xunit;

namespace RetroHub.Tests
{
    public class ControllerTests
    {
        [Theory]
        [InlineData(0x054C, "playstation")]
        [InlineData(0x057E, "nintendo")]
        [InlineData(0x045E, "xbox")]
        [InlineData(0x2DC8, "xbox")]
        [InlineData(0, "xbox")]
        public void ButtonNamesFollowTheControllerMaker(int vendor, string family) =>
            Assert.Equal(family, ControllerFamily.FromVendor(vendor));

        [Fact]
        public void ReturningFromGameRequiresNeutralOnEachPad()
        {
            var first = new ControllerState();
            var second = new ControllerState();
            Assert.Null(first.Read(null, null, 0));
            Assert.Null(second.Read("a", null, 0));
            Assert.Null(second.Read("a", null, 30));
            Assert.Equal("a", first.Read("a", null, 30));
            Assert.Null(second.Read(null, null, 60));
            Assert.Equal("a", second.Read("a", null, 90));
            Assert.Null(second.Read("a", null, 120));
        }

        [Fact]
        public void HeldDirectionRepeatsWithoutFiringASecondAction()
        {
            var pad = new ControllerState();
            Assert.Null(pad.Read(null, "up", 0));
            Assert.Null(pad.Read(null, null, 30));
            Assert.Equal("left", pad.Read(null, "left", 60));
            Assert.Null(pad.Read(null, "left", 120));
            Assert.Null(pad.Read(null, "left", 390, false));
            Assert.Equal("left", pad.Read(null, "left", 390));
            Assert.Equal("a", pad.Read("a", "left", 510));
            Assert.Null(pad.Read("a", "left", 540));
            Assert.Null(pad.Read(null, null, 570));
            Assert.Equal("left", pad.Read(null, "left", 600));
        }

        [Fact]
        public void StickNeedsAFullDeflectionAfterNeutralAndResistsSmallDrift()
        {
            var pad = new ControllerState();
            Assert.Null(pad.Read(null, null, 0));
            Assert.Null(pad.Stick(0.45, 0.2));
            Assert.Equal("up", pad.Stick(0.2, 0.8));
            Assert.Equal("up", pad.Read(null, "up", 30));
            Assert.Equal("up", pad.Stick(0.2, 0.45));
            Assert.Null(pad.Stick(0.1, 0.25));
            Assert.Equal("right", pad.Stick(0.9, 0.1));
            Assert.Equal("down", pad.Stick(0.2, -0.8));
        }
    }
}
