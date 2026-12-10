using System.Text;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.TourTalk;

public sealed record TourTalkAudio(byte[] Content, string ContentType);
