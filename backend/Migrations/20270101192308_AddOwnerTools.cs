using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace BarberSaas.Api.Migrations
{
    /// <inheritdoc />
    public partial class AddOwnerTools : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "OwnerNotes",
                table: "Customers",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "CancelHoursBefore",
                table: "Businesses",
                type: "integer",
                nullable: true);

            // Now: comments from before this are not counted as new.
            migrationBuilder.AddColumn<DateTime>(
                name: "CommentsSeenAt",
                table: "Businesses",
                type: "timestamp with time zone",
                nullable: false,
                defaultValueSql: "CURRENT_TIMESTAMP");

            migrationBuilder.AddColumn<bool>(
                name: "NoShow",
                table: "Appointments",
                type: "boolean",
                nullable: false,
                defaultValue: false);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "OwnerNotes",
                table: "Customers");

            migrationBuilder.DropColumn(
                name: "CancelHoursBefore",
                table: "Businesses");

            migrationBuilder.DropColumn(
                name: "CommentsSeenAt",
                table: "Businesses");

            migrationBuilder.DropColumn(
                name: "NoShow",
                table: "Appointments");
        }
    }
}
