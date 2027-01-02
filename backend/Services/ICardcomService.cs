namespace BarberSaas.Api.Services;

public record CardcomLowProfileCreateParams(
    decimal Amount,
    string ProductName,
    string SuccessRedirectUrl,
    string FailedRedirectUrl,
    string WebHookUrl,
    string ReturnValue, // business.Id -- echoed back so the webhook can resolve the business directly
    string PayerName,   // for the receipt
    string PayerEmail);

public record CardcomLowProfileCreateResult(int ResponseCode, string? Description, string? LowProfileId, string? Url);

// CardToken: what a later charge needs, the gateway's token with the card's expiry ("token|MMYY").
public record CardcomLowProfileResult(
    int ResponseCode,
    string? Description,
    string LowProfileId,
    string? TranzactionId,
    string? CardToken,
    decimal? Amount,
    string? ReturnValue);

// UniqueId: one per business and month, so the gateway refuses to take the same month twice.
public record CardcomChargeParams(
    string CardToken, decimal Amount, string ProductName, string PayerName, string PayerEmail, string UniqueId);

public record CardcomChargeResult(int ResponseCode, string? Description, string? TranzactionId);

public interface ICardcomService
{
    Task<CardcomLowProfileCreateResult> CreateLowProfileAsync(CardcomLowProfileCreateParams p);
    Task<CardcomLowProfileResult> GetLowProfileResultAsync(string lowProfileId);
    Task<CardcomChargeResult> ChargeByTokenAsync(CardcomChargeParams p);
}
