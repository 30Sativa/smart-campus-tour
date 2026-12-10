using System.Globalization;
using System.Security.Cryptography;
using System.Text;

namespace SmartCampus.Application.Features.StreamRelay;

public static class StreamTokenKinds
{
    /// <summary>A Student browser session (subject = BrowserSessions.Id).</summary>
    public const string Student = "S";

    /// <summary>A Staff user watching through a camera lease (subject = user id).</summary>
    public const string Staff = "T";

    /// <summary>ADR-0063: a Student browser session watching its Tour's fallback video (subject = BrowserSessions.Id).</summary>
    public const string Fallback = "F";

    /// <summary>ADR-0072: the Tour's Operator speaking on its guide voice path (subject = user id).</summary>
    public const string VoicePublisher = "P";

    /// <summary>ADR-0072: a Student browser session hearing its Tour's guide voice (subject = BrowserSessions.Id).</summary>
    public const string VoiceListener = "L";
}
