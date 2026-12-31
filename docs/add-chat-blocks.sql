-- Customers an owner blocked in the app chat. Safe to run twice. Run before the new backend goes live.
START TRANSACTION;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261231092212_AddChatBlocks') THEN
    CREATE TABLE "AppChatBlocks" (
        "BusinessId" text NOT NULL,
        "CustomerAccountId" text NOT NULL,
        "CreatedAt" timestamp with time zone NOT NULL,
        CONSTRAINT "PK_AppChatBlocks" PRIMARY KEY ("BusinessId", "CustomerAccountId"),
        CONSTRAINT "FK_AppChatBlocks_Businesses_BusinessId" FOREIGN KEY ("BusinessId") REFERENCES "Businesses" ("Id") ON DELETE CASCADE,
        CONSTRAINT "FK_AppChatBlocks_CustomerAccounts_CustomerAccountId" FOREIGN KEY ("CustomerAccountId") REFERENCES "CustomerAccounts" ("Id") ON DELETE CASCADE
    );
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261231092212_AddChatBlocks') THEN
    CREATE INDEX "IX_AppChatBlocks_CustomerAccountId" ON "AppChatBlocks" ("CustomerAccountId");
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261231092212_AddChatBlocks') THEN
    INSERT INTO "__EFMigrationsHistory" ("MigrationId", "ProductVersion")
    VALUES ('20261231092212_AddChatBlocks', '9.0.6');
    END IF;
END $EF$;
COMMIT;
