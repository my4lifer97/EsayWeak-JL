namespace BarberSaas.Api.Services;

// Looks at one picture (JPEG, PNG or WEBP) and says whether it may be shown.
public interface IPictureCheck
{
    bool Enabled { get; }
    // What is wrong with it ("sexual", "violence/graphic"...), or null when it is fine. Throws when it couldn't be checked.
    Task<string?> FindAsync(byte[] picture, string contentType, CancellationToken ct);
}
