using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;

namespace SmartCampus.Infrastructure.Integrations.Speech;

/// <summary>
/// ADR-0081: keeps each spoken file in memory, so a text goes to the provider once per process however many Viewers
/// play it. Concurrent requests for the same text share one call, which is not tied to the first caller's request:
/// one Viewer leaving must not fail the others waiting. A failure is not kept: the next request asks again.
/// </summary>
internal sealed class SpokenFileCache(int maxFiles)
{
    private readonly ConcurrentDictionary<string, Lazy<Task<byte[]>>> files = new();

    public async Task<byte[]> GetAsync(string voice, string text, Func<Task<byte[]>> fetch, CancellationToken ct)
    {
        var key = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(voice + "\n" + text)));
        // A crude bound: a campus's narration fits many times over, so emptying it is rare and only costs refetches.
        if (files.Count >= maxFiles && !files.ContainsKey(key)) files.Clear();
        var file = files.GetOrAdd(key, _ => new Lazy<Task<byte[]>>(fetch));
        try
        {
            return await file.Value.WaitAsync(ct);
        }
        catch when (file.Value.IsFaulted || file.Value.IsCanceled)
        {
            files.TryRemove(new KeyValuePair<string, Lazy<Task<byte[]>>>(key, file));
            throw;
        }
    }
}
