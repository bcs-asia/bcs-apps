# bcs-logs: BCS YouTube log reports to GitHub

When a customer presses **Send logs to the developer** in BCS YouTube (iDrive 7), the car's service `bcs-youtube-d`
removes the account, video titles and video ids from its log, then posts it here. This Worker:

1. checks it is a real report (size, fields) and limits each car to 5 reports an hour,
2. saves the full log as `reports/YYYY-MM/<CODE>.txt` in the **private** repo `bcs-asia/bcs-logs`,
3. opens an issue there titled `Log <CODE> - app … / service … / <head-unit OS>` with the last 40 lines,
4. answers the car with the code. The car shows the code, so the customer can tell you which report is theirs.

The GitHub token is a Worker secret. It never goes to a car (a token on a car could be copied by anyone).

## One-time setup

1. Create a **private** repository `bcs-asia/bcs-logs` on GitHub (with a README so it has a branch).
2. Create a fine-grained token: GitHub → Settings → Developer settings → Fine-grained tokens. Resource owner
   `bcs-asia`, repository access **only** `bcs-asia/bcs-logs`, permissions **Contents: Read and write** and
   **Issues: Read and write**.
3. Deploy from this folder, on the same Cloudflare account as `bcs-stats`:

```
cd worker/bcs-logs
npx wrangler login
```

```
npx wrangler kv namespace create RATE
```

Paste the id it prints into `wrangler.toml` (the `[[kv_namespaces]]` block) and remove the `# ` in front of those
three lines.

```
npx wrangler secret put GITHUB_TOKEN
```

```
npx wrangler deploy
```

It must come up at `https://bcs-logs.bcs-asia.workers.dev` (the address in `id7/native/bcs-youtube-d/ytd.js`).
Check it:

```
curl https://bcs-logs.bcs-asia.workers.dev/
```

It answers `bcs-logs ok`.

## Day to day

- New reports appear as issues labelled `log-report` in `bcs-asia/bcs-logs`.
- To stop accepting reports, set `LOGS_CLOSED = "1"` in `wrangler.toml` and deploy again. Cars then show
  "Log reporting is closed for now".
- Test without a network: `node test/test.mjs`.
