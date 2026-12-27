using System.Reflection;
using System.Xml.Linq;
using MediatR;
using Microsoft.AspNetCore.Mvc;
using SmartCampus.Api.Controllers;
using SmartCampus.Application.Common.Behaviors;
using SmartCampus.Domain.Entities;
using SmartCampus.Infrastructure.Persistence;

namespace SmartCampus.IntegrationTests.Architecture;

/// <summary>Who may depend on whom (backend/docs/ARCHITECTURE.md §2), and that a dependency is never silently absent.</summary>
public sealed class DependencyRuleTests
{
    private static readonly Assembly Domain = typeof(Tour).Assembly;
    private static readonly Assembly Application = typeof(UnitOfWorkBehavior<,>).Assembly;
    private static readonly Assembly Infrastructure = typeof(ApplicationDbContext).Assembly;
    private static readonly Assembly Api = typeof(AuthController).Assembly;
    private static readonly Assembly[] Backend = [Domain, Application, Infrastructure, Api];

    [Theory]
    [InlineData("SmartCampus.Domain", new string[0])]
    [InlineData("SmartCampus.Application", new[] { "SmartCampus.Domain" })]
    [InlineData("SmartCampus.Infrastructure", new[] { "SmartCampus.Application", "SmartCampus.Domain" })]
    [InlineData("SmartCampus.Api", new[] { "SmartCampus.Application", "SmartCampus.Infrastructure" })]
    public void Projects_ReferenceInwardOnly(string project, string[] allowed)
    {
        var references = XDocument.Load(Path.Combine(BackendSource.Root, "src", project, project + ".csproj")).Descendants("ProjectReference")
            .Select(reference => Path.GetFileNameWithoutExtension(reference.Attribute("Include")!.Value.Replace('\\', '/')));
        Assert.Equal(allowed, references.Order(StringComparer.Ordinal));
    }

    [Fact]
    public void Domain_DependsOnTheRuntimeOnly() =>
        Rule.HasNoViolation(References(Domain).Where(name => !name.StartsWith("System", StringComparison.Ordinal)));

    /// <summary>EF Core, SQL and HTTP stay behind the interfaces in Common/Abstractions.</summary>
    [Fact]
    public void Application_DoesNotKnowPersistenceOrHttp() =>
        Rule.HasNoViolation(References(Application).Where(name => name.StartsWith("Microsoft.EntityFrameworkCore", StringComparison.Ordinal)
            || name.StartsWith("Microsoft.AspNetCore", StringComparison.Ordinal) || name.StartsWith("Microsoft.Data", StringComparison.Ordinal)));

    /// <summary>Only the composition root and the command-line tools name an Infrastructure type.</summary>
    [Fact]
    public void Api_UsesInfrastructureOnlyToCompose() =>
        Rule.HasNoViolation(BackendSource.Files
            .Where(file => file.Path.StartsWith("SmartCampus.Api/", StringComparison.Ordinal) && file.Path != "SmartCampus.Api/Program.cs"
                && file.Folder is not ("SmartCampus.Api/Composition" or "SmartCampus.Api/Cli"))
            .Where(file => file.Text.Contains("SmartCampus.Infrastructure", StringComparison.Ordinal)).Select(file => file.Path));

    /// <summary>
    /// A controller sends requests; it never reaches a repository, so every write passes validation, its transaction and
    /// the one save.
    /// </summary>
    [Fact]
    public void Controllers_DoNotTouchPersistence() =>
        Rule.HasNoViolation(Types(Api).Where(type => type.IsAssignableTo(typeof(ControllerBase)))
            .SelectMany(type => type.GetConstructors().SelectMany(constructor => constructor.GetParameters())
                .Concat(type.GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly).SelectMany(method => method.GetParameters()))
                .Where(parameter => parameter.ParameterType.Namespace == "SmartCampus.Application.Common.Abstractions.Persistence")
                .Select(parameter => $"{type.Name}: {parameter.ParameterType.Name}")));

    [Fact]
    public void Handlers_ServeOneRequest_AndEveryRequestHasOneHandler()
    {
        var handlers = Types(Application).SelectMany(type => HandledRequests(type).Select(request => (Handler: type, Request: request))).ToArray();
        Rule.HasNoViolation(
        [
            .. handlers.GroupBy(pair => pair.Handler).Where(group => group.Count() > 1).Select(group => $"{group.Key.Name}: handles {group.Count()} requests"),
            .. handlers.GroupBy(pair => pair.Request).Where(group => group.Count() > 1).Select(group => $"{group.Key.Name}: has {group.Count()} handlers"),
            .. Types(Application).Where(type => type.IsAssignableTo(typeof(IBaseRequest))).Except(handlers.Select(pair => pair.Request))
                .Select(type => $"{type.Name}: has no handler")
        ]);
    }

    /// <summary>
    /// The container passes null for a <c>X? x = null</c> parameter it cannot resolve, so a forgotten registration would
    /// switch a feature off without an error. Where doing nothing is right, register a class that does nothing.
    /// </summary>
    [Fact]
    public void Constructors_DoNotMakeADependencyOptional() =>
        Rule.HasNoViolation(Backend.SelectMany(Types).Where(type => !type.IsAssignableTo(typeof(Exception)))
            .SelectMany(type => type.GetConstructors(BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance)
                .SelectMany(constructor => constructor.GetParameters())
                .Where(parameter => parameter.HasDefaultValue && IsService(parameter.ParameterType))
                .Select(parameter => $"{type.Name}: {parameter.ParameterType.Name} {parameter.Name}")));

    private static bool IsService(Type type) =>
        type == typeof(TimeProvider)
        || type.Name.EndsWith("Settings", StringComparison.Ordinal)
        || type.Namespace?.StartsWith("Microsoft.Extensions", StringComparison.Ordinal) == true
        || (type.Assembly != Domain && Backend.Contains(type.Assembly) && (type.IsInterface || (type.IsClass && !IsRecord(type))));

    /// <summary>Records and entities are data handed over by a caller, not services from the container.</summary>
    private static bool IsRecord(Type type) => type.GetMethod("<Clone>$") is not null;

    private static IEnumerable<Type> HandledRequests(Type type) => type.GetInterfaces()
        .Where(contract => contract.IsGenericType
            && (contract.GetGenericTypeDefinition() == typeof(IRequestHandler<,>) || contract.GetGenericTypeDefinition() == typeof(IRequestHandler<>)))
        .Select(contract => contract.GetGenericArguments()[0]);

    private static IEnumerable<string> References(Assembly assembly) => assembly.GetReferencedAssemblies().Select(name => name.Name!);

    private static IEnumerable<Type> Types(Assembly assembly) => assembly.GetTypes().Where(type => type is { IsClass: true, IsAbstract: false }
        || type is { IsValueType: true, IsEnum: false });
}
