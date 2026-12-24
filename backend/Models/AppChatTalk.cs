namespace BarberSaas.Api.Models;

// The app chat's Inquiry mode: nobody writes freely there. The customer asks to talk, the owner
// approves, and only then can both write (AppChatService). No row: nothing was asked, or it ended.
public class AppChatTalk
{
    public string BusinessId { get; set; } = "";
    public string CustomerAccountId { get; set; } = "";
    public DateTime AskedAt { get; set; } = DateTime.UtcNow;
    // Null while the owner hasn't answered. Every message moves it on, as in the WhatsApp chats.
    public DateTime? OpenUntil { get; set; }

    public Business Business { get; set; } = null!;
    public CustomerAccount CustomerAccount { get; set; } = null!;
}
