namespace SmartCampus.IntegrationTests.Architecture;

/// <summary>One source file; <paramref name="Path"/> is relative to <c>backend/src</c>, with forward slashes.</summary>
internal sealed record SourceFile(string Path, string Text, string? Namespace, IReadOnlyList<string> Types)
{
    public string Folder => Path[..Path.LastIndexOf('/')];

    /// <summary><c>Tour</c> for both <c>Tour.cs</c> and <c>Tour.Behavior.cs</c>.</summary>
    public string Name => Path[(Path.LastIndexOf('/') + 1)..].Split('.')[0];
}
