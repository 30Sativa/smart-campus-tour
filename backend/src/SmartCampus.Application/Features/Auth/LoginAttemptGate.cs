using System.Security.Cryptography;
using System.Text;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.Auth;

/// <summary>
/// Single-instance, bounded account budget; complements the API's IP limiter without permanent lockout.
/// When the table is full a new username evicts the oldest window instead of being refused: refusing would let
/// ~10 000 junk usernames a minute lock every real account out of login and password change.
/// </summary>
public sealed class LoginAttemptGate(TimeProvider clock)
{
    public const int AttemptsPerMinute = 10;
    public const int MaximumAccounts = 10_000;
    private static readonly TimeSpan WindowLength = TimeSpan.FromMinutes(1);
    private readonly object sync = new();
    private readonly Dictionary<string, Window> windows = new(StringComparer.Ordinal);
    // Windows in creation order, so the oldest is at the front; entries replaced or removed are skipped lazily.
    private readonly Queue<(string Key, Window Window)> order = new();
    private DateTimeOffset nextPrune;

    public void Enter(string normalizedUsername)
    {
        var key = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(normalizedUsername)));
        lock (sync)
        {
            var now = clock.GetUtcNow();
            if (now >= nextPrune)
            {
                Prune(now);
                nextPrune = now.AddSeconds(10);
            }
            if (!windows.TryGetValue(key, out var window) || now - window.Start >= WindowLength)
            {
                if (window is null && windows.Count >= MaximumAccounts)
                {
                    Prune(now);
                    if (windows.Count >= MaximumAccounts) EvictOldest();
                }
                window = new Window(now);
                windows[key] = window;
                order.Enqueue((key, window));
            }
            if (window.Attempts >= AttemptsPerMinute) throw Limited();
            window.Attempts++;
        }
    }

    private void Prune(DateTimeOffset now)
    {
        while (order.TryPeek(out var front) && (IsStale(front) || now - front.Window.Start >= WindowLength))
        {
            order.Dequeue();
            if (!IsStale(front)) windows.Remove(front.Key);
        }
    }

    private void EvictOldest()
    {
        while (order.TryDequeue(out var front))
        {
            if (IsStale(front)) continue;
            windows.Remove(front.Key);
            return;
        }
    }

    private bool IsStale((string Key, Window Window) entry) =>
        !windows.TryGetValue(entry.Key, out var current) || !ReferenceEquals(current, entry.Window);

    private static TooManyRequestsException Limited() => new("Bạn đã thử quá nhiều lần. Đợi một phút rồi thử lại.");
    private sealed class Window(DateTimeOffset start)
    {
        public DateTimeOffset Start { get; } = start;
        public int Attempts { get; set; }
    }
}
