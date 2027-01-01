using System.Text;

namespace BarberSaas.Api.Services;

// Builds the login username for an approved business owner: first name + the first two letters of
// the family name, lowercased, with any non-letters dropped. Jamel + Marie -> "jamelma".
//
// The caller is responsible for uniqueness — GenerateUniqueAsync walks "jamelma", "jamelma1",
// "jamelma2", ... against a caller-supplied "already taken?" check (a DB lookup) until one is free.
// Names may be in any language. A username is typed to sign in, so only English letters count; a name
// without enough of them (דנה לוי) takes the part of the email before the @ instead.
public static class UsernameGenerator
{
    public static string BaseUsername(string firstName, string familyName)
    {
        var first = LettersOnly(firstName);
        var family = LettersOnly(familyName);
        var familyPrefix = family.Length >= 2 ? family[..2] : family;
        return (first + familyPrefix).ToLowerInvariant();
    }

    public static async Task<string> GenerateUniqueAsync(
        string firstName, string familyName, string email, Func<string, Task<bool>> isTaken)
    {
        var root = BaseUsername(firstName, familyName);
        if (root.Length < 3) root = new string(email.Split('@')[0].ToLowerInvariant().Where(char.IsAsciiLetterOrDigit).Take(30).ToArray());
        if (root.Length < 3) root = "owner";

        if (!await isTaken(root)) return root;
        for (var n = 1; ; n++)
        {
            var candidate = $"{root}{n}";
            if (!await isTaken(candidate)) return candidate;
        }
    }

    private static string LettersOnly(string s)
    {
        var sb = new StringBuilder(s.Length);
        foreach (var c in s)
            if (char.IsAsciiLetter(c)) sb.Append(c);
        return sb.ToString();
    }
}
