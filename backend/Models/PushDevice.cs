using System.ComponentModel.DataAnnotations;

namespace BarberSaas.Api.Models;

// A phone that gets the mobile app's notifications for one signed-in side: BusinessId for an
// owner, CustomerAccountId for a customer. A phone signed in as both has one row for each.
public class PushDevice
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    // The phone's address at Firebase Cloud Messaging; it can change, and stops working when the
    // app is removed (PushDelivery then deletes the row).
    public string Token { get; set; } = "";
    public string? BusinessId { get; set; }
    public string? CustomerAccountId { get; set; }
    // The language chosen in the app on that phone: EN, AR or HE.
    public string Language { get; set; } = "HE";
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;

    public Business? Business { get; set; }
    public CustomerAccount? CustomerAccount { get; set; }
}
