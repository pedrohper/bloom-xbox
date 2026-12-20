using RetroHub.Core;
using Xunit;

namespace RetroHub.Tests
{
    public class CoverIndexTests
    {
        private const string Digest = "6afdcb55abda1bc69bb8c67ad7698243e4c605c9267a0aad7caa9180d7d42b1b";
        private const string Id = "0123456789abcdefabcd";

        [Fact]
        public void MatchesOnlySameSystemAndExactVersion()
        {
            var covers = CoverIndex.Read(Digest + "\t" + Id + "\r\n");
            Assert.Equal(Id, covers.Find("Wii", @"Wii\A (US).iso"));
            Assert.Null(covers.Find("Wii", @"Wii\A (JP).iso"));
            Assert.Null(covers.Find("Wii", @"Wii\A (US).nkit.iso"));
            Assert.Null(covers.Find("PSP", "A (US).iso"));
        }

        [Fact]
        public void InvalidOrConflictingIndexCannotRequestPaths()
        {
            foreach (var input in new[] { "", "broken", Digest + "\t../private", Digest + "\t" + Id + "\n" + Digest + "\t" + Id })
                Assert.Null(CoverIndex.Read(input).Find("Wii", @"Wii\A (US).iso"));
        }
    }
}
