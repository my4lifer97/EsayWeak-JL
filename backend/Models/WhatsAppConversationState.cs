using System.ComponentModel.DataAnnotations;

namespace BarberSaas.Api.Models;

// Where a customer was in a conversation with the WhatsApp chatbot, which was removed on
// 2027-01-02. No new rows; kept so the table stays as it is.
public class WhatsAppConversationState
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string BusinessId { get; set; } = "";
    public string Phone { get; set; } = "";
    public string Language { get; set; } = "EN";
    public string? HistoryJson { get; set; }
    public int InvalidAttempts { get; set; }
    public bool AwaitingBookingCompletion { get; set; }
    public string ChatbotMode { get; set; } = "Booking";
    public bool InquiryNotified { get; set; }
    public string? ShownItemIds { get; set; }
    public DateTime ExpiresAt { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public Business Business { get; set; } = null!;
}
