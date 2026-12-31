-- Likes and comments under posts, and the owner's switches for comments. Safe to run twice. Run before the new backend goes live.
START TRANSACTION;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261231130034_AddPostTalk') THEN
    ALTER TABLE "BusinessPosts" ADD "CommentsOff" boolean NOT NULL DEFAULT FALSE;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261231130034_AddPostTalk') THEN
    ALTER TABLE "Businesses" ADD "CommentsOff" boolean NOT NULL DEFAULT FALSE;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261231130034_AddPostTalk') THEN
    CREATE TABLE "PostComments" (
        "Id" text NOT NULL,
        "PostId" text NOT NULL,
        "CustomerAccountId" text,
        "Text" text NOT NULL,
        "CreatedAt" timestamp with time zone NOT NULL,
        CONSTRAINT "PK_PostComments" PRIMARY KEY ("Id"),
        CONSTRAINT "FK_PostComments_BusinessPosts_PostId" FOREIGN KEY ("PostId") REFERENCES "BusinessPosts" ("Id") ON DELETE CASCADE,
        CONSTRAINT "FK_PostComments_CustomerAccounts_CustomerAccountId" FOREIGN KEY ("CustomerAccountId") REFERENCES "CustomerAccounts" ("Id") ON DELETE CASCADE
    );
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261231130034_AddPostTalk') THEN
    CREATE TABLE "PostLikes" (
        "PostId" text NOT NULL,
        "CustomerAccountId" text NOT NULL,
        "CreatedAt" timestamp with time zone NOT NULL,
        CONSTRAINT "PK_PostLikes" PRIMARY KEY ("PostId", "CustomerAccountId"),
        CONSTRAINT "FK_PostLikes_BusinessPosts_PostId" FOREIGN KEY ("PostId") REFERENCES "BusinessPosts" ("Id") ON DELETE CASCADE,
        CONSTRAINT "FK_PostLikes_CustomerAccounts_CustomerAccountId" FOREIGN KEY ("CustomerAccountId") REFERENCES "CustomerAccounts" ("Id") ON DELETE CASCADE
    );
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261231130034_AddPostTalk') THEN
    CREATE INDEX "IX_PostComments_CustomerAccountId" ON "PostComments" ("CustomerAccountId");
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261231130034_AddPostTalk') THEN
    CREATE INDEX "IX_PostComments_PostId_CreatedAt" ON "PostComments" ("PostId", "CreatedAt");
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261231130034_AddPostTalk') THEN
    CREATE INDEX "IX_PostLikes_CustomerAccountId" ON "PostLikes" ("CustomerAccountId");
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261231130034_AddPostTalk') THEN
    INSERT INTO "__EFMigrationsHistory" ("MigrationId", "ProductVersion")
    VALUES ('20261231130034_AddPostTalk', '9.0.6');
    END IF;
END $EF$;
COMMIT;

