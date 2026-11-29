/**
 * Re-wraps every document key under the active key-encryption key (KEK). No file is re-encrypted, so it is fast.
 * 1. Add the new key to SWASTHYA_KEKS and put it FIRST:  SWASTHYA_KEKS="k2:<new>,k1:<old>"
 * 2. Run: node --experimental-strip-types scripts/rotate-keys.mjs
 * 3. When it reports 0 remaining, the old key can be retired.
 */
import { rotateKeks } from '../server/services/uploadProcessing.ts';
import { runMigrations } from '../server/db.ts';
import { runEnterpriseMigrations } from '../server/migrations.ts';
runMigrations(); runEnterpriseMigrations();
console.log(JSON.stringify(rotateKeks()));
