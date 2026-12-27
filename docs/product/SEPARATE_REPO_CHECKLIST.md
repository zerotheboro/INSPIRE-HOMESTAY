# Separate repository and Cloudflare checklist

Use this checkout only as a new, independently owned repository and deployment.
Do not attach it to, modify, or deploy over the existing INSPIRE AI project, Worker,
DNS zone, or domain.

## Before first push

1. Create a new GitHub repository and do not add this checkout's remote until the
   repository owner has been confirmed.
2. Review `git diff`, ignored files, `.openai/hosting.json`, and all environment files.
   Never commit credentials or `.dev.vars*`, `.env*`, private keys, certificates,
   booking exports, CCCD images, or receipts.
3. Replace `inspire-homestay-REPLACE_ME` in `wrangler.production.jsonc` with a unique
   Worker name for this deployment.
4. Replace `REPLACE_WITH_CLOUDFLARE_D1_DATABASE_ID` after creating a D1 database in
   the intended Cloudflare account. Do not reuse a production database ID from another
   project unless explicitly approved.
5. Enable R2 only if required, create a private bucket, and review the application
   upload/retention behavior before binding it.

## Cloudflare setup

- Use a dedicated Cloudflare account/zone or obtain explicit ownership approval.
- Keep `TRUST_CHATGPT_SITES_AUTH=false` unless the standalone auth model is intentionally
  redesigned and reviewed.
- Keep custom-domain routes commented until DNS ownership and cutover approval are
  complete.
- Store Cloudflare API tokens in GitHub Actions secrets or the local secret store; do not
  put tokens in source or Wrangler variables.
- Prefer least-privilege tokens scoped to the intended account and resources.
- Do not run a deploy command until build and security review are complete.

## Dependency and release review

The lockfile is present, so use `npm ci` for reproducible installs only after
independent review. No package-manager or project command was run during the source
inspection. Before installation/build/deploy:

- review `package.json` and `package-lock.json`;
- run dependency auditing in a controlled environment;
- verify license/provenance and maintainership changes;
- test migrations and authentication on staging;
- confirm no existing INSPIRE AI project/domain is selected.
