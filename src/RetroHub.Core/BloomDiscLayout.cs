using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;

namespace RetroHub.Core
{
    public static class BloomDiscLayout
    {
        private static readonly Regex CueFile = new Regex(@"^FILE\s+(.+?)\s+\w+$", RegexOptions.IgnoreCase);
        private static readonly Regex GdiTrack = new Regex(@"^(?:\d+\s+){4}(.+?)\s+\d+$");

        public static bool IsDescriptor(string path) => Type(path) == ".cue" || Type(path) == ".gdi" || Type(path) == ".m3u";

        private static string Type(string path) => Path.GetExtension(path).ToLowerInvariant();

        public static bool IsComplete(string entry, IEnumerable<string> parts, IReadOnlyDictionary<string, string> descriptors)
        {
            var known = new HashSet<string>(parts, StringComparer.Ordinal);
            var visiting = new HashSet<string>(StringComparer.Ordinal);
            var visited = new HashSet<string>(StringComparer.Ordinal);
            return Visit(entry, known, descriptors, visiting, visited) && visited.SetEquals(known);
        }

        private static bool Visit(string path, HashSet<string> known, IReadOnlyDictionary<string, string> descriptors,
            HashSet<string> visiting, HashSet<string> visited)
        {
            if (visited.Contains(path)) return true;
            if (!known.Contains(path) || !visiting.Add(path)) return false;
            if (IsDescriptor(path))
            {
                if (!descriptors.TryGetValue(path, out var text)) return false;
                var refs = References(Type(path), text);
                var prefix = path.Substring(0, path.LastIndexOf('/') + 1);
                if (refs.Length == 0 || refs.Any(child => !BloomLibrary.IsRelativePath(child) ||
                    !Visit(prefix + child, known, descriptors, visiting, visited))) return false;
            }
            visiting.Remove(path);
            visited.Add(path);
            return true;
        }

        private static string[] References(string type, string text)
        {
            var lines = text.TrimStart('\uFEFF').Split('\n').Select(line => line.Trim()).Where(line => line.Length > 0).ToArray();
            if (type == ".m3u") return lines.Where(line => !line.StartsWith("#", StringComparison.Ordinal))
                .Select(Unquote).ToArray();
            if (type == ".cue") return lines.Where(line => line.StartsWith("FILE ", StringComparison.OrdinalIgnoreCase) ||
                    line.StartsWith("FILE\t", StringComparison.OrdinalIgnoreCase))
                .Select(line => Unquote(CueFile.Match(line).Groups[1].Value)).ToArray();
            return lines.Length > 1 && int.TryParse(lines[0], out var count) && count == lines.Length - 1
                ? lines.Skip(1).Select(line => Unquote(GdiTrack.Match(line).Groups[1].Value)).ToArray()
                : Array.Empty<string>();
        }

        private static string Unquote(string value) => value.Length > 1 && value[0] == '"' && value[value.Length - 1] == '"'
            ? value.Substring(1, value.Length - 2) : value;
    }
}
