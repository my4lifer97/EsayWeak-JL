using System.Net.Http.Json;
using System.Text.Json;

namespace BarberSaas.Api.Services;

// Cardcom Low-Profile API v11 client. Tests use a fake ICardcomService instead.
//
// Endpoints and nesting were checked 2027-01-02 against https://secure.cardcom.solutions/swagger/v11/swagger.json,
// but never called: ExternalUniqTranId's place in the charge, and the whole flow, still need a run
// against the sandbox (Terminal 1000, card 4580000000000000, any future expiry, CVV 123) before
// real owners pay.
public class CardcomService(HttpClient http, IConfiguration config) : ICardcomService
{
    private const string BaseUrl = "https://secure.cardcom.solutions/api/v11";
    // Field names exactly as written here; the web default would send them in camelCase.
    private static readonly JsonSerializerOptions AsWritten = new() { PropertyNamingPolicy = null };

    private int Terminal => int.Parse(config["Cardcom:TerminalNumber"]!);
    private string ApiName => config["Cardcom:ApiName"]!;

    public Task<CardcomLowProfileCreateResult> CreateLowProfileAsync(CardcomLowProfileCreateParams p) =>
        PostAsync<CardcomLowProfileCreateResult>("LowProfile/Create", new
        {
            TerminalNumber = Terminal,
            ApiName,
            Operation = "ChargeAndCreateToken",
            p.Amount,
            ISOCoinId = 1, // ILS
            p.SuccessRedirectUrl,
            p.FailedRedirectUrl,
            p.WebHookUrl,
            p.ReturnValue,
            p.ProductName,
            Document = Document(p.PayerName, p.PayerEmail, p.ProductName, p.Amount),
        });

    public async Task<CardcomLowProfileResult> GetLowProfileResultAsync(string lowProfileId)
    {
        var r = await PostAsync<LpResult>("LowProfile/GetLpResult", new { TerminalNumber = Terminal, ApiName, LowProfileId = lowProfileId });
        var card = r.TokenInfo is { Token.Length: > 0, CardMonth: { } month, CardYear: { } year }
            ? $"{r.TokenInfo.Token}|{month:00}{year % 100:00}" : null;
        return new(r.ResponseCode, r.Description, lowProfileId, r.TranzactionId?.ToString(), card, r.TranzactionInfo?.Amount, r.ReturnValue);
    }

    public async Task<CardcomChargeResult> ChargeByTokenAsync(CardcomChargeParams p)
    {
        var card = p.CardToken.Split('|');
        var r = await PostAsync<ChargeResult>("Transactions/Transaction", new
        {
            TerminalNumber = Terminal,
            ApiName,
            Token = card[0],
            CardExpirationMMYY = card.ElementAtOrDefault(1),
            p.Amount,
            ISOCoinId = 1,
            ExternalUniqTranId = p.UniqueId,
            p.ProductName,
            Document = Document(p.PayerName, p.PayerEmail, p.ProductName, p.Amount),
        });
        return new(r.ResponseCode, r.Description, r.TranzactionId?.ToString());
    }

    // The receipt Cardcom makes and emails with the payment. Cardcom:DocumentType is Receipt for an
    // exempt dealer (osek patur, who may not issue a tax invoice), TaxInvoiceAndReceipt for an
    // authorised one; empty makes none.
    private object? Document(string name, string email, string product, decimal amount) =>
        config["Cardcom:DocumentType"] is not { Length: > 0 } type ? null : new
        {
            DocumentTypeToCreate = type,
            Name = name,
            Email = email,
            Products = new[] { new { Description = product, UnitCost = amount, Quantity = 1 } },
        };

    private async Task<T> PostAsync<T>(string path, object body)
    {
        var response = await http.PostAsJsonAsync($"{BaseUrl}/{path}", body, AsWritten);
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<T>())!;
    }

    private record LpResult(int ResponseCode, string? Description, JsonElement? TranzactionId, string? ReturnValue,
        LpToken? TokenInfo, LpTransaction? TranzactionInfo);
    private record LpToken(string? Token, int? CardMonth, int? CardYear);
    private record LpTransaction(decimal? Amount);
    private record ChargeResult(int ResponseCode, string? Description, JsonElement? TranzactionId);
}
