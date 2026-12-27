declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    LOCAL_DEV_ADMIN_UID?: string;
    LOCAL_DEV_ADMIN_EMAIL?: string;
    /** Only set to "true" if deployed behind ChatGPT Sites trusted auth proxy. Leave unset on standalone Cloudflare Workers. */
    TRUST_CHATGPT_SITES_AUTH?: string;
  }
}
