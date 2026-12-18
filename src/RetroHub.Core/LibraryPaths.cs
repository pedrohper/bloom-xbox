using System;
using System.Collections.Generic;
using System.IO;
using System.Text.RegularExpressions;

namespace RetroHub.Core
{
    public static class LibraryPaths
    {
        private static readonly Regex ReservedName = new Regex(
            @"^(CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

        public static string Rom(string value)
        {
            // ROMs are relative to the library, including siblings on the same volume.
            return Normalize(value, new List<string> { Catalog.LibraryFolder });
        }

        public static string Cover(string value)
        {
            // EmulationStation uses a single leading slash for library-relative artwork.
            if (value.StartsWith("/", StringComparison.Ordinal))
                value = value.Substring(1);

            var path = Normalize(value, new List<string>());
            return CoverContentType(path) == null ? null : path;
        }

        public static string CoverContentType(string path)
        {
            var extension = Path.GetExtension(path);
            if (string.Equals(extension, ".jpg", StringComparison.OrdinalIgnoreCase))
                return "image/jpeg";
            if (string.Equals(extension, ".png", StringComparison.OrdinalIgnoreCase))
                return "image/png";
            return null;
        }

        internal static bool IsSegment(string part)
        {
            if (part.Length == 0 || part.EndsWith(".", StringComparison.Ordinal) ||
                char.IsWhiteSpace(part[part.Length - 1]) || ReservedName.IsMatch(part))
                return false;

            foreach (char character in part)
            {
                if (character < ' ' || "<>:\"/\\|?*".IndexOf(character) >= 0)
                    return false;
            }
            return true;
        }

        private static string Normalize(string path, List<string> parts)
        {
            var segments = path.Replace('/', '\\').Split('\\');
            if (!IsSegment(segments[segments.Length - 1]))
                return null;

            foreach (var segment in segments)
            {
                if (segment == ".")
                    continue;
                if (segment == "..")
                {
                    if (parts.Count == 0)
                        return null;
                    parts.RemoveAt(parts.Count - 1);
                }
                else
                {
                    if (!IsSegment(segment))
                        return null;
                    parts.Add(segment);
                }
            }
            return string.Join("\\", parts);
        }
    }
}
