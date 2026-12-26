-- Adds what the business pages in the mobile app need: posts, Instagram, WhatsApp button, map point. Safe to run twice. Run before the new backend goes live.
START TRANSACTION;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261225234545_AddBusinessPage') THEN
    ALTER TABLE "Businesses" ADD "Instagram" text;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261225234545_AddBusinessPage') THEN
    ALTER TABLE "Businesses" ADD "Latitude" double precision;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261225234545_AddBusinessPage') THEN
    ALTER TABLE "Businesses" ADD "Longitude" double precision;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261225234545_AddBusinessPage') THEN
    ALTER TABLE "Businesses" ADD "PublicWhatsApp" text;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261225234545_AddBusinessPage') THEN
    CREATE TABLE "BusinessPosts" (
        "Id" text NOT NULL,
        "BusinessId" text NOT NULL,
        "IsVideo" boolean NOT NULL,
        "Url" text NOT NULL,
        "CoverUrl" text,
        "Caption" text,
        "SizeBytes" bigint NOT NULL,
        "CreatedAt" timestamp with time zone NOT NULL,
        CONSTRAINT "PK_BusinessPosts" PRIMARY KEY ("Id"),
        CONSTRAINT "FK_BusinessPosts_Businesses_BusinessId" FOREIGN KEY ("BusinessId") REFERENCES "Businesses" ("Id") ON DELETE CASCADE
    );
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261225234545_AddBusinessPage') THEN
    CREATE INDEX "IX_BusinessPosts_BusinessId_CreatedAt" ON "BusinessPosts" ("BusinessId", "CreatedAt");
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261225234545_AddBusinessPage') THEN
    INSERT INTO "__EFMigrationsHistory" ("MigrationId", "ProductVersion")
    VALUES ('20261225234545_AddBusinessPage', '9.0.6');
    END IF;
END $EF$;
COMMIT;

