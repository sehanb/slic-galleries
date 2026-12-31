using SLIC.Galleries.Api.Configuration;
using Xunit;

namespace SLIC.Galleries.Tests;

/// <summary>Admin and employee sessions: a fixed lifetime from sign-in, never more than 24 hours, no "keep me signed in".</summary>
public class SessionPolicyTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 31, 10, 0, 0, TimeSpan.Zero);

    [Fact]
    public void Both_portals_default_to_24_hours()
    {
        var o = new AuthOptions();
        Assert.Equal(TimeSpan.FromHours(24), o.SessionLength("admin"));
        Assert.Equal(TimeSpan.FromHours(24), o.SessionLength("employee"));
    }

    [Fact]
    public void Configured_hours_can_shorten_but_never_extend_beyond_24()
    {
        var o = new AuthOptions { AdminSessionHours = 8, EmployeeSessionHours = 24 * 30 };
        Assert.Equal(TimeSpan.FromHours(8), o.SessionLength("admin"));
        Assert.Equal(TimeSpan.FromHours(24), o.SessionLength("employee"));
    }

    [Fact]
    public void Session_is_valid_within_24_hours_of_sign_in()
    {
        Assert.False(AuthOptions.SessionExpired(Now.AddHours(-23.9), Now, TimeSpan.FromHours(24)));
    }

    [Fact]
    public void Session_expires_after_24_hours_from_sign_in()
    {
        Assert.True(AuthOptions.SessionExpired(Now.AddHours(-24).AddSeconds(-1), Now, TimeSpan.FromHours(24)));
    }

    [Fact]
    public void A_former_30_day_cookie_is_refused_once_older_than_24_hours()
    {
        // issued 3 days ago with a 30-day expiry: the issue time decides, not the expiry the old cookie carries
        Assert.True(AuthOptions.SessionExpired(Now.AddDays(-3), Now, TimeSpan.FromHours(24)));
    }

    [Fact]
    public void A_cookie_without_an_issue_time_or_issued_in_the_future_is_refused()
    {
        Assert.True(AuthOptions.SessionExpired(null, Now, TimeSpan.FromHours(24)));
        Assert.True(AuthOptions.SessionExpired(Now.AddHours(2), Now, TimeSpan.FromHours(24)));
    }

    [Fact]
    public void Sign_in_requests_no_longer_accept_a_remember_flag()
    {
        Assert.Null(typeof(SLIC.Galleries.Api.Controllers.AuthController.PasswordRequest).GetProperty("Remember"));
        Assert.Null(typeof(SLIC.Galleries.Api.Controllers.AuthController.VerifyRequest).GetProperty("Remember"));
    }
}
