using System.Reflection;
using BarberSaas.Api.Controllers;
using BarberSaas.Api.Models;
using BarberSaas.Api.Services;
using Xunit;

namespace BarberSaas.Api.Tests.Services;

// QA run 11 fixes that come down to one helper.
public class QaRun11Tests
{
    // SEC-60: .NET's "$" also matches before a final "\n".
    [Theory]
    [InlineData("admin\n", false)]
    [InlineData("shop\n", false)]
    [InlineData("shop", true)]
    public void SlugFormat_RejectsATrailingNewline(string slug, bool valid)
    {
        Assert.Equal(valid, SlugValidator.IsValidFormat(slug));
    }

    [Fact]
    public void SlotTime_RejectsATrailingNewline()
    {
        Assert.NotNull(AvailabilityService.SlotTimeError("10:00\n", 30));
        Assert.False(ImageUpload.IsCustomerPhotoUrl("/api/uploads/appointment-photos/" + new string('a', 32) + ".jpg\n"));
    }

    // ST-60
    [Fact]
    public void PendingCancellation_ReadsCompletedOnceTheVisitIsOver()
    {
        var past = AppClock.Now.Date.AddDays(-2);
        var future = AppClock.Now.Date.AddDays(2);
        Assert.Equal("COMPLETED", AppointmentStatusHelper.CustomerFacingStatus(AppointmentStatus.CONFIRMED, true, past, "10:00"));
        Assert.Equal("CANCELLATION_PENDING", AppointmentStatusHelper.CustomerFacingStatus(AppointmentStatus.CONFIRMED, true, future, "10:00"));
    }

    // CHAT-63
    [Theory]
    [InlineData("\u200B", false)]
    [InlineData("\u200E\u200F", false)]
    [InlineData("\u2800", false)]
    [InlineData("\u202E", false)]
    [InlineData("\u0301", false)]
    [InlineData("hi", true)]
    [InlineData("שלום", true)]
    [InlineData("👍", true)]
    public void HasVisibleText(string text, bool visible)
    {
        Assert.Equal(visible, ChatFiles.HasVisibleText(text));
    }
}
