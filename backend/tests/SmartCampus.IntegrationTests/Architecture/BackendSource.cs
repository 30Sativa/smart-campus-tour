using System.Text.RegularExpressions;

namespace SmartCampus.IntegrationTests.Architecture;

/// <summary>The checked-in C# files of <c>backend/src</c>, without build output.</summary>
internal static partial class BackendSource
{
    /// <summary>Every type is declared at column 0 because every file uses a file-scoped namespace; nested types are indented.</summary>
    [GeneratedRegex(@"^(?:(?:public|internal|file|sealed|static|abstract|partial|readonly|ref|unsafe)\s+)*(?:class|record struct|record class|record|struct|interface|enum|delegate\s+[\w<>?,.\[\]]+)\s+(\w+)",
        RegexOptions.Multiline)]
    private static partial Regex TopLevelType();

    [GeneratedRegex(@"^namespace\s+([\w.]+);", RegexOptions.Multiline)]
    private static partial Regex FileScopedNamespace();

    public static string Root { get; } = FindRoot();

    public static IReadOnlyList<SourceFile> Files { get; } = Directory
        .EnumerateFiles(Path.Combine(Root, "src"), "*.cs", SearchOption.AllDirectories)
        .Select(path => Path.GetRelativePath(Path.Combine(Root, "src"), path).Replace('\\', '/'))
        .Where(path => !path.Contains("/obj/") && !path.Contains("/bin/"))
        .Order(StringComparer.Ordinal)
        .Select(Read)
        .ToArray();

    private static SourceFile Read(string path)
    {
        var text = File.ReadAllText(Path.Combine(Root, "src", path)).ReplaceLineEndings("\n");
        var declared = FileScopedNamespace().Match(text);
        return new SourceFile(path, text, declared.Success ? declared.Groups[1].Value : null,
            TopLevelType().Matches(text).Select(match => match.Groups[1].Value).ToArray());
    }

    private static string FindRoot()
    {
        for (var current = new DirectoryInfo(AppContext.BaseDirectory); current is not null; current = current.Parent)
            if (File.Exists(Path.Combine(current.FullName, "SmartCampus.slnx")))
                return current.FullName;
        throw new DirectoryNotFoundException("Cannot find backend/SmartCampus.slnx.");
    }
}
