using System.ComponentModel.DataAnnotations;

namespace BarberSaas.Api.Models;

public class CustomerAccount
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string Phone { get; set; } = "";
    public string Name { get; set; } = "";
    public string FamilyName { get; set; } = "";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    // "HE"/"AR"/"EN" -- the language the WhatsApp chatbot last replied to this phone in (any
    // business; see WhatsAppController.RememberCustomerLanguage). Messages we send on our own
    // initiative, like the waitlist "slot opened up" one, go out in it. Null until the chatbot
    // has answered them once; callers then fall back to the business's language.
    public string? LastMessageLanguage { get; set; }

    // When the mobile app last loaded their chats (to the day). Someone who uses the app is told things
    // there, not on WhatsApp (AppChatNotices.UsesApp).
    public DateTime? AppSeenAt { get; set; }

    public ICollection<Customer> Profiles { get; set; } = [];
    public ICollection<Follow> Follows { get; set; } = [];
    public ICollection<WaitlistEntry> WaitlistEntries { get; set; } = [];
    public ICollection<Review> Reviews { get; set; } = [];
}
