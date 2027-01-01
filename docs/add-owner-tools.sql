START TRANSACTION;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20270101192308_AddOwnerTools') THEN
    ALTER TABLE "Customers" ADD "OwnerNotes" text;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20270101192308_AddOwnerTools') THEN
    ALTER TABLE "Businesses" ADD "CancelHoursBefore" integer;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20270101192308_AddOwnerTools') THEN
    ALTER TABLE "Businesses" ADD "CommentsSeenAt" timestamp with time zone NOT NULL DEFAULT (CURRENT_TIMESTAMP);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20270101192308_AddOwnerTools') THEN
    ALTER TABLE "Appointments" ADD "NoShow" boolean NOT NULL DEFAULT FALSE;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20270101192308_AddOwnerTools') THEN
    INSERT INTO "__EFMigrationsHistory" ("MigrationId", "ProductVersion")
    VALUES ('20270101192308_AddOwnerTools', '9.0.6');
    END IF;
END $EF$;
COMMIT;

