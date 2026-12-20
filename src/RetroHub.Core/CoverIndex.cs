using System;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace RetroHub.Core
{
    public sealed class CoverIndex
    {
        private readonly Dictionary<string, string> covers = new Dictionary<string, string>();
        private static readonly Regex Row = new Regex(@"\A[a-f0-9]{64}\t[a-f0-9]{20}\z");

        public static CoverIndex Read(string data)
        {
            var index = new CoverIndex();
            foreach (var line in data.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries))
            {
                if (!Row.IsMatch(line)) return new CoverIndex();
                string digest = line.Substring(0, 64);
                if (index.covers.ContainsKey(digest)) return new CoverIndex();
                index.covers.Add(digest, line.Substring(65));
            }
            return index;
        }

        // Match the platform and full version, including dots before the final extension.
        public string Find(string system, string rom)
        {
            if (covers.Count == 0) return null;
            string name = rom.Substring(Math.Max(rom.LastIndexOf('/'), rom.LastIndexOf('\\')) + 1);
            int dot = name.LastIndexOf('.');
            if (dot > 0) name = name.Substring(0, dot);
            using (var sha = SHA256.Create())
            {
                var hash = sha.ComputeHash(Encoding.UTF8.GetBytes(system + "\0" + name));
                var key = BitConverter.ToString(hash).Replace("-", "").ToLowerInvariant();
                return covers.TryGetValue(key, out var id) ? id : null;
            }
        }
    }
}
