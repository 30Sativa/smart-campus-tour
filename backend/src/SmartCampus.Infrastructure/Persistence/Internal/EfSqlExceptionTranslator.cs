using Microsoft.Data.SqlClient;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi.Commands.RegisterPhysicalRobot;

namespace SmartCampus.Infrastructure.Persistence.Internal;

public sealed class EfSqlExceptionTranslator : IDatabaseErrorClassifier
{
    public static SqlException? FindSqlException(Exception exception)
    {
        for (var current = exception; current is not null; current = current.InnerException)
        {
            if (current is SqlException sql)
                return sql;
        }

        return null;
    }

    public static bool HasErrorNumber(Exception exception, params ReadOnlySpan<int> numbers)
    {
        for (var current = exception; current is not null; current = current.InnerException)
        {
            if (current is SqlException sql)
            {
                foreach (var number in numbers)
                {
                    if (sql.Number == number)
                        return true;
                }
            }
        }

        return false;
    }

    public static bool IsUniqueIndexViolation(Exception exception, string indexName)
    {
        for (var current = exception; current is not null; current = current.InnerException)
        {
            if (current is SqlException { Number: 2601 or 2627 } sql &&
                sql.Message.Contains(indexName, StringComparison.Ordinal))
            {
                return true;
            }
        }

        return false;
    }

    public int? GetProviderErrorNumber(Exception exception) =>
        FindSqlException(exception)?.Number;

    public ConflictException? TryTranslateUniqueViolation(Exception exception) =>
        TranslateKnownUniqueViolation(exception);

    internal static ConflictException? TranslateKnownUniqueViolation(Exception exception)
    {
        if (IsUniqueIndexViolation(exception, "UX_RosterEmailChangeRequests_OnePending"))
            return new ConflictException("Dòng này đã có yêu cầu đổi email đang chờ Staff xử lý.", "EMAIL_CHANGE_PENDING");

        if (IsUniqueIndexViolation(exception, "UQ_Robots_RobotCode"))
            return new ConflictException(RegisterPhysicalRobotCommandHandler.CodeTakenMessage, "ROBOT_CODE_CONFLICT");

        if (IsUniqueIndexViolation(exception, "UX_MapVersions_Area_PackageSha256"))
            return new ConflictException("Gói này đã được tải lên ở khu vực này.", "MAP_PACKAGE_DUPLICATE");

        return null;
    }
}
