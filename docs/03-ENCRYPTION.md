# Encryption Architecture

## What this is, and what it is not
Server-side encryption at rest with envelope keys. It is **not end-to-end encryption**. The server decrypts documents to show them to an authorised user, to run text extraction on upload, and (only if the patient agrees) to send text to the AI. Anyone who controls the running server process and its keys can read documents. The product pages say this plainly.

## Design
1. Each document gets its own random 256-bit data key (DEK).
2. The file is encrypted in 1 MiB chunks with AES-256-GCM. Each chunk has its own random IV. The authenticated data binds `docId | chunk index | last-chunk flag`, so chunks cannot be reordered, swapped between documents, or truncated without detection.
3. The DEK is wrapped (AES-256-GCM) by a key-encryption key (KEK) and stored in the database next to the KEK id. File format: `SWE1` header + chunks.
4. Download streams chunk by chunk, so a 2 GiB file never sits in memory. A bad chunk aborts the response: no plaintext is delivered after a failed check (tested: flipped byte, truncated file).
5. TOTP secrets are wrapped with the same KEK, bound to the user id.

## Key management
- `SWASTHYA_KEKS="id:base64,id:base64"`. First key is active. Keys are 32 bytes. 
- Rotation: add a new key first in the list, run `node --experimental-strip-types scripts/rotate-keys.mjs`. It re-wraps DEKs only (no file rewrite). When it reports zero remaining, retire the old key.
- Deleting a document hides it at once; after `DELETE_GRACE_DAYS` (default 7) the wrapped DEK is destroyed, which makes the stored bytes permanently unreadable (crypto-erasure). Backups taken before that still hold the wrapped key.
- Legacy plain files from before this change are encrypted at startup.

## Honest limits
- With env-var KEKs, the key lives in the server's environment. This protects against a stolen disk, a leaked backup, or a copied volume. It does not protect against a compromised running server.
- If no `SWASTHYA_KEKS` is set, a demo key file `data/.kek` is created beside the data. That protects nothing against someone who copies the whole data folder. **Production needs the env keys or a managed KMS.**
- Managed KMS (AWS KMS, GCP KMS, Vault) is a drop-in at the same two-method interface (wrap/unwrap). Not built because it needs an external paid account.
- SQLite database content (names, extracted text, notes) is not field-encrypted; only files and TOTP secrets are. Use encrypted volumes and encrypted backups for the DB.
- Transport encryption (TLS) is provided by the hosting platform.
- The cryptographic design has not been reviewed by a cryptographer.
