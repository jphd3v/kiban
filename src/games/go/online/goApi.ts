import { build } from '../../../config';
import type { Api } from '../../../net/api';
import { GoApi } from './api';

/** Go's backend on the shell's connection, in Go's own schema. */
export const goApi = (connection: Api): GoApi => connection.extend(GoApi, build.supabase?.gameSchemas.go);
