using System.Text;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.TourTalk;

/// <summary>
/// Messages after the reader's <c>after</c> seq of the same <see cref="Epoch"/>; a new epoch (server restart) sends the
/// whole kept conversation and the reader starts over. <see cref="CanSend"/>: this reader may send right now.
/// </summary>
public sealed record TourTalkFeed(Guid Epoch, long LastSeq, bool Open, bool CanSend, IReadOnlyList<TourTalkMessageView> Messages);
