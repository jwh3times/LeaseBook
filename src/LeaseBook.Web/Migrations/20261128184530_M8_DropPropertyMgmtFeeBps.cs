using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace LeaseBook.Web.Migrations
{
    /// <inheritdoc />
    public partial class M8_DropPropertyMgmtFeeBps : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // #785: no fee run ever read the property override (ADR-018 assesses owner equity at the
            // owner's default rate), so a stored value was silently ignored. Per-property fees return
            // with per-property equity decomposition (#310). DDL only: no row is rewritten.
            migrationBuilder.DropColumn(
                name: "mgmt_fee_bps",
                table: "properties");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "mgmt_fee_bps",
                table: "properties",
                type: "integer",
                nullable: true);
        }
    }
}
