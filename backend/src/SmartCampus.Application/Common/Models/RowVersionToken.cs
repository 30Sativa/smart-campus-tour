using FluentValidation;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Common.Models;

/// <summary>Opaque 8-byte base64 SQL rowversion token encoding, validation, and optimistic concurrency checks.</summary>
public static class RowVersionToken
{
    public const string StaleCode = "STALE_VERSION";

    public static bool IsValid(string? value)
    {
        Span<byte> bytes = stackalloc byte[8];
        return value is not null && Convert.TryFromBase64String(value, bytes, out var length) && length == 8;
    }

    public static string Encode(byte[] rowVersion) => Convert.ToBase64String(rowVersion);

    public static byte[] Decode(string value, bool requireCanonicalBase64 = false)
    {
        try
        {
            var bytes = Convert.FromBase64String(value);
            if (bytes.Length == 8 &&
                (!requireCanonicalBase64 || string.Equals(Convert.ToBase64String(bytes), value, StringComparison.Ordinal)))
            {
                return bytes;
            }
        }
        catch (FormatException)
        {
        }

        throw new ValidationException("ExpectedRowVersion must be a base64 SQL rowversion.");
    }

    public static byte[]? DecodeOptional(string? value, bool requireCanonicalBase64 = false) =>
        value is null ? null : Decode(value, requireCanonicalBase64);

    /// <summary>Rejects a write whose locked row no longer has the version the client opened.</summary>
    public static void EnsureCurrent(byte[] current, string expected)
    {
        if (!current.AsSpan().SequenceEqual(Convert.FromBase64String(expected)))
            throw new ConflictException("Dữ liệu đã thay đổi. Tải lại trước khi tiếp tục.", StaleCode);
    }
}
