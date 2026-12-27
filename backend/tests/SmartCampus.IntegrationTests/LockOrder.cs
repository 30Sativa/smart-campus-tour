using Microsoft.Data.SqlClient;

namespace SmartCampus.IntegrationTests;

/// <summary>
/// Whether two requests take their locks in one order. When they do not, each can hold what the other waits for, SQL
/// Server kills one, and Staff or the robot gets a 409.
/// </summary>
internal static class LockOrder
{
    public static string Command(Guid id) => Row("RobotCommands", id);

    public static string Row(string table, Guid id) => $"SELECT 1 FROM dbo.{table} WITH (UPDLOCK, ROWLOCK) WHERE Id = '{id}';";

    /// <summary>The robot lock of mapping, map assignment and Tour start.</summary>
    public static string RobotDeployment(Guid robotId) =>
        $"EXEC sys.sp_getapplock @Resource = 'map-poi:robot-deployment:{robotId:D}', @LockMode = 'Exclusive', @LockOwner = 'Transaction'; SELECT 1;";

    /// <summary>
    /// Another request holds <paramref name="first"/> and goes on to <paramref name="next"/>. <paramref name="request"/> must
    /// wait for the first lock without holding the next one.
    /// </summary>
    public static async Task AssertWaitsWithoutHoldingAsync(string connectionString, string first, string next, Func<Task> request)
    {
        await using var other = new SqlConnection(connectionString);
        await other.OpenAsync();
        await using var transaction = (SqlTransaction)await other.BeginTransactionAsync();
        Assert.Equal(1, await ScalarAsync(first));

        var waiting = request();
        try
        {
            var deadline = DateTime.UtcNow.AddSeconds(15);
            while (await ScalarAsync("SELECT COUNT(*) FROM sys.dm_exec_requests WHERE blocking_session_id = @@SPID;") is not > 0)
            {
                Assert.False(waiting.IsCompleted, "The request must wait for the first lock.");
                Assert.True(DateTime.UtcNow < deadline, "The request never reached the first lock.");
                await Task.Delay(50);
            }
            // SqlException 1222 (lock timeout) here means the waiting request already holds the next lock.
            Assert.Equal(1, await ScalarAsync("SET LOCK_TIMEOUT 2000; " + next));
        }
        finally
        {
            await transaction.RollbackAsync();
            await waiting;
        }

        async Task<object?> ScalarAsync(string sql)
        {
            await using var command = new SqlCommand(sql, other, transaction);
            return await command.ExecuteScalarAsync();
        }
    }
}
