# Posting jobs to One Thing

The One Thing study planner has a **Jobs** tab. A job finder adds jobs to it with one HTTP request. New jobs show up in the tab, and the phone gets a notification such as "4 new jobs found".

## What the job finder needs

| Setting | Value |
|---|---|
| `ONE_THING_URL` | The app's address, e.g. `https://<your-app>.vercel.app` (no trailing slash) |
| `ONE_THING_JOBS_KEY` | The `JOBS_KEY` from the app's server settings |

Keep both in the job finder's `.env` and never commit them. `JOBS_KEY` can only add jobs. It can't read or change anything else in the planner.

## The request

```
POST {ONE_THING_URL}/api/jobs/ingest
Authorization: Bearer {ONE_THING_JOBS_KEY}
Content-Type: application/json

{
  "jobs": [
    {
      "title":    "Frontend Developer Intern",        // required
      "company":  "Acme",
      "location": "Remote / Bengaluru",
      "url":      "https://example.com/jobs/123",     // must start with http(s)://, and is how a job is recognised
      "source":   "LinkedIn",
      "salary":   "₹25k / month",
      "posted":   "2 days ago",                       // free text, as the site shows it
      "applyBy":  "2026-12-20",                       // YYYY-MM-DD, optional
      "summary":  "Two or three lines on the role and why it fits.",
      "tags":     ["React", "TypeScript", "Internship"],  // up to 12
      "match":    82                                  // 0-100 fit score, optional
    }
  ],
  "notify": true                                      // optional, default true: send a phone notification for new jobs
}
```

Only `title` is required. Send up to 200 jobs per request.

The response:

```json
{ "added": 3, "updated": 5, "skipped": ["job 7: title is required"], "notified": 1 }
```

- **Duplicates are handled by the app.** A job is identified by its `url` (ignoring `?query` and `#hash`), or by title + company when it has no URL. Posting the same job again doesn't add a duplicate. It refreshes the fields you send, keeps the fields you leave out, and keeps the user's status (saved, applied or hidden). So each run can post everything it finds.
- **A bad job doesn't fail the batch.** It's listed in `skipped` and the rest are saved.
- `401` means the key is wrong. `503` means `JOBS_KEY` isn't set on the server.

## Example (Node 18+, no packages)

```js
// post-jobs.mjs: node post-jobs.mjs jobs.json
import { readFileSync } from 'node:fs';
const jobs = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const res = await fetch(`${process.env.ONE_THING_URL}/api/jobs/ingest`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.ONE_THING_JOBS_KEY}` },
  body: JSON.stringify({ jobs }),
});
console.log(res.status, await res.json());
```

## Example (curl)

```bash
curl -X POST "$ONE_THING_URL/api/jobs/ingest" \
  -H "Authorization: Bearer $ONE_THING_JOBS_KEY" \
  -H "Content-Type: application/json" \
  -d @jobs-payload.json
```
