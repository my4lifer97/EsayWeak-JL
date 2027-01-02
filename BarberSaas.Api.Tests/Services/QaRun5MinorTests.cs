using BarberSaas.Api.Models;
using BarberSaas.Api.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace BarberSaas.Api.Tests.Services;

// QA run 5 minors that come down to one helper.
public class QaRun5MinorTests : IntegrationTestBase
{
    // SEC-3: a right-to-left override let "invoice<RLO>fdp.exe" show as "invoiceexe.pdf".
    [Fact]
    public void SafeFileName_DropsDirectionOverrides()
    {
        Assert.Equal("invoicefdp.exe", ChatFiles.SafeFileName("invoice‮fdp.exe"));
    }

    // CHAT-10: a 300-character address was accepted for chat alerts.
    [Fact]
    public void Email_TooLong_IsInvalid()
    {
        Assert.False(EmailAddress.IsValid(new string('a', 65) + "@example.com"));
        Assert.False(EmailAddress.IsValid("a@" + new string('b', 250) + ".com"));
        Assert.True(EmailAddress.IsValid(new string('a', 64) + "@example.com"));
    }
}
