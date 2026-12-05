using System.Security.Cryptography;
using System.Text.Json;

namespace SmartCampus.Application.Common.Models;

/// <summary>Computes deterministic SHA-256 hashes over JSON-serialized request payloads for idempotency checks.</summary>
public static class RequestPayloadHash
{
    public static byte[] Compute<T>(T request) =>
        SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(request));

    public static string ComputeHex<T>(T request) =>
        Convert.ToHexString(Compute(request));
}
