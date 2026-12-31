namespace BarberSaas.Api.Models;

// A customer who can't write to this business in the app chat; the owner blocked them (AppChatService).
public class AppChatBlock
{
    public string BusinessId { get; set; } = "";
    public string CustomerAccountId { get; set; } = "";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public Business Business { get; set; } = null!;
    public CustomerAccount CustomerAccount { get; set; } = null!;
}
