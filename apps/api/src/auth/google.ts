import { Google } from "arctic";
import { z } from "zod";
import type { Config } from "../config.js";
import type { GoogleProfile } from "../repositories/auth.js";

export interface GoogleOAuth {
  authorizationUrl(state: string, verifier: string): string;
  exchange(code: string, verifier: string): Promise<GoogleProfile>;
}

const profileSchema = z.object({
  sub: z.string().min(1), email: z.email(), email_verified: z.literal(true),
  name: z.string().optional(), picture: z.url().optional(),
});

export function createGoogleOAuth(config: Config): GoogleOAuth | null {
  if (!config.GOOGLE_CLIENT_ID || !config.GOOGLE_CLIENT_SECRET) return null;
  const google = new Google(config.GOOGLE_CLIENT_ID, config.GOOGLE_CLIENT_SECRET,
    `${new URL(config.APP_URL).origin}/api/auth/google/callback`);
  return {
    authorizationUrl: (state, verifier) => google.createAuthorizationURL(state, verifier, ["openid", "email", "profile"]).toString(),
    async exchange(code, verifier) {
      const tokens = await google.validateAuthorizationCode(code, verifier);
      // Fetch verified claims from Google using the server-exchanged access token.
      const response = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
        headers: { Authorization: `Bearer ${tokens.accessToken()}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error("Google profile request failed");
      const p = profileSchema.parse(await response.json());
      return { googleId: p.sub, email: p.email, name: p.name ?? p.email, avatarUrl: p.picture ?? null };
    },
  };
}
