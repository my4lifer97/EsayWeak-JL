using System.Linq.Expressions;
using BarberSaas.Api.Models;

namespace BarberSaas.Api.Services;

// Whether a business takes new bookings (Business.AcceptsBookings). Trial end dates only count
// once subscriptions are open (BillingTerms): until then there's no way to subscribe, so every trial would end after its 30 days with
// nothing the owner could do (owner's decision, 2026-10-21).
public class BookingRules(BillingTerms terms)
{
    public bool TrialsEnforced => terms.TrialsEnforced(DateTime.UtcNow);

    public bool AcceptsBookings(Business business) => business.AcceptsBookings(DateTime.UtcNow, TrialsEnforced);

    public Expression<Func<Business, bool>> AcceptsBookingsQuery() => Business.AcceptsBookingsAt(DateTime.UtcNow, TrialsEnforced);
}
