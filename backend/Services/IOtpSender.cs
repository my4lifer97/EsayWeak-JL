namespace BarberSaas.Api.Services;

// Sends a customer's sign-in code as a text message; text is the whole message.
public interface IOtpSender
{
    Task SendAsync(string phone, string text);
}
