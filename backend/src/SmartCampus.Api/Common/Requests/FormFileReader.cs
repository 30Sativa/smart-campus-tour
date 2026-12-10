using FluentValidation;

namespace SmartCampus.Api.Common.Requests;

internal static class FormFileReader
{
    public static async Task<byte[]> ReadBoundedBytesAsync(
        IFormFile? file,
        long maxBytes,
        string sizeErrorMessage,
        string exceededErrorMessage,
        CancellationToken cancellationToken)
    {
        if (file is null || file.Length <= 0 || file.Length > maxBytes)
            throw new ValidationException(sizeErrorMessage);

        await using var input = file.OpenReadStream();
        using var output = new MemoryStream((int)file.Length);
        await input.CopyToAsync(output, cancellationToken);
        if (output.Length != file.Length || output.Length > maxBytes)
            throw new ValidationException(exceededErrorMessage);

        return output.ToArray();
    }

    public static async Task<IReadOnlyList<(string FileName, byte[] Bytes)>> ReadAllAsync(
        IFormFileCollection files,
        CancellationToken cancellationToken)
    {
        var uploads = new List<(string FileName, byte[] Bytes)>(files.Count);
        foreach (var file in files)
        {
            await using var input = file.OpenReadStream();
            using var output = new MemoryStream((int)file.Length);
            await input.CopyToAsync(output, cancellationToken);
            uploads.Add((file.FileName, output.ToArray()));
        }

        return uploads;
    }
}
