CREATE TYPE "public"."client_kind" AS ENUM('web', 'mobile');--> statement-breakpoint
CREATE TYPE "public"."oauth_purpose" AS ENUM('login', 'connection');--> statement-breakpoint
CREATE TABLE "oauth_states" (
	"state_hash" text PRIMARY KEY NOT NULL,
	"purpose" "oauth_purpose" NOT NULL,
	"provider" text NOT NULL,
	"client" "client_kind" NOT NULL,
	"code_verifier" text NOT NULL,
	"nonce" text,
	"user_id" uuid,
	"accepted_terms" boolean DEFAULT false NOT NULL,
	"browser_binding_hash" text,
	"client_code_challenge" text,
	"client_state" text,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "oauth_states_owner" CHECK (("oauth_states"."purpose" = 'connection') = ("oauth_states"."user_id" IS NOT NULL)),
	CONSTRAINT "oauth_states_nonce" CHECK (("oauth_states"."purpose" = 'login') = ("oauth_states"."nonce" IS NOT NULL)),
	CONSTRAINT "oauth_states_terms_on_login" CHECK ("oauth_states"."purpose" = 'login' OR NOT "oauth_states"."accepted_terms"),
	CONSTRAINT "oauth_states_web_binding" CHECK (("oauth_states"."client" = 'web') = ("oauth_states"."browser_binding_hash" IS NOT NULL)),
	CONSTRAINT "oauth_states_mobile_pkce" CHECK (("oauth_states"."client" = 'mobile') = ("oauth_states"."client_code_challenge" IS NOT NULL)),
	CONSTRAINT "oauth_states_mobile_state" CHECK ("oauth_states"."client" = 'mobile' OR "oauth_states"."client_state" IS NULL)
);
--> statement-breakpoint
CREATE TABLE "oidc_exchange_codes" (
	"code_hash" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"code_challenge" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "terms_accepted_at" timestamp with time zone NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "terms_version" text NOT NULL;--> statement-breakpoint
ALTER TABLE "oauth_states" ADD CONSTRAINT "oauth_states_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oidc_exchange_codes" ADD CONSTRAINT "oidc_exchange_codes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "oauth_states_expires_at" ON "oauth_states" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "oidc_exchange_codes_expires_at" ON "oidc_exchange_codes" USING btree ("expires_at");