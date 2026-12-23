-- Adds the table for the mobile app chat. Safe to run twice. Run before the new backend goes live.
START TRANSACTION;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261223001334_AddAppChat') THEN
    CREATE TABLE "AppChatMessages" (
        "Id" text NOT NULL,
        "BusinessId" text NOT NULL,
        "CustomerAccountId" text NOT NULL,
        "FromOwner" boolean NOT NULL,
        "Text" text NOT NULL,
        "IsRead" boolean NOT NULL,
        "CreatedAt" timestamp with time zone NOT NULL,
        "AttachmentId" text,
        CONSTRAINT "PK_AppChatMessages" PRIMARY KEY ("Id"),
        CONSTRAINT "FK_AppChatMessages_Businesses_BusinessId" FOREIGN KEY ("BusinessId") REFERENCES "Businesses" ("Id") ON DELETE CASCADE,
        CONSTRAINT "FK_AppChatMessages_ChatAttachments_AttachmentId" FOREIGN KEY ("AttachmentId") REFERENCES "ChatAttachments" ("Id") ON DELETE SET NULL,
        CONSTRAINT "FK_AppChatMessages_CustomerAccounts_CustomerAccountId" FOREIGN KEY ("CustomerAccountId") REFERENCES "CustomerAccounts" ("Id") ON DELETE CASCADE
    );
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261223001334_AddAppChat') THEN
    CREATE INDEX "IX_AppChatMessages_AttachmentId" ON "AppChatMessages" ("AttachmentId");
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261223001334_AddAppChat') THEN
    CREATE INDEX "IX_AppChatMessages_BusinessId_CustomerAccountId_CreatedAt" ON "AppChatMessages" ("BusinessId", "CustomerAccountId", "CreatedAt");
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261223001334_AddAppChat') THEN
    CREATE INDEX "IX_AppChatMessages_CustomerAccountId_CreatedAt" ON "AppChatMessages" ("CustomerAccountId", "CreatedAt");
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261223001334_AddAppChat') THEN
    INSERT INTO "__EFMigrationsHistory" ("MigrationId", "ProductVersion")
    VALUES ('20261223001334_AddAppChat', '9.0.6');
    END IF;
END $EF$;
COMMIT;

