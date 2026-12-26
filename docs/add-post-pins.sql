-- Lets an owner pin posts on their page. Safe to run twice. Run before the new backend goes live.
START TRANSACTION;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261226002307_AddPostPins') THEN
    ALTER TABLE "BusinessPosts" ADD "PinnedAt" timestamp with time zone;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261226002307_AddPostPins') THEN
    INSERT INTO "__EFMigrationsHistory" ("MigrationId", "ProductVersion")
    VALUES ('20261226002307_AddPostPins', '9.0.6');
    END IF;
END $EF$;
COMMIT;

