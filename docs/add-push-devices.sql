-- Adds the table for the mobile app phone notifications. Safe to run twice. Run before the new backend goes live.
START TRANSACTION;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261223105505_AddPushDevices') THEN
    CREATE TABLE "PushDevices" (
        "Id" text NOT NULL,
        "Token" text NOT NULL,
        "BusinessId" text,
        "CustomerAccountId" text,
        "Language" text NOT NULL,
        "UpdatedAt" timestamp with time zone NOT NULL,
        CONSTRAINT "PK_PushDevices" PRIMARY KEY ("Id"),
        CONSTRAINT "FK_PushDevices_Businesses_BusinessId" FOREIGN KEY ("BusinessId") REFERENCES "Businesses" ("Id") ON DELETE CASCADE,
        CONSTRAINT "FK_PushDevices_CustomerAccounts_CustomerAccountId" FOREIGN KEY ("CustomerAccountId") REFERENCES "CustomerAccounts" ("Id") ON DELETE CASCADE
    );
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261223105505_AddPushDevices') THEN
    CREATE INDEX "IX_PushDevices_BusinessId" ON "PushDevices" ("BusinessId");
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261223105505_AddPushDevices') THEN
    CREATE INDEX "IX_PushDevices_CustomerAccountId" ON "PushDevices" ("CustomerAccountId");
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261223105505_AddPushDevices') THEN
    CREATE INDEX "IX_PushDevices_Token" ON "PushDevices" ("Token");
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261223105505_AddPushDevices') THEN
    INSERT INTO "__EFMigrationsHistory" ("MigrationId", "ProductVersion")
    VALUES ('20261223105505_AddPushDevices', '9.0.6');
    END IF;
END $EF$;
COMMIT;

