using System.Security.Cryptography;
using System.Text;

namespace SmartCampus.Infrastructure.Authentication;

public sealed record FleetRobotCredential(string Secret, byte[] Hash);
