using System.Reflection;

namespace SmartCampus.UnitTests.Support;

/// <summary>An interface answered by one delegate, for boundaries a test touches in only a few methods.</summary>
internal static class Stub
{
    public static T Of<T>(Func<MethodInfo, object?[], object?> answer) where T : class
    {
        var proxy = DispatchProxy.Create<T, AnsweringProxy>();
        ((AnsweringProxy)(object)proxy).Answer = answer;
        return proxy;
    }

    /// <summary>Fails the test on any call: the use case must not touch this boundary.</summary>
    public static T Refusing<T>() where T : class =>
        Of<T>((method, _) => throw new NotSupportedException($"Unexpected call: {typeof(T).Name}.{method.Name}"));

    /// <summary>Answers every call with nothing: null, false, zero, an empty list or a completed task.</summary>
    public static T Empty<T>() where T : class => Of<T>((method, _) => Nothing(method.ReturnType));

    /// <summary>The empty answer of a method the test does not care about.</summary>
    public static object? Nothing(Type returnType)
    {
        if (returnType == typeof(void)) return null;
        if (returnType == typeof(Task)) return Task.CompletedTask;
        if (!returnType.IsGenericType || returnType.GetGenericTypeDefinition() != typeof(Task<>)) return Value(returnType);
        var result = returnType.GetGenericArguments()[0];
        return typeof(Task).GetMethod(nameof(Task.FromResult))!.MakeGenericMethod(result).Invoke(null, [Value(result)]);
    }

    private static object? Value(Type type)
    {
        if (type.IsValueType) return Activator.CreateInstance(type);
        if (!type.IsGenericType) return null;
        var (definition, arguments) = (type.GetGenericTypeDefinition(), type.GetGenericArguments());
        if (definition == typeof(IReadOnlyList<>) || definition == typeof(IReadOnlyCollection<>) || definition == typeof(IEnumerable<>))
            return Array.CreateInstance(arguments[0], 0);
        if (definition == typeof(IReadOnlySet<>)) return Activator.CreateInstance(typeof(HashSet<>).MakeGenericType(arguments));
        if (definition == typeof(IReadOnlyDictionary<,>)) return Activator.CreateInstance(typeof(Dictionary<,>).MakeGenericType(arguments));
        return null;
    }

    public class AnsweringProxy : DispatchProxy
    {
        public Func<MethodInfo, object?[], object?> Answer { get; set; } = null!;
        protected override object? Invoke(MethodInfo? targetMethod, object?[]? args) => Answer(targetMethod!, args ?? []);
    }
}
