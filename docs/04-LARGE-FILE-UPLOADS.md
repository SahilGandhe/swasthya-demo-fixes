# Large File Upload Architecture

## Flow
1. `POST /api/uploads` declares file name, type, size, chunk size (8 MiB default, 1-16 MiB). Server checks role/consent access, size limit (2 GiB), patient quota (10 GiB), free disk, open-session cap, and returns a session id with the chunk count.
2. `PUT /api/uploads/:id/chunks/:n` sends raw bytes with `X-Chunk-SHA256`. The server checks length and hash, writes to a private temp folder, and records the chunk. Safe to retry: the same chunk can be sent again.
3. `GET /api/uploads/:id` returns which chunks the server already has. The browser uses it to resume after a dropped connection, a page reload or a pause.
4. `POST /api/uploads/:id/complete` sends a tree hash (SHA-256 over the chunk hashes). The server checks every chunk is present and the hash matches, then queues a background job.
5. The job (SQLite queue, in-process worker) streams the chunks once: detect type by signature, scan, extract text/OCR where supported, encrypt, write `<docId>.enc`, create the document record, wipe the temp files. Status goes `uploading, processing, ready` or `failed` with a plain reason.
6. `DELETE /api/uploads/:id` cancels and wipes temp data. Abandoned sessions expire after 24 h and are cleaned up.

## Browser
- Pause, resume, cancel, progress bar, automatic retry with backoff (up to 6 attempts), resume from stored session when the same file is chosen again.
- Per-chunk SHA-256 is computed in the browser with Web Crypto.

## Tested
- 3.5 MB PDF with simulated mid-chunk network aborts and a mid-upload status check (resume).
- 1100 MB file in 8 MiB chunks with three simulated drops: completed, downloaded, SHA-256 identical to the original, encrypted size = plaintext + framing only. Whole run about 30 s on the test machine (local loopback, no real network).
- Wrong checksum, wrong size, missing chunks, over-limit size are refused.

## Limits and what needs configuring
- Chunks and encrypted files live on the server disk. On the current free Railway setup the disk is wiped on redeploy and size is limited: a persistent volume is needed for any real use (paid, your decision).
- Direct-to-object-storage upload (S3/R2 presigned multipart) would remove the server disk from the path. Needs a storage account (external). The session/chunk protocol was kept the same so it can be swapped in.
- The job queue and worker run inside the one server process. A crash during processing leaves the job to be retried on restart; a multi-server setup needs a real queue (Redis or similar).
- DICOM is accepted by signature; there is no DICOM viewer.
- Browser memory: the uploader reads one chunk at a time.
