namespace BarberSaas.Api.Services;

// The platform's own WhatsApp number: one bridge session that belongs to no business. It sends
// customer login codes when the customer didn't come from a business page (or that business's bot
// couldn't send). Linked from the platform-admin dashboard. Business ids are GUIDs, so this name
// can't clash with one.
public static class PlatformWhatsApp
{
    public const string SessionId = "platform";
}
