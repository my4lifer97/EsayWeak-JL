using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace BarberSaas.Api.Services;

// Names and sizes of chat files, and whether a text shows anything.
public static class ChatFiles
{
    // All of a business's chat files together, per rolling 24 hours (QA run 5: unlimited files could
    // fill the shared database).
    public const long MaxInboundBytesPerBusinessPerDay = 500L * 1024 * 1024;

    // Direction marks and overrides: "invoice" + U+202E + "fdp.exe" shows as "invoiceexe.pdf" (QA run 5).
    private static readonly HashSet<char> BidiControls =
        ['\u061C', '\u200E', '\u200F', '\u202A', '\u202B', '\u202C', '\u202D', '\u202E', '\u2066', '\u2067', '\u2068', '\u2069',
         // and other invisible ones (zero-width space, line/paragraph separators, BOM, soft hyphen; QA run 6)
         '\u200B', '\u2028', '\u2029', '\u2060', '\uFEFF', '\u00AD',
         // Hangul fillers, which show as blank (QA run 7)
         '\u3164', '\u115F', '\u1160', '\uFFA0'];

    // Plus every other format or private-use character (U+180E, U+FFF9, U+E000...; QA run 7), but
    // not the zero-width joiner/non-joiner: Persian and Arabic-script names and emoji need them.
    // Checked per code point, not per UTF-16 char: tag characters (U+E0000...), plane-15 private
    // use and U+1D173 came in as surrogate pairs and were kept (QA run 9).
    // At least one character that shows: a zero-width space, direction marks or a blank Braille cell sent the
    // customer an empty message (QA run 11).
    public static bool HasVisibleText(string text) =>
        text.EnumerateRunes().Any(r => !IsHidden(r) && !Rune.IsWhiteSpace(r)
            && Rune.GetUnicodeCategory(r) is not (UnicodeCategory.NonSpacingMark or UnicodeCategory.EnclosingMark or UnicodeCategory.SpacingCombiningMark));

    private static bool IsHidden(Rune r)
    {
        var category = Rune.GetUnicodeCategory(r);
        return Rune.IsControl(r) || (r.IsBmp && BidiControls.Contains((char)r.Value))
            || category is UnicodeCategory.Format or UnicodeCategory.PrivateUse && r.Value is not (0x200C or 0x200D)
            // unassigned code points and non-characters (U+2065, U+FDD0) and the blank Braille cell (QA run 8)
            || category == UnicodeCategory.OtherNotAssigned || r.Value == 0x2800;
    }

    // Just the name (no path), without characters that break a download header, at most 120 long.
    public static string SafeFileName(string fileName)
    {
        var name = Path.GetFileName(fileName.Replace('\\', '/'));
        var kept = new StringBuilder();
        foreach (var r in name.EnumerateRunes())
        {
            if (IsHidden(r) || r.Value is '"' or '/' or ':' or '*' or '?' or '<' or '>' or '|') continue;
            // A mark needs a letter to sit on (QA run 10).
            if (IsMark(r) && (kept.Length == 0 || kept[^1] == '.' || char.IsWhiteSpace(kept[^1]))) continue;
            kept.Append(r.ToString());
        }
        // A joiner only joins two letters: at either end or next to a dot it just hides itself
        // ("<ZWJ>.pdf" showed as ".pdf", and 130 of them pushed the extension out; QA run 9).
        name = Regex.Replace(kept.ToString(), @"[\u200C\u200D]+(?=\.)|(?<=\.)[\u200C\u200D]+", "");
        // Every kind of space (QA run 10: a no-break space stayed). No trailing dots or spaces
        // ("a.pdf.", ". ."), and a name of only joiners or dots is no name (QA run 8).
        name = TrimStart(TrimEnd(name));
        // Nor one of only combining marks (a lone U+FE0F or U+0301; QA run 9).
        if (!name.EnumerateRunes().Any(r => !IsMark(r) && r.Value is not ('.' or ' ' or 0x200C or 0x200D)))
            name = "file";
        if (name.Length <= 120) return name;
        // A long "extension" ("a.<200 characters>") is just part of the name.
        var ext = Path.GetExtension(name);
        if (ext.Length > 20) ext = "";
        // The cut can leave a space or dot at its end (QA run 10).
        return TrimEnd(TextCut.Cut(name[..^ext.Length], 120 - ext.Length)) + ext;
    }

    private static string TrimStart(string name) => Regex.Replace(name, @"^[\s\u200C\u200D]+", "");
    private static string TrimEnd(string name) => Regex.Replace(name, @"[\s.\u200C\u200D]+$", "");

    private static bool IsMark(Rune r) =>
        Rune.GetUnicodeCategory(r) is UnicodeCategory.NonSpacingMark or UnicodeCategory.EnclosingMark or UnicodeCategory.SpacingCombiningMark;
}
