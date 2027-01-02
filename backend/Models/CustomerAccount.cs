using System.ComponentModel.DataAnnotations;

namespace BarberSaas.Api.Models;

public class CustomerAccount
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string Phone { get; set; } = "";
    public string Name { get; set; } = "";
    public string FamilyName { get; set; } = "";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    // "HE"/"AR"/"EN" -- the language this customer used with the WhatsApp chatbot (removed on
    // 2027-01-02, so nothing sets it any more). Messages to them go out in it; null for everyone
    // else, and callers then use the business's language.
    public string? LastMessageLanguage { get; set; }

    // When the mobile app last loaded their chats (to the day). Someone who uses the app is told things
    // there, not on WhatsApp (AppChatNotices.UsesApp).
    public DateTime? AppSeenAt { get; set; }

    public ICollection<Customer> Profiles { get; set; } = [];
    public ICollection<Follow> Follows { get; set; } = [];
    public ICollection<WaitlistEntry> WaitlistEntries { get; set; } = [];
    public ICollection<Review> Reviews { get; set; } = [];
}
