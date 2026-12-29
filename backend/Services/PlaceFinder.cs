using System.Globalization;
using System.Text.RegularExpressions;
using BarberSaas.Api.DTOs;

namespace BarberSaas.Api.Services;

// Where a business is, for "places near you". The owner's own point (Business.Latitude/Longitude)
// is used when there is one; otherwise the middle of their city, from the short list below. Nothing
// is looked up at an outside service.
public static partial class PlaceFinder
{
    public static bool IsPoint(double lat, double lng) =>
        double.IsFinite(lat) && double.IsFinite(lng) && Math.Abs(lat) <= 90 && Math.Abs(lng) <= 180;

    // Straight-line distance in km (haversine).
    public static double Km(double lat1, double lng1, double lat2, double lng2)
    {
        static double Rad(double d) => d * Math.PI / 180;
        var a = Math.Pow(Math.Sin(Rad(lat2 - lat1) / 2), 2)
            + Math.Cos(Rad(lat1)) * Math.Cos(Rad(lat2)) * Math.Pow(Math.Sin(Rad(lng2 - lng1) / 2), 2);
        return 6371 * 2 * Math.Asin(Math.Min(1, Math.Sqrt(a)));
    }

    // The point inside a full Google, Apple or Waze map link: "!3d32.79!4d34.98" (the pin itself),
    // "?q=32.79,34.98" or "@32.79,34.98" (the middle of the map). A short link carries none.
    public static (double Lat, double Lng)? FromMapUrl(string? url)
    {
        if (url is null) return null;
        url = Uri.UnescapeDataString(url);
        foreach (var pattern in new[] { PinPattern(), QueryPattern(), CentrePattern() })
        {
            var m = pattern.Match(url);
            if (!m.Success) continue;
            var lat = double.Parse(m.Groups[1].Value, CultureInfo.InvariantCulture);
            var lng = double.Parse(m.Groups[2].Value, CultureInfo.InvariantCulture);
            if (IsPoint(lat, lng)) return (lat, lng);
        }
        return null;
    }

    [GeneratedRegex(@"!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)")] private static partial Regex PinPattern();
    [GeneratedRegex(@"[?&](?:q|query|ll|sll|destination)=(-?\d{1,2}\.\d+),\s*\+?(-?\d{1,3}\.\d+)")] private static partial Regex QueryPattern();
    [GeneratedRegex(@"@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)")] private static partial Regex CentrePattern();

    public static (double Lat, double Lng)? OfCity(string? city) =>
        city is not null && ByName.TryGetValue(Key(city), out var at) ? at : null;

    // The closest town on the list, for telling a customer in words where they are. Null when none is near.
    public static MapPlaceDto? Nearest(double lat, double lng, string? lang)
    {
        var (names, cityLat, cityLng) = Cities.MinBy(c => Km(lat, lng, c.Lat, c.Lng));
        return Km(lat, lng, cityLat, cityLng) <= 15 ? new(NameIn(names, lang), cityLat, cityLng) : null;
    }

    // Towns whose name, in any of the languages, begins with what was typed.
    public static List<MapPlaceDto> Search(string text, string? lang)
    {
        var key = Key(text);
        return key.Length < 2 ? [] : Cities.Where(c => c.Names.Split('|').Any(n => Key(n).StartsWith(key)))
            .Select(c => new MapPlaceDto(NameIn(c.Names, lang), c.Lat, c.Lng)).Take(4).ToList();
    }

    // Every name of the towns that begin with what was typed, so "Hai" also finds those who wrote "חיפה".
    public static string[] NamesFrom(string text)
    {
        var key = Key(text);
        return key.Length < 2 ? [] : [.. Cities.Select(c => c.Names.Split('|')).Where(all => all.Any(n => Key(n).StartsWith(key))).SelectMany(all => all).Select(n => n.ToLowerInvariant())];
    }

    // Every way that town's name is written, in lower case; only the given one when it isn't on the list.
    // The city is free text, so a business in "Haifa" and one in "חיפה" are in the same place.
    public static string[] NamesOf(string city)
    {
        var key = Key(city);
        var same = Cities.FirstOrDefault(c => key != "" && c.Names.Split('|').Any(n => Key(n) == key)).Names?.Split('|') ?? [];
        return [.. same.Append(city.Trim()).Select(n => n.ToLowerInvariant()).Distinct()];
    }

    // The first of a town's names in the letters of that language.
    private static string NameIn(string names, string? lang)
    {
        var all = names.Split('|');
        return lang?.ToUpperInvariant() switch
        {
            "HE" => all.FirstOrDefault(n => n.Any(c => c is >= '\u05D0' and <= '\u05EA')),
            "AR" => all.FirstOrDefault(n => n.Any(c => c is >= '\u0621' and <= '\u064A')),
            _ => null,
        } ?? all[0];
    }

    // Letters only: "Tel-Aviv", "tel aviv" and "תל־אביב" are one place, and so are "מג'ד" and "מגד".
    private static string Key(string name) => new(name.Where(char.IsLetter).Select(char.ToLowerInvariant).ToArray());

    // Middle of each town, to about a kilometre. The city is free text, so each has the names people write.
    private static readonly (string Names, double Lat, double Lng)[] Cities =
    [
        ("Jerusalem|ירושלים|القدس|أورشليم", 31.778, 35.235), ("Tel Aviv|Tel Aviv Yafo|Tel Aviv-Jaffa|תל אביב|תל אביב יפו|تل أبيب|تل ابيب|تل أبيب يافا", 32.080, 34.781),
        ("Jaffa|Yafo|יפו|يافا", 32.052, 34.757), ("Haifa|חיפה|حيفا", 32.794, 34.990), ("Rishon LeZion|Rishon Lezion|ראשון לציון|ريشون لتسيون", 31.964, 34.804),
        ("Petah Tikva|Petach Tikva|פתח תקווה|פתח תקוה|بيتح تكفا", 32.087, 34.887), ("Ashdod|אשדוד|أشدود|اسدود", 31.804, 34.655), ("Netanya|נתניה|نتانيا", 32.328, 34.857),
        ("Beer Sheva|Be'er Sheva|Beersheba|באר שבע|بئر السبع", 31.252, 34.791), ("Bnei Brak|בני ברק|بني براك", 32.084, 34.834), ("Holon|חולון|حولون", 32.011, 34.774),
        ("Ramat Gan|רמת גן|رمات غان", 32.068, 34.824), ("Ashkelon|אשקלון|عسقلان", 31.669, 34.574), ("Rehovot|רחובות|رحوفوت", 31.894, 34.811), ("Bat Yam|בת ים|بات يام", 32.023, 34.750),
        ("Beit Shemesh|Bet Shemesh|בית שמש|بيت شيمش", 31.747, 34.988), ("Kfar Saba|Kfar Sava|כפר סבא|كفار سابا", 32.175, 34.907), ("Herzliya|הרצליה|هرتسليا", 32.162, 34.844),
        ("Hadera|חדרה|الخضيرة", 32.434, 34.919), ("Modiin|Modi'in|Modiin Maccabim Reut|מודיעין|מודיעין מכבים רעות|موديعين", 31.899, 35.010), ("Nazareth|נצרת|الناصرة|الناصره", 32.700, 35.303),
        ("Nof HaGalil|Upper Nazareth|נוף הגליל|נצרת עילית|نوف هجليل", 32.708, 35.318), ("Lod|לוד|اللد", 31.951, 34.888), ("Ramla|Ramle|רמלה|الرملة", 31.929, 34.866), ("Raanana|Ra'anana|רעננה|رعنانا", 32.184, 34.871),
        ("Rahat|רהט|رهط", 31.393, 34.754), ("Hod HaSharon|הוד השרון|هود هشارون", 32.150, 34.888), ("Givatayim|גבעתיים|جفعتايم", 32.071, 34.810), ("Kiryat Ata|קריית אתא|קרית אתא|كريات آتا", 32.806, 35.106),
        ("Kiryat Bialik|קריית ביאליק|קרית ביאליק|كريات بيالك", 32.828, 35.086), ("Kiryat Motzkin|קריית מוצקין|קרית מוצקין|كريات موتسكين", 32.837, 35.077), ("Kiryat Yam|קריית ים|קרית ים|كريات يام", 32.849, 35.068),
        ("Nesher|נשר|نيشر", 32.771, 35.040), ("Tirat Carmel|Tirat HaCarmel|טירת כרמל|טירת הכרמל|طيرة الكرمل", 32.760, 34.971), ("Nahariya|נהריה|نهاريا", 33.006, 35.095), ("Acre|Akko|Acco|עכו|عكا", 32.928, 35.076),
        ("Umm al-Fahm|Umm El Fahm|Um El Fahm|אום אל פחם|أم الفحم|ام الفحم", 32.517, 35.152), ("Kiryat Gat|קריית גת|קרית גת|كريات جات", 31.610, 34.764), ("Eilat|אילת|إيلات|ايلات", 29.558, 34.948),
        ("Ness Ziona|Nes Ziona|נס ציונה|نس تسيونا", 31.929, 34.799), ("Karmiel|כרמיאל|كرميئيل", 32.919, 35.296), ("Tiberias|טבריה|طبريا", 32.796, 35.530), ("Afula|עפולה|العفولة", 32.608, 35.289),
        ("Tayibe|Taibe|Taybe|טייבה|الطيبة", 32.266, 35.009), ("Tira|טירה|الطيرة", 32.234, 34.950), ("Qalansawe|קלנסווה|قلنسوة", 32.285, 34.983), ("Kafr Qasim|Kfar Qasem|כפר קאסם|כפר קסם|كفر قاسم", 32.114, 34.976),
        ("Jaljulia|ג'לג'וליה|جلجولية", 32.153, 34.952), ("Baqa al-Gharbiyye|Baqa|באקה אל גרבייה|باقة الغربية", 32.417, 35.040), ("Kafr Qara|Kfar Kara|כפר קרע|كفر قرع", 32.506, 35.054), ("Fureidis|Faradis|פוריידיס|פורדייס|פרדיס|الفريديس", 32.599, 34.953),
        ("Shefa-Amr|Shfaram|Shefaram|שפרעם|شفاعمرو", 32.806, 35.170), ("Tamra|טמרה|طمرة", 32.853, 35.198), ("Sakhnin|סח'נין|סכנין|سخنين", 32.864, 35.297), ("Arraba|Arrabe|עראבה|عرابة", 32.850, 35.339),
        ("Deir Hanna|דיר חנא|دير حنا", 32.862, 35.363), ("Maghar|Mghar|מג'אר|מע'אר|المغار", 32.890, 35.408), ("Kafr Kanna|Kfar Kana|כפר כנא|كفر كنا", 32.747, 35.339), ("Yafia|Yafa an-Naseriyye|יפיע|يافة الناصرة", 32.687, 35.275),
        ("Reineh|ריינה|الرينة", 32.724, 35.315), ("Iksal|אכסאל|إكسال|اكسال", 32.681, 35.324), ("Kafr Manda|כפר מנדא|كفر مندا", 32.811, 35.261), ("I'billin|Ibillin|אעבלין|عبلين", 32.824, 35.190),
        ("Majd al-Krum|מג'ד אל כרום|مجد الكروم", 32.921, 35.252), ("Kafr Yasif|כפר יאסיף|كفر ياسيف", 32.954, 35.163), ("Jadeidi-Makr|ג'דיידה מכר|الجديدة المكر", 32.935, 35.143), ("Yarka|ירכא|يركا", 32.957, 35.214),
        ("Daliyat al-Karmel|דאלית אל כרמל|دالية الكرمل", 32.693, 35.049), ("Yokneam|Yokneam Illit|יקנעם|יקנעם עילית|يوكنعام", 32.659, 35.110), ("Migdal HaEmek|מגדל העמק|مجدال هعيمق", 32.676, 35.240),
        ("Kiryat Shmona|קריית שמונה|קרית שמונה|كريات شمونة", 33.207, 35.570), ("Safed|Tzfat|צפת|صفد", 32.965, 35.496), ("Maalot-Tarshiha|Maalot|מעלות תרשיחא|מעלות|معلوت ترشيحا", 33.017, 35.272),
        ("Zikhron Yaakov|זכרון יעקב|زخرون يعقوب", 32.572, 34.954), ("Rosh HaAyin|ראש העין|رأس العين", 32.095, 34.957), ("Kiryat Ono|קריית אונו|קרית אונו|كريات أونو", 32.063, 34.855), ("Or Yehuda|אור יהודה|أور يهودا", 32.030, 34.853),
        ("Yavne|יבנה|يبنة", 31.878, 34.739), ("Gan Yavne|גן יבנה|جان يفنه", 31.787, 34.706), ("Dimona|דימונה|ديمونا", 31.069, 35.033), ("Arad|ערד|عراد", 31.259, 35.213), ("Sderot|שדרות|سديروت", 31.525, 34.596),
        ("Netivot|נתיבות|نتيفوت", 31.423, 34.589), ("Ofakim|אופקים|أوفاكيم", 31.314, 34.620),
    ];

    private static readonly Dictionary<string, (double, double)> ByName = Cities
        .SelectMany(c => c.Names.Split('|').Select(n => (Key: Key(n), At: (c.Lat, c.Lng))))
        .DistinctBy(x => x.Key).ToDictionary(x => x.Key, x => x.At);
}
