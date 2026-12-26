using System.Globalization;
using System.Text;
using FluentValidation;
using FluentValidation.Results;

namespace SmartCampus.Application.Features.MapPoi.MapPackage;

internal static class PgmImageParser
{
    public const int MaxPixels = 32_000_000;

    public static byte[] Parse(byte[] bytes, out int width, out int height)
    {
        var cursor = new PgmCursor(bytes);
        var magic = cursor.ReadToken();
        if (magic is not ("P2" or "P5")) throw Invalid("image", "Only ASCII P2 and binary P5 PGM rasters are supported.");
        if (!int.TryParse(cursor.ReadToken(), NumberStyles.None, CultureInfo.InvariantCulture, out width) || width <= 0 ||
            !int.TryParse(cursor.ReadToken(), NumberStyles.None, CultureInfo.InvariantCulture, out height) || height <= 0 ||
            !int.TryParse(cursor.ReadToken(), NumberStyles.None, CultureInfo.InvariantCulture, out var maxValue) || maxValue is <= 0 or > 255)
            throw Invalid("image", "PGM width, height and 8-bit maximum value are invalid.");
        if ((long)width * height > MaxPixels) throw Invalid("image", "The PGM raster exceeds 32 million pixels.");

        var count = checked(width * height);
        var result = new byte[count];
        if (magic == "P5")
        {
            cursor.SkipCrLfAfterHeader();
            if (cursor.Remaining != count)
                throw Invalid("image", "The binary PGM byte count does not match its declared dimensions.");
            var raw = cursor.ReadRemaining();
            for (var index = 0; index < count; index++)
                result[index] = (byte)((raw[index] * 255L + (maxValue / 2)) / maxValue);
        }
        else
        {
            for (var index = 0; index < count; index++)
            {
                if (!int.TryParse(cursor.ReadToken(), NumberStyles.None, CultureInfo.InvariantCulture, out var sample) || sample < 0 || sample > maxValue)
                    throw Invalid("image", "ASCII PGM samples must fit the declared maximum value.");
                result[index] = (byte)((sample * 255L + (maxValue / 2)) / maxValue);
            }
            if (cursor.TryReadToken(out _)) throw Invalid("image", "ASCII PGM contains more pixels than its declared dimensions.");
        }
        return result;
    }

    private static ValidationException Invalid(string field, string message) =>
        new([new ValidationFailure(field, message)]);

    private sealed class PgmCursor(byte[] bytes)
    {
        private int _position;
        public int Remaining => bytes.Length - _position;

        public string ReadToken() => TryReadToken(out var value)
            ? value
            : throw Invalid("image", "The PGM header or raster ended unexpectedly.");

        public bool TryReadToken(out string value)
        {
            SkipWhitespaceAndComments();
            if (_position >= bytes.Length) { value = string.Empty; return false; }
            var start = _position;
            while (_position < bytes.Length && !IsWhitespace(bytes[_position]) && bytes[_position] != '#') _position++;
            if (_position == start) { value = string.Empty; return false; }
            value = Encoding.ASCII.GetString(bytes, start, _position - start);
            if (_position < bytes.Length && bytes[_position] == '#') SkipComment();
            else if (_position < bytes.Length) _position++;
            return true;
        }

        public void SkipCrLfAfterHeader()
        {
            // TryReadToken consumes one delimiter. Consume only the LF paired with a consumed CR;
            // the first raster byte may itself be whitespace or a line-ending byte.
            if (_position < bytes.Length && _position > 0 &&
                bytes[_position - 1] == '\r' && bytes[_position] == '\n')
                _position++;
        }

        public ReadOnlySpan<byte> ReadRemaining() => bytes.AsSpan(_position);

        private void SkipWhitespaceAndComments()
        {
            while (_position < bytes.Length)
            {
                if (IsWhitespace(bytes[_position])) { _position++; continue; }
                if (bytes[_position] == '#') { SkipComment(); continue; }
                break;
            }
        }

        private void SkipComment()
        {
            while (_position < bytes.Length && bytes[_position] is not (byte)'\r' and not (byte)'\n') _position++;
            if (_position < bytes.Length) _position++;
        }

        private static bool IsWhitespace(byte value) => value is (byte)' ' or (byte)'\t' or (byte)'\r' or (byte)'\n' or (byte)'\f';
    }
}
