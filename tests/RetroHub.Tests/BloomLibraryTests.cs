using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Xml.Linq;
using RetroHub.Core;
using Xunit;

namespace RetroHub.Tests
{
    public sealed class BloomLibraryTests
    {
        [Theory]
        [InlineData("Pasta/Jogo (USA).zip", true)]
        [InlineData("Pasta/ação #2.cue", true)]
        [InlineData("/jogo.iso", false)]
        [InlineData("C:/jogo.iso", false)]
        [InlineData("Pasta\\jogo.iso", false)]
        [InlineData("Pasta/../jogo.iso", false)]
        [InlineData("Pasta/jogo..iso", false)]
        [InlineData("Pasta//jogo.iso", false)]
        [InlineData("Pasta/AUX.iso", false)]
        [InlineData("Pasta/jogo.iso ", false)]
        [InlineData("Pasta/jogo.iso:fluxo", false)]
        [InlineData("saves/estado.iso", false)]
        [InlineData("Bloom-jogo-teste/jogo.iso", false)]
        public void ValidatesServerPaths(string path, bool valid) =>
            Assert.Equal(valid, BloomLibrary.IsRelativePath(path));

        [Theory]
        [InlineData("http://192.168.0.0:8099/", true)]
        [InlineData("http://192.168.0.0:8099", true)]
        [InlineData("http://192.168.0.0:8099/retro", false)]
        [InlineData("http://192.168.0.0:8099/?foo=1", false)]
        [InlineData("https://192.168.0.0:8099/", false)]
        [InlineData("http://192.168.0.0:80/", false)]
        [InlineData("http://user@192.168.0.0:8099/", false)]
        [InlineData("http://192.168.example.invalid:8099/", false)]
        [InlineData("http://127.0.0.1:8099/", false)]
        public void AcceptsOnlyTheLocalLibraryOrigin(string url, bool valid) =>
            Assert.Equal(valid, BloomLibrary.LocalEndpoint(url) != null);

        [Theory]
        [InlineData("bytes 20-99/100", 20, 100, true)]
        [InlineData("bytes 0-99/100", 0, 100, true)]
        [InlineData("bytes 19-99/100", 20, 100, false)]
        [InlineData("bytes 20-98/100", 20, 100, false)]
        [InlineData("bytes 20-99/101", 20, 100, false)]
        [InlineData("bytes */100", 20, 100, false)]
        [InlineData("bytes 100-99/100", 100, 100, false)]
        [InlineData(null, 20, 100, false)]
        public void ValidatesEntireRemainingRange(string header, long start, long size, bool valid) =>
            Assert.Equal(valid, BloomLibrary.MatchesContentRange(header, start, size));

        [Fact]
        public void RoundTripsRegistroAndUsesItsOwnSystemFolder()
        {
            var psx = BloomLibrary.Systems.Single(system=>system.Id == "psx");
            var files = new Dictionary<string,long> {["Edição/A & B.cue"] = 50, ["Edição/A & B.bin"] = 500};
            var record = BloomLibrary.ReadRecord(psx,BloomLibrary.WriteRecord(psx,"Edição/A & B.cue",files));
            Assert.NotNull(record);
            Assert.Equal("psx/Edição/A & B.cue",record.Id);
            Assert.Equal(files.OrderBy(x=>x.Key),record.Files.OrderBy(x=>x.Key));
            var game = record.ToGame(psx.GameSystem);
            Assert.Equal("A & B",game.Name);
            Assert.EndsWith(@"\Edição\A & B.cue",game.RomPath);
            Assert.Equal(record.Id,BloomLibrary.SourceId(game));
        }

        [Theory]
        [InlineData("<bloom")]
        [InlineData("<!DOCTYPE bloom [<!ENTITY x SYSTEM 'file:///etc/passwd'>]><bloom/>")]
        [InlineData("<bloom entry='Jogo.cue'><file path='Jogo.cue' bytes='10'/><file path='salvo.srm' bytes='1'/></bloom>")]
        [InlineData("<bloom entry='Jogo.cue'><file path='Jogo.cue' bytes='10'/><file path='../fora.bin' bytes='1'/></bloom>")]
        [InlineData("<bloom entry='Jogo.cue'><file path='Jogo.cue' bytes='10'/><file path='jogo.cue' bytes='1'/></bloom>")]
        [InlineData("<bloom entry='Jogo.cue'><file path='Jogo.bin' bytes='10'/></bloom>")]
        public void IgnoresBrokenOrUnsafeOwnershipRecords(string xml) =>
            Assert.Null(BloomLibrary.ReadRecord(BloomLibrary.Systems.Single(system=>system.Id == "psx"),xml));

        [Fact]
        public void VerifiesEveryDiskAndTrackBeforePublishing()
        {
            var entry = "Jogo.m3u";
            var parts = new[] {entry,"disc1/A.cue","disc1/A.bin","disc2/B.gdi","disc2/B.raw"};
            var metadata = new Dictionary<string,string>
            {
                [entry] = "# Discos\ndisc1/A.cue\ndisc2/B.gdi",
                ["disc1/A.cue"] = "FILE \"A.bin\" BINARY\nTRACK 01 MODE1/2352",
                ["disc2/B.gdi"] = "1\n1 0 4 2352 B.raw 0"
            };
            Assert.True(BloomDiscLayout.IsComplete(entry,parts,metadata));
            Assert.False(BloomDiscLayout.IsComplete(entry,parts.SkipLast(1),metadata));
            metadata["disc1/A.cue"] = "FILE \"../Outra pasta/A.bin\" BINARY";
            Assert.False(BloomDiscLayout.IsComplete(entry,parts,metadata));
            Assert.False(BloomDiscLayout.IsComplete(entry,new[] {entry},new Dictionary<string,string>{[entry]=entry}));
        }

        [Fact]
        public void ManifestAndPackageVerifierAgreeOnUniqueExtensions()
        {
            var root = Path.GetFullPath(Path.Combine(System.AppContext.BaseDirectory,"../../../../../"));
            var manifest = XDocument.Load(Path.Combine(root,"src/RetroHub.Xbox/Package.appxmanifest"));
            var types = manifest.Descendants().Where(node=>node.Name.LocalName=="FileType").Select(node=>node.Value).ToArray();
            Assert.Equal(types.Length,types.Distinct(System.StringComparer.OrdinalIgnoreCase).Count());
            var needed = BloomLibrary.Systems.SelectMany(system=>system.Formats).Select(ext=>"."+ext)
                .Concat(new[] {".xml",".json",".part"});
            Assert.Empty(needed.Except(types));
            var verifier = File.ReadAllText(Path.Combine(root,".github/package-xbox.ps1"));
            var expected = System.Text.RegularExpressions.Regex.Match(verifier,@"\$expectedTypes = '([^']+)'").Groups[1].Value.Split(',');
            Assert.Equal(types.OrderBy(x=>x),expected.OrderBy(x=>x));
        }
    }
}
