using Microsoft.Data.SqlClient;

namespace SmartCampus.IntegrationTests;

/// <summary>
/// The lock order of a run and its command. A robot's poll or report holds the command and then takes the run; a Staff
/// cancel that held the run while it waited for the command would deadlock with it.
/// </summary>
internal static class RunCancelLockOrder
{
    /// <summary>Holds the command as a poll or report does, starts <paramref name="cancel"/>, and takes the run while that waits.</summary>
    public static async Task AssertCancelDoesNotHoldTheRunAsync(string connectionString, Guid commandId, string runTable, Guid runId, Func<Task> cancel)
    {
        await using var robot = new SqlConnection(connectionString);
        await robot.OpenAsync();
        await using var transaction = (SqlTransaction)await robot.BeginTransactionAsync();
        await ScalarAsync("SELECT Id FROM dbo.RobotCommands WITH (UPDLOCK, ROWLOCK) WHERE Id = @id;", commandId);

        var cancelling = cancel();
        try
        {
            var deadline = DateTime.UtcNow.AddSeconds(15);
            while (await ScalarAsync("SELECT COUNT(*) FROM sys.dm_exec_requests WHERE blocking_session_id = @@SPID;", commandId) is not > 0)
            {
                Assert.False(cancelling.IsCompleted, "The cancel must wait for the command the robot's request holds.");
                Assert.True(DateTime.UtcNow < deadline, "The cancel never reached the command.");
                await Task.Delay(50);
            }
            // SqlException 1222 (lock timeout) here means the cancel already holds the run.
            Assert.Equal(runId, await ScalarAsync($"SET LOCK_TIMEOUT 2000; SELECT Id FROM {runTable} WITH (UPDLOCK, ROWLOCK) WHERE Id = @id;", runId));
        }
        finally
        {
            await transaction.RollbackAsync();
            await cancelling;
        }

        async Task<object?> ScalarAsync(string sql, Guid id)
        {
            await using var command = new SqlCommand(sql, robot, transaction);
            command.Parameters.AddWithValue("@id", id);
            return await command.ExecuteScalarAsync();
        }
    }
}
