using System.ComponentModel.DataAnnotations;

namespace BarberSaas.Api.Models;

// Stored as text (max 20 characters). DeleteAccount: an owner asking to delete their business account
// (Google Play requires a way to ask from inside the app); the platform admin carries it out.
public enum SupportTicketCategory { WhatsAppBot, Appointments, Account, Payment, Suggestion, Other, DeleteAccount }
public enum SupportTicketStatus { Open, Closed }

// A business owner's request for help from the platform admin (owner Support page). Opening one,
// and every owner reply on it, emails Support:Email; every admin note emails the owner. The admin
// sees and answers them on the platform admin's Support tickets page -- see SupportController.
public class SupportTicket
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string BusinessId { get; set; } = "";
    public SupportTicketCategory Category { get; set; }
    public string Subject { get; set; } = "";
    public SupportTicketStatus Status { get; set; } = SupportTicketStatus.Open;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    // Last message from either side; the lists sort by it.
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? ClosedAt { get; set; }

    public Business Business { get; set; } = null!;
    public List<SupportTicketMessage> Messages { get; set; } = [];

    // Short reference shown to both sides and in the email subjects ("#3F9A1C").
    public string Reference => Id[..6].ToUpperInvariant();
}

// One message on a ticket: the owner's first message and replies, or the admin's notes.
public class SupportTicketMessage
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string TicketId { get; set; } = "";
    public bool FromAdmin { get; set; }
    public string Text { get; set; } = "";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public SupportTicket Ticket { get; set; } = null!;
}
