-- Adds the automatic messages of the mobile app chat. Safe to run twice. Run before the new backend goes live, after add-push-devices.sql.
START TRANSACTION;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261223175909_AddChatNotices') THEN
    ALTER TABLE "CustomerAccounts" ADD "AppSeenAt" timestamp with time zone;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261223175909_AddChatNotices') THEN
    ALTER TABLE "Businesses" ADD "AppSeenAt" timestamp with time zone;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261223175909_AddChatNotices') THEN
    ALTER TABLE "AppChatMessages" ADD "AppointmentId" text;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261223175909_AddChatNotices') THEN
    ALTER TABLE "AppChatMessages" ADD "Details" text;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261223175909_AddChatNotices') THEN
    ALTER TABLE "AppChatMessages" ADD "Kind" text;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261223175909_AddChatNotices') THEN
    CREATE INDEX "IX_AppChatMessages_AppointmentId" ON "AppChatMessages" ("AppointmentId");
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261223175909_AddChatNotices') THEN
    INSERT INTO "__EFMigrationsHistory" ("MigrationId", "ProductVersion")
    VALUES ('20261223175909_AddChatNotices', '9.0.6');
    END IF;
END $EF$;
COMMIT;
