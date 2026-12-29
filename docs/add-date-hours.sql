-- One date's own opening hours (the app's calendar). Safe to run twice. Run before the new backend goes live.
START TRANSACTION;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261227124210_AddDateHours') THEN
    CREATE TABLE "DateHours" (
        "Id" text NOT NULL,
        "BusinessId" text NOT NULL,
        "Date" date NOT NULL,
        "StartTime" text NOT NULL,
        "EndTime" text NOT NULL,
        "Breaks" text NOT NULL,
        CONSTRAINT "PK_DateHours" PRIMARY KEY ("Id"),
        CONSTRAINT "FK_DateHours_Businesses_BusinessId" FOREIGN KEY ("BusinessId") REFERENCES "Businesses" ("Id") ON DELETE CASCADE
    );
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261227124210_AddDateHours') THEN
    CREATE UNIQUE INDEX "IX_DateHours_BusinessId_Date" ON "DateHours" ("BusinessId", "Date");
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261227124210_AddDateHours') THEN
    INSERT INTO "__EFMigrationsHistory" ("MigrationId", "ProductVersion")
    VALUES ('20261227124210_AddDateHours', '9.0.6');
    END IF;
END $EF$;
COMMIT;

