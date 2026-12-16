# Background inspection and handover reports

## When staff can leave

Keep the page open through the final draft backup and signature upload. The server checks that the signature exists under this report, then saves the submission and creates a task in one Firestore transaction. The updated app shows **You can lock your phone or close this page** only after the queue acknowledgement or a status check confirming acceptance. If the connection drops, reopen the saved report to check its status. A repeated submission cannot claim an active or published report.

The progress view counts original photos saved to the package, including marketing photos. The initial estimate uses the size and count of the uploaded files. A starting assumption of 600 seconds per decimal GB, half a second per photo and 30 seconds for finishing work approximates a previous 244-photo, 1.15 GB handover. Unknown sizes use 4.7 MB per photo. Observed processing pace replaces the initial estimate over the first 64 photos. The estimate excludes upload time. Reaching zero leaves the report in progress until the server confirms completion.

## Rollout

1. Deploy the draft and status endpoints, Storage rules, `generateEverhomesReportTask` and `sweepStaleEverhomesReports` before enabling new submissions. Keep `everhomesReportTasks`, the report's recovery snapshot and regeneration job documents private. The worker needs the Resend secret, Firestore access, Storage read, write, compose and delete permissions, and permission to sign URLs.
2. Verify that the Firestore create trigger is active on the default database and the five-minute maintenance schedule is enabled. Confirm that a synthetic job in a non-production environment reaches a worker and can create a composite object. The emulator tests supply events directly and simulate Storage and email.
3. Roll out the updated client, generation and regeneration endpoints together with the corresponding activity, resend, upload and deletion safeguards. Old tabs using the fixed signature filename and a download URL enter their existing status check on a conflict response. The new client supports both synchronous completion and HTTP 202 acceptance.
4. Check an authorised synthetic report through acceptance, progress, closing and reopening the page, publication, download and delivery. Confirm a single delivery per intended recipient. During rollback, keep the worker, status endpoints and maintenance schedule available until all accepted jobs have finished.

## Recovery

Each task claims its own ID transactionally. It saves up to 16 original photos and their PDF previews before advancing the cursor. The last task creates the PDF and ZIP index, then uses [Cloud Storage composition](https://cloud.google.com/storage/docs/composing-objects) in groups of at most 32 objects. Packages above 4 GiB use ZIP64 offsets. A PDF above 25 MiB is linked in the email to leave room for [attachment encoding](https://resend.com/docs/dashboard/emails/attachments).

The HTTP functions allow up to 60 minutes. Initial submission normally returns as soon as the job has been queued. Each [Firestore event](https://firebase.google.com/docs/functions/firestore-events) has a separate nine-minute worker budget. Maintenance replaces a task after 10½ minutes without a claim or checkpoint, with at most three retries per step. A report can span multiple hours while making progress. Admin regeneration still restores a previous ZIP within the 60-minute HTTP request before queuing the new job.

A failed first submission preserves the editable draft and its photos. Failed regeneration keeps the previous publication available. Once publication reserves email delivery, an interrupted worker leaves the published files available with delivery marked unconfirmed. Check provider activity before considering any manual resend. Never resubmit an already published report to repair its status.

## Local checks

Run `npm run build` for unit tests, schema validation and bundling. With a local Firestore emulator configured for project `demo-mxn-handover`, run the following in PowerShell, substituting the local port as needed.

```powershell
$env:FIRESTORE_EMULATOR_HOST = '127.0.0.1:18217'
$env:METADATA_SERVER_DETECTION = 'none'
node --test --test-timeout=100000 tests/emulator/everhomes-generation.test.mjs
```

These checks use synthetic reports, real Firestore transactions, PDF rendering and ZIP parsing, with in-memory Storage and simulated delivery. Production throughput, Eventarc delivery, IAM permissions and provider delivery require separate environment verification.
