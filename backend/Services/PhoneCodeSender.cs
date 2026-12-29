using BarberSaas.Api.Models;

namespace BarberSaas.Api.Services;

// Gets a one-time code to a phone. Tries, in order: the given business's own WhatsApp bot, the
// platform's WhatsApp number (PlatformWhatsApp), then SMS when a provider is set (Sendy:ApiKey or
// Twilio:FromNumber).
public class PhoneCodeSender(IOtpSender otpSender, IWhatsAppSender whatsApp, IWhatsAppBridgeClient bridge, ILogger<PhoneCodeSender> log)
{
    // The channel and the sender name the person will see, or null when every one failed.
    // text(sender name, is SMS) writes the message.
    public async Task<(string Channel, string? From)?> SendAsync(string phone, Business? business, Func<string, bool, string> text)
    {
        if (business is not null)
        {
            try
            {
                await whatsApp.SendAsync(business, phone, text(business.Name, false));
                return ("whatsapp", business.Name);
            }
            catch (Exception ex) { log.LogWarning(ex, "Phone code: business {BusinessId} bot could not send", business.Id); }
        }
        try
        {
            await bridge.SendAsync(PlatformWhatsApp.SessionId, PhoneNormalizer.ToE164(phone), text(Brand.Name, false));
            return ("whatsapp", Brand.Name);
        }
        catch (Exception ex) { log.LogWarning(ex, "Phone code: the platform WhatsApp number could not send"); }
        if (otpSender is not DevOtpSender)
        {
            try
            {
                await otpSender.SendAsync(phone, text(Brand.Name, true));
                return ("sms", null);
            }
            catch (Exception ex) { log.LogWarning(ex, "Phone code: SMS send failed"); }
        }
        return null;
    }
}
