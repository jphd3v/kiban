// The Edge Function `shoutan-push`, deployed by `npm run infra`. The database calls it when a game
// gives a player the turn or an invitation (`notify_player`); push.ts does the work.
import { handle } from './push.ts';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (req: Request) => Promise<Response>): void;
};

/** The project's secret key: a newer `sb_secret_…` key when the project has one, else the service-role JWT. */
function serviceKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>;
    if (keys.default) return keys.default;
  } catch {
    // Not set in this project: the legacy key below.
  }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
}

Deno.serve((req) =>
  handle(req, {
    supabaseUrl: Deno.env.get('SUPABASE_URL') ?? '',
    serviceKey: serviceKey(),
    schema: Deno.env.get('SHOUTAN_SCHEMA') ?? '',
    pushSecret: Deno.env.get('SHOUTAN_PUSH_SECRET') ?? '',
    fcmKey: Deno.env.get('SHOUTAN_FCM_KEY') ?? '',
  }),
);
