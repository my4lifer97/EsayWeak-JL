-- A picture of its own for every service, and the ready pictures the platform admin adds to the gallery. Only adds; safe to run twice.
-- Run before the new backend goes live.
START TRANSACTION;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20270101195225_AddServicePictures') THEN
    ALTER TABLE "Items" ADD "Photo" text;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20270101195225_AddServicePictures') THEN
    CREATE TABLE "ReadyPictures" (
        "Id" text NOT NULL,
        "Url" text NOT NULL,
        "CreatedAt" timestamp with time zone NOT NULL,
        CONSTRAINT "PK_ReadyPictures" PRIMARY KEY ("Id")
    );
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20270101195225_AddServicePictures') THEN
    INSERT INTO "__EFMigrationsHistory" ("MigrationId", "ProductVersion")
    VALUES ('20270101195225_AddServicePictures', '9.0.6');
    END IF;
END $EF$;
COMMIT;

