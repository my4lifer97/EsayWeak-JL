using System.ComponentModel.DataAnnotations;

namespace BarberSaas.Api.Models;

// What customers wrote to the owner through the WhatsApp chatbot, which was removed on 2027-01-02.
// No new rows; the old ones are kept.
public class ChatbotInquiry
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string BusinessId { get; set; } = "";
    public string CustomerPhone { get; set; } = "";
    // WhatsApp's inbound "ProfileName" -- null when it wasn't supplied.
    public string? CustomerName { get; set; }
    public string Message { get; set; } = "";
    public bool IsRead { get; set; } = false;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public Business Business { get; set; } = null!;
}
