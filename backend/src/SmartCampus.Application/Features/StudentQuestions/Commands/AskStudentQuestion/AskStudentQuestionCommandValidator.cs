using FluentValidation;

namespace SmartCampus.Application.Features.StudentQuestions.Commands.AskStudentQuestion;

public sealed class AskStudentQuestionCommandValidator : AbstractValidator<AskStudentQuestionCommand>
{
    public AskStudentQuestionCommandValidator()
    {
        RuleFor(c => c.QuestionId).NotEmpty();
        RuleFor(c => c.Text).Must(text => StudentQuestionText.Normalize(text).Length is >= 1 and <= StudentQuestionText.MaxQuestionLength)
            .WithMessage($"Câu hỏi phải có từ 1 đến {StudentQuestionText.MaxQuestionLength} ký tự.");
        RuleFor(c => c.RecentTurns).NotNull()
            .Must(turns => turns is null || turns.Count <= StudentQuestionText.MaxRecentTurns)
            .WithMessage($"Chỉ gửi tối đa {StudentQuestionText.MaxRecentTurns} lượt hỏi đáp gần nhất.");
        RuleForEach(c => c.RecentTurns).NotNull().ChildRules(turn =>
        {
            turn.RuleFor(t => t.Question).NotEmpty().MaximumLength(StudentQuestionText.MaxQuestionLength);
            turn.RuleFor(t => t.Answer).NotEmpty().MaximumLength(StudentQuestionText.MaxAnswerLength);
        });
    }
}
