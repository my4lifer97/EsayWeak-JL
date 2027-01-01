using System.ComponentModel.DataAnnotations;

namespace BarberSaas.Api.Models;

// A photo or video the owner shares on their page in the app. The file itself is under
// wwwroot/uploads/posts/{BusinessId}, like the logo and the gallery.
public class BusinessPost
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string BusinessId { get; set; } = "";
    public bool IsVideo { get; set; }
    public string Url { get; set; } = "";
    // The other photos and videos of a post with several, in their order; Url is the first. A video is known by its
    // ending (.mp4, .webm: PostMedia.VideoExtensionAsync). Null when there is only the first.
    public List<string>? MoreUrls { get; set; }
    // A still picture of a video, made on the phone before it is sent. Null when that failed.
    public string? CoverUrl { get; set; }
    public string? Caption { get; set; }
    // All its files together, for the business's total (PostMedia.MaxBytesPerBusiness).
    public long SizeBytes { get; set; }
    // Pinned posts stand first, the last one pinned on top.
    public DateTime? PinnedAt { get; set; }
    // The owner closed comments under this one (Business.CommentsOff closes them under all).
    public bool CommentsOff { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public Business Business { get; set; } = null!;
    public ICollection<PostLike> Likes { get; set; } = [];
    public ICollection<PostComment> Comments { get; set; } = [];
}
