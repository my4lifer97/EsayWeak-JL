using System.ComponentModel.DataAnnotations;

namespace BarberSaas.Api.Models;

// One message of the mobile app's direct chat between a customer and a business owner. Separate
// from ChatMessage, which is the WhatsApp conversation of a phone number: this one never leaves
// the app, so it needs no linked WhatsApp number and no open Inquiry chat. Also what the system says
// there about a booking (Kind, see AppChatNotices).
public class AppChatMessage
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string BusinessId { get; set; } = "";
    public string CustomerAccountId { get; set; } = "";
    // An automatic message: what happened (AppChatNotices.Texts). Null: a person wrote it. Its Text is
    // empty; each side reads it made from Details (JSON, AppChatDetails) in their own language.
    public string? Kind { get; set; }
    public string? AppointmentId { get; set; }
    public string? Details { get; set; }
    // True: the owner wrote it. False: the customer did.
    public bool FromOwner { get; set; }
    public string Text { get; set; } = "";
    // Whether the other side has opened it.
    public bool IsRead { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    // A photo or file sent with it; Text is then its caption (may be empty).
    public string? AttachmentId { get; set; }

    public Business Business { get; set; } = null!;
    public CustomerAccount CustomerAccount { get; set; } = null!;
    public ChatAttachment? Attachment { get; set; }
}
