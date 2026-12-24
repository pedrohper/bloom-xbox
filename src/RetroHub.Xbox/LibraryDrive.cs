using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using RetroHub.Core;
using Windows.Storage;

namespace RetroHub.Xbox
{
    internal sealed class LibrarySpaceException : IOException
    {
        public LibrarySpaceException(long missing) : base("Sem espaço no SSD.") { Missing = missing; }
        public long Missing { get; }
    }

    internal sealed class LibraryDrive
    {
        private const long Reserve = 1000000000;
        private const string TransferFolder = ".bloom-transfer";
        private const string PendingOwner = "origem.json";
        private readonly LibraryClient client;

        public LibraryDrive(LibraryClient client) { this.client = client; }

        public static async Task<Tuple<ulong, ulong>> SpaceAsync(StorageFolder root)
        {
            var properties = await root.Properties.RetrievePropertiesAsync(new[] { "System.FreeSpace", "System.Capacity" });
            if (properties.TryGetValue("System.FreeSpace", out var free) && free is ulong available &&
                properties.TryGetValue("System.Capacity", out var total) && total is ulong capacity)
                return Tuple.Create(available, capacity);
            throw new InvalidDataException("Não foi possível conferir o espaço no SSD.");
        }

        public static async Task<BloomRecord> ReadRecordAsync(BloomSystem system, StorageFolder folder)
        {
            if (!(await folder.TryGetItemAsync(BloomLibrary.RecordFile) is StorageFile marker) ||
                (await marker.GetBasicPropertiesAsync()).Size > 1024 * 1024) return null;
            var record = BloomLibrary.ReadRecord(system, await FileIO.ReadTextAsync(marker));
            return record != null && string.Equals(record.Folder, folder.Name, StringComparison.OrdinalIgnoreCase) ? record : null;
        }

        public static async Task<bool> IsCompleteAsync(StorageFolder folder, BloomRecord record)
        {
            foreach (var part in record.Files)
            {
                var file = await FindFileAsync(folder, part.Key);
                if (file == null || (await file.GetBasicPropertiesAsync()).Size != (ulong)part.Value) return false;
            }
            return true;
        }

        public static async Task<bool> HasOriginalAsync(StorageFolder root, LibraryGame game)
        {
            var folder = await root.TryGetItemAsync(game.System.GameSystem.Folder) as StorageFolder;
            if (folder != null && await FindFileAsync(folder, game.Entry) != null) return true;
            var library = await root.TryGetItemAsync(Catalog.LibraryFolder) as StorageFolder;
            folder = library == null ? null : await library.TryGetItemAsync(game.System.GameSystem.Folder) as StorageFolder;
            return folder != null && await FindFileAsync(folder, game.Entry) != null;
        }

        private static async Task<StorageFile> FindFileAsync(StorageFolder root, string path)
        {
            var names = path.Split('/');
            var folder = await PartFolderAsync(root, names, false);
            return folder == null ? null : await folder.TryGetItemAsync(names[names.Length - 1]) as StorageFile;
        }

        private static async Task<StorageFolder> PartFolderAsync(StorageFolder root, string[] names, bool create)
        {
            var folder = root;
            for (var i = 0; i < names.Length - 1 && folder != null; i++)
                folder = create ? await folder.CreateFolderAsync(names[i], CreationCollisionOption.OpenIfExists)
                    : await folder.TryGetItemAsync(names[i]) as StorageFolder;
            return folder;
        }

        public async Task<BloomRecord> DownloadAsync(StorageFolder root, LibraryGame game, Action<long, long> progress, CancellationToken token)
        {
            if (await HasOriginalAsync(root, game)) return null;
            var system = await root.TryGetItemAsync(game.System.GameSystem.Folder) as StorageFolder;
            var published = BloomLibrary.ManagedFolder(game.Id, BloomLibrary.PublishedPrefix);
            if (system != null && await system.TryGetItemAsync(published) is StorageFolder existing)
            {
                var record = await ReadRecordAsync(game.System, existing);
                if (record != null && await IsCompleteAsync(existing, record)) return record;
                throw new InvalidDataException("Já existe uma pasta deste jogo no SSD. Confira em Tirar daqui.");
            }
            var stagingName = BloomLibrary.ManagedFolder(game.Id, BloomLibrary.PendingPrefix);
            var staging = system == null ? null : await system.TryGetItemAsync(stagingName) as StorageFolder;
            var transfer = staging == null ? null : await staging.TryGetItemAsync(TransferFolder) as StorageFolder;
            var parts = await InspectPartsAsync(game, staging, transfer, token);
            var total = parts.Sum(part => part.Size);
            if (total != game.Bytes) throw new InvalidDataException("O jogo mudou no servidor. Aguarde a próxima atualização da lista.");
            var copied = parts.Sum(part => part.Offset);
            if (staging != null)
            {
                staging = await OpenStagingAsync(system, stagingName, game.Id);
                foreach (var part in parts.Where(part => part.Stale != null))
                {
                    token.ThrowIfCancellationRequested();
                    await part.Stale.DeleteAsync(StorageDeleteOption.PermanentDelete);
                }
            }
            await CheckSpaceAsync(root, total - copied);
            token.ThrowIfCancellationRequested();
            if (system == null)
                system = await root.CreateFolderAsync(game.System.GameSystem.Folder, CreationCollisionOption.OpenIfExists);
            if (staging == null) staging = await OpenStagingAsync(system, stagingName, game.Id);
            transfer = await staging.CreateFolderAsync(TransferFolder, CreationCollisionOption.OpenIfExists);
            progress(copied, total);

            foreach (var part in parts)
            {
                token.ThrowIfCancellationRequested();
                if (part.Offset == part.Size) continue;
                await CheckSpaceAsync(root, part.Size - part.Offset);
                var completed = copied - part.Offset;
                var stamp = await transfer.CreateFileAsync(StampName(part.Path), CreationCollisionOption.OpenIfExists);
                await CopyPartAsync(root, game.System, staging, stamp, part, done => progress(completed + done, total), token);
                copied += part.Size - part.Offset;
            }

            foreach (var part in parts)
            {
                var current = await InspectRemoteAsync(game.System, part.Path, token);
                if (current.Size != part.Size || current.Tag != part.Tag)
                    throw new InvalidDataException("O jogo mudou no servidor. O Bloom vai conferir os arquivos novamente.");
            }
            await VerifyLayoutAsync(game, staging, parts);
            var recordXml = BloomLibrary.WriteRecord(game.System, game.Entry, parts.ToDictionary(part => part.Path, part => part.Size));
            var recordToPublish = BloomLibrary.ReadRecord(game.System, recordXml);
            if (recordToPublish == null) throw new InvalidDataException("Não foi possível registrar o jogo no SSD.");
            var marker = await staging.CreateFileAsync(BloomLibrary.RecordFile, CreationCollisionOption.OpenIfExists);
            await FileIO.WriteTextAsync(marker, recordXml);
            token.ThrowIfCancellationRequested();
            if (await HasOriginalAsync(root, game)) return null;
            token.ThrowIfCancellationRequested();
            // A mesma pasta passa de temporária a visível somente quando todos os discos estão completos.
            await staging.RenameAsync(published, NameCollisionOption.FailIfExists);
            return recordToPublish;
        }

        private static async Task<StorageFolder> OpenStagingAsync(StorageFolder system, string name, string id)
        {
            if (await system.TryGetItemAsync(name) is StorageFolder existing)
            {
                var owner = await existing.TryGetItemAsync(PendingOwner) as StorageFile;
                if (owner != null && (await owner.GetBasicPropertiesAsync()).Size <= 4096 &&
                    string.Equals(await FileIO.ReadTextAsync(owner), id, StringComparison.OrdinalIgnoreCase)) return existing;
                if ((await existing.GetItemsAsync()).All(item=>item.Name == PendingOwner))
                {
                    await MarkStagingAsync(existing, id);
                    return existing;
                }
                throw new InvalidDataException("Pasta temporária do jogo indisponível no SSD.");
            }
            var folder = await system.CreateFolderAsync(name, CreationCollisionOption.FailIfExists);
            await MarkStagingAsync(folder, id);
            return folder;
        }

        private static async Task MarkStagingAsync(StorageFolder folder, string id)
        {
            var marker = await folder.CreateFileAsync(PendingOwner, CreationCollisionOption.OpenIfExists);
            await FileIO.WriteTextAsync(marker, id);
        }

        private static async Task CheckSpaceAsync(StorageFolder root, long remaining)
        {
            var free = (await SpaceAsync(root)).Item1;
            var required = checked(remaining + Reserve);
            if (free < (ulong)required) throw new LibrarySpaceException(required - (long)free);
        }

        private async Task<List<Part>> InspectPartsAsync(LibraryGame game, StorageFolder staging, StorageFolder transfer,
            CancellationToken token)
        {
            var parts = new List<Part>();
            foreach (var path in game.Parts)
            {
                var part = await InspectRemoteAsync(game.System, path, token);
                if (staging != null && transfer != null)
                    await InspectPartialAsync(staging, transfer, part);
                parts.Add(part);
            }
            return parts;
        }

        private static string StampName(string path) => BloomLibrary.ManagedFolder(path, "") + ".json";

        private async Task InspectPartialAsync(StorageFolder staging, StorageFolder transfer, Part part)
        {
            var stamp = await transfer.TryGetItemAsync(StampName(part.Path)) as StorageFile;
            var file = await FindFileAsync(staging, part.Path);
            if (file == null) return;
            if (stamp == null) throw new InvalidDataException("Há um arquivo sem registro na pasta temporária do jogo.");
            var size = (await file.GetBasicPropertiesAsync()).Size;
            if (size <= (ulong)part.Size && (await stamp.GetBasicPropertiesAsync()).Size <= 4096 &&
                await FileIO.ReadTextAsync(stamp) == Stamp(part)) part.Offset = (long)size;
            else part.Stale = file;
        }

        private string Stamp(Part part) => client.Source + "\n" + part.Tag;

        private async Task<Part> InspectRemoteAsync(BloomSystem system, string path, CancellationToken token)
        {
            using (var response = await client.OpenPartAsync(HttpMethod.Head, system, path, 0, null, token))
            {
                response.EnsureSuccessStatusCode();
                var size = response.Content.Headers.ContentLength.GetValueOrDefault();
                var tag = response.Headers.ETag;
                if (response.StatusCode != HttpStatusCode.OK || size <= 0 || size > 9007199254740991 ||
                    tag == null || tag.IsWeak)
                    throw new InvalidDataException("O servidor não informou o tamanho e a versão de um arquivo.");
                return new Part { Path = path, Size = size, Tag = tag.ToString() };
            }
        }

        private async Task CopyPartAsync(StorageFolder root, BloomSystem system, StorageFolder staging, StorageFile stamp, Part part,
            Action<long> progress, CancellationToken token)
        {
            using (var response = await client.OpenPartAsync(HttpMethod.Get, system, part.Path, part.Offset, part.Tag, token))
            {
                var headers = response.Content.Headers;
                var resume = response.StatusCode == HttpStatusCode.PartialContent && part.Offset > 0 &&
                    BloomLibrary.MatchesContentRange(headers.ContentRange?.ToString(), part.Offset, part.Size);
                var offset = resume ? part.Offset : 0;
                if ((!resume && (response.StatusCode != HttpStatusCode.OK || headers.ContentRange != null)) ||
                    response.Headers.ETag?.ToString() != part.Tag || headers.ContentLength != part.Size - offset ||
                    headers.ContentEncoding.Count > 0)
                    throw new InvalidDataException("O servidor retornou um arquivo diferente. Tente depois da próxima atualização.");
                if (!resume && part.Offset > 0) await CheckSpaceAsync(root, part.Size - part.Offset);

                var names = part.Path.Split('/');
                var folder = await PartFolderAsync(staging, names, true);
                var file = await folder.CreateFileAsync(names[names.Length - 1], CreationCollisionOption.OpenIfExists);
                using (var input = await response.Content.ReadAsStreamAsync())
                using (var storage = await file.OpenAsync(FileAccessMode.ReadWrite))
                using (var output = storage.AsStreamForWrite())
                {
                    if (offset == 0) output.SetLength(0);
                    output.Position = offset;
                    await FileIO.WriteTextAsync(stamp, Stamp(part));
                    await CopyBytesAsync(input, output, offset, part.Size, progress, token);
                    await output.FlushAsync(token);
                    if (output.Length != part.Size) throw new InvalidDataException("O arquivo no SSD ficou incompleto.");
                }
            }
        }

        private static async Task CopyBytesAsync(Stream input, Stream output, long copied, long total, Action<long> progress,
            CancellationToken token)
        {
            var buffer = new byte[128 * 1024];
            using (var idle = CancellationTokenSource.CreateLinkedTokenSource(token))
            {
                int read;
                do
                {
                    idle.CancelAfter(LibraryClient.RequestTimeout);
                    read = await input.ReadAsync(buffer, 0, buffer.Length, idle.Token);
                    idle.CancelAfter(Timeout.InfiniteTimeSpan);
                    if (read > total - copied) throw new InvalidDataException("O tamanho do arquivo mudou durante o download.");
                    if (read == 0) break;
                    await output.WriteAsync(buffer, 0, read, token);
                    copied += read;
                    progress(copied);
                } while (read > 0);
            }
            if (copied != total) throw new InvalidDataException("O arquivo ficou incompleto. O Bloom pode retomar depois.");
        }

        private static async Task VerifyLayoutAsync(LibraryGame game, StorageFolder staging, IEnumerable<Part> parts)
        {
            var descriptors = new Dictionary<string, string>(StringComparer.Ordinal);
            long descriptorBytes = 0;
            foreach (var part in parts)
            {
                var file = await FindFileAsync(staging, part.Path);
                if (file == null || (await file.GetBasicPropertiesAsync()).Size != (ulong)part.Size)
                    throw new InvalidDataException("Falta um arquivo do jogo no SSD.");
                if (!BloomDiscLayout.IsDescriptor(part.Path)) continue;
                descriptorBytes += part.Size;
                if (part.Size > 1024 * 1024 || descriptorBytes > 4 * 1024 * 1024)
                    throw new InvalidDataException("Lista de discos grande demais.");
                descriptors.Add(part.Path, await FileIO.ReadTextAsync(file));
            }
            if (!BloomDiscLayout.IsComplete(game.Entry, game.Parts, descriptors))
                throw new InvalidDataException("Falta um disco ou faixa na lista do jogo.");
        }

        public static async Task RemoveAsync(StorageFolder root, BloomRecord record, CancellationToken token)
        {
            var system = await root.GetFolderAsync(record.System.GameSystem.Folder);
            var folder = await system.GetFolderAsync(record.Folder);
            var current = await ReadRecordAsync(record.System, folder);
            if (current == null || !string.Equals(current.Id, record.Id, StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("O Bloom não encontrou o registro deste jogo no SSD.");
            foreach (var part in current.Files)
            {
                token.ThrowIfCancellationRequested();
                var file = await FindFileAsync(folder, part.Key);
                if (file != null && (await file.GetBasicPropertiesAsync()).Size == (ulong)part.Value)
                    await file.DeleteAsync(StorageDeleteOption.PermanentDelete);
            }
            token.ThrowIfCancellationRequested();
            // Preserva arquivos que o dono possa ter acrescentado à pasta.
            await folder.RenameAsync("Bloom-retirado-" + Guid.NewGuid().ToString("N"), NameCollisionOption.FailIfExists);
        }

        private sealed class Part
        {
            public string Path { get; set; }
            public long Size { get; set; }
            public string Tag { get; set; }
            public long Offset { get; set; }
            public StorageFile Stale { get; set; }
        }
    }
}
