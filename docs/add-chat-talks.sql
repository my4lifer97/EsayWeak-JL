-- Adds asking to talk in the mobile app chat. Safe to run twice. Run before the new backend goes live, after add-chat-notices.sql.
START TRANSACTION;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261223190828_AddChatTalks') THEN
    CREATE TABLE "AppChatTalks" (
        "BusinessId" text NOT NULL,
        "CustomerAccountId" text NOT NULL,
        "AskedAt" timestamp with time zone NOT NULL,
        "OpenUntil" timestamp with time zone,
        CONSTRAINT "PK_AppChatTalks" PRIMARY KEY ("BusinessId", "CustomerAccountId"),
        CONSTRAINT "FK_AppChatTalks_Businesses_BusinessId" FOREIGN KEY ("BusinessId") REFERENCES "Businesses" ("Id") ON DELETE CASCADE,
        CONSTRAINT "FK_AppChatTalks_CustomerAccounts_CustomerAccountId" FOREIGN KEY ("CustomerAccountId") REFERENCES "CustomerAccounts" ("Id") ON DELETE CASCADE
    );
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261223190828_AddChatTalks') THEN
    CREATE INDEX "IX_AppChatTalks_CustomerAccountId" ON "AppChatTalks" ("CustomerAccountId");
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261223190828_AddChatTalks') THEN
    INSERT INTO "__EFMigrationsHistory" ("MigrationId", "ProductVersion")
    VALUES ('20261223190828_AddChatTalks', '9.0.6');
    END IF;
END $EF$;
COMMIT;


