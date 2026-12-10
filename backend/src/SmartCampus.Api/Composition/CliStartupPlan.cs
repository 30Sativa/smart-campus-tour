using SmartCampus.Api.Cli;
using SmartCampus.Infrastructure.Authentication.Seeding;

namespace SmartCampus.Api.Composition;

internal sealed record CliStartupPlan(
    bool ExitImmediately,
    int ExitCode,
    bool InitialAdminSeedRequested,
    string[] HostArguments,
    bool LocalSetupRequested,
    bool RegistrationLocal,
    bool StudentAiLocal,
    bool ReuseStudentAi,
    bool ReuseRegistration,
    bool LocalRealEmail);
