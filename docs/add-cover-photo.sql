-- The owner's photo at the top of the business's page. Safe to run twice. Run after add-post-photos.sql and before the new backend goes live.
START TRANSACTION;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20270101111549_AddCoverPhoto') THEN
    ALTER TABLE "Businesses" ADD "CoverPhoto" text;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20270101111549_AddCoverPhoto') THEN
    INSERT INTO "__EFMigrationsHistory" ("MigrationId", "ProductVersion")
    VALUES ('20270101111549_AddCoverPhoto', '9.0.6');
    END IF;
END $EF$;
COMMIT;

