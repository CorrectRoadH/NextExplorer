# Background file jobs

For a signed-in user on a local volume the client submits a whole selection to POST /api/files/jobs. A 202 response identifies the durable job. Closing the page before acknowledgement leaves submission uncertain. GET /api/files/jobs returns the owner's active and recent jobs. GET /api/files/jobs/:id returns detail and POST /api/files/jobs/:id/cancel requests cooperative cancellation. The task panel reconnects by polling. No cancel on HTTP disconnect. Share sessions and anonymous requests retain the foreground APIs.

The single application process owns the queue. Store job ID, owner, operation, bounded logical input, state, timestamps, progress and outcome in application SQLite. Never store session cookies or archive passwords. Use existing authorization and file services for delete, copy, move, ZIP creation and extraction. Password retries stay in memory. Recheck access and source identity at execution. Preserve explicit permanent choices per item, never escalate trash failures to permanent removal. Reject overlapping destructive paths. At most three jobs execute at once with bounded deletion concurrency. Cancellation stops new work and cannot undo finished items.

Queued jobs with verified unchanged targets may resume after restart. Interrupted in-flight mutations require review instead of replay. Any ambiguous identity, missing user or lost permission must stop the operation. Keep recent terminal records for a limited period. Existing streamed clients remain supported. Rollback requires draining jobs before reverting the app. The extra table can remain unused.

## Using background tasks

Open **Background tasks** in the sidebar to see active operations and up to 40 recent records from the last 24 hours. Check that the operation has been accepted before leaving the page. Use **Cancel** to stop remaining work. If a job was interrupted, inspect both the source and destination before submitting a new operation.

A selection can contain up to 20,000 items within the configured JSON body limit. The server accepts at most 16 outstanding jobs per user and 64 across the instance. Each background deletion uses at most two removal workers, subject to the configured bulk deletion concurrency. The service checks filesystem identity using the real path, device, inode and birth time, plus change time for sources. It rejects symlink entries and overlapping selections. The check occurs before execution. It cannot prevent concurrent external writes. Avoid changing the same tree through other applications while a job is running.
