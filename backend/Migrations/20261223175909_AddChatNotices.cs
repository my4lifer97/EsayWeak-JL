using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace BarberSaas.Api.Migrations
{
    /// <inheritdoc />
    public partial class AddChatNotices : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTime>(
                name: "AppSeenAt",
                table: "CustomerAccounts",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "AppSeenAt",
                table: "Businesses",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "AppointmentId",
                table: "AppChatMessages",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Details",
                table: "AppChatMessages",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Kind",
                table: "AppChatMessages",
                type: "text",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_AppChatMessages_AppointmentId",
                table: "AppChatMessages",
                column: "AppointmentId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_AppChatMessages_AppointmentId",
                table: "AppChatMessages");

            migrationBuilder.DropColumn(
                name: "AppSeenAt",
                table: "CustomerAccounts");

            migrationBuilder.DropColumn(
                name: "AppSeenAt",
                table: "Businesses");

            migrationBuilder.DropColumn(
                name: "AppointmentId",
                table: "AppChatMessages");

            migrationBuilder.DropColumn(
                name: "Details",
                table: "AppChatMessages");

            migrationBuilder.DropColumn(
                name: "Kind",
                table: "AppChatMessages");
        }
    }
}
