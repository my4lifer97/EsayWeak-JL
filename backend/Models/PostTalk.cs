using System.ComponentModel.DataAnnotations;

namespace BarberSaas.Api.Models;

// A customer who likes a post. One row for each of them.
public class PostLike
{
    public string PostId { get; set; } = "";
    public string CustomerAccountId { get; set; } = "";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public BusinessPost Post { get; set; } = null!;
    public CustomerAccount CustomerAccount { get; set; } = null!;
}

// What someone wrote under a post. Everyone who sees the post sees it.
public class PostComment
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string PostId { get; set; } = "";
    // Null: written by the business itself.
    public string? CustomerAccountId { get; set; }
    public string Text { get; set; } = "";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public BusinessPost Post { get; set; } = null!;
    public CustomerAccount? CustomerAccount { get; set; }
}
