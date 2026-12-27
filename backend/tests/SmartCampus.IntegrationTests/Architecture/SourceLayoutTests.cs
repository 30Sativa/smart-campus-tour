namespace SmartCampus.IntegrationTests.Architecture;

/// <summary>
/// Where code lives (backend/docs/ARCHITECTURE.md §3). A type is found by its name alone, and its namespace says which
/// folder it is in. Each failure lists the files to move, rename or split.
/// </summary>
public sealed class SourceLayoutTests
{
    /// <summary>A transaction and the scope it opens are one contract.</summary>
    private static readonly string[] TypesReadTogether =
    [
        "SmartCampus.Application/Common/Abstractions/Persistence/IPoiManagementTransaction.cs",
        "SmartCampus.Application/Common/Abstractions/Persistence/IRegistrationTransaction.cs"
    ];

    private static readonly SourceFile[] TypeFiles = BackendSource.Files.Where(file => file.Path != "SmartCampus.Api/Program.cs").ToArray();

    [Fact]
    public void EveryFile_DeclaresATypeInAFileScopedNamespace() =>
        Rule.HasNoViolation(TypeFiles.Where(file => file.Namespace is null || file.Types.Count == 0).Select(file => file.Path));

    [Fact]
    public void Namespace_IsTheFolderPath() =>
        Rule.HasNoViolation(TypeFiles.Where(file => file.Namespace != file.Folder.Replace('/', '.')).Select(file => $"{file.Path}: {file.Namespace}"));

    /// <summary><c>BaseResponse</c> and <c>BaseResponse&lt;T&gt;</c> share a name, so they share a file.</summary>
    [Fact]
    public void EveryFile_HoldsTheOneTypeItIsNamedAfter() =>
        Rule.HasNoViolation(TypeFiles.Where(file => !TypesReadTogether.Contains(file.Path))
            .Where(file => file.Types.Distinct().Count() > 1 || !file.Types.Contains(file.Name))
            .Select(file => $"{file.Path}: {string.Join(", ", file.Types)}"));

    [Fact]
    public void Exceptions_AreStillNeeded() =>
        Rule.HasNoViolation(TypesReadTogether.Where(path => TypeFiles.SingleOrDefault(file => file.Path == path) is not { Types.Count: > 1 }));
}
