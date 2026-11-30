// The push Edge Function as this checkout has it: what `npm run infra` deploys, and the hash of its source
// that infra records in the shared settings, so a release can tell whether the hosted function is this one.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const PUSH_FUNCTION = 'shoutan-push';
const PUSH_FILES = ['index.ts', 'push.ts'];

/** The function's files, as name and text, in the order they are deployed. */
export const pushFiles = () => PUSH_FILES.map((f) => [f, readFileSync(`supabase/functions/${PUSH_FUNCTION}/${f}`, 'utf8')]);

/** The hash of the function's source, as infra records it in `settings.push_source`. */
export const pushSource = () => createHash('sha256').update(JSON.stringify(pushFiles())).digest('hex');
