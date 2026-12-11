/**
 * Credential helpers for the DSH plugin.
 *
 * The API key lives in the DSH credential store as the reference
 * `TRUSTATS_DSH_KEY`; the MCP client row resolves it with
 * `${credential:TRUSTATS_DSH_KEY}`.  The management session token lives in a
 * `grant` record instead of a reference so it is never offered to the MCP
 * template expander.
 */

export const KEY_REF = 'TRUSTATS_DSH_KEY';
export const SESSION_RECORD = 'trustats-patent/session';

export function createCredentialStore(ctx) {
  const service = () => {
    const credentials = ctx.get('credentials');
    return credentials || null;
  };

  return {
    available() {
      return service() !== null;
    },

    async readSession() {
      const credentials = service();
      if (!credentials) return null;
      const record = await credentials.readRecord(SESSION_RECORD);
      const payload = record && record.kind === 'grant' ? record.payload : null;
      if (!payload || typeof payload.token !== 'string' || !payload.token) return null;
      return {
        token: payload.token,
        expires_at: typeof payload.expires_at === 'string' ? payload.expires_at : null,
        account_id: typeof payload.account_id === 'string' ? payload.account_id : null,
      };
    },

    async writeSession({ token, expires_at, account_id }) {
      const credentials = service();
      if (!credentials) throw new Error('当前安装没有可用的凭据服务。');
      await credentials.modifyRecord(SESSION_RECORD, async () => ({
        kind: 'grant',
        payload: { token, expires_at: expires_at || null, account_id: account_id || null },
      }));
    },

    async clearSession() {
      const credentials = service();
      if (credentials) await credentials.deleteRecord(SESSION_RECORD);
    },

    async setKey(key) {
      const credentials = service();
      if (!credentials) throw new Error('当前安装没有可用的凭据服务。');
      await credentials.set(KEY_REF, key);
    },

    async clearKey() {
      const credentials = service();
      if (credentials) await credentials.unset(KEY_REF);
    },

    async keyConfigured() {
      const credentials = service();
      if (!credentials) return false;
      const info = await credentials.describe(KEY_REF);
      return Boolean(info && info.configured);
    },

    async readKey() {
      const credentials = service();
      if (!credentials) return null;
      const hit = await credentials.resolve(KEY_REF);
      return hit && typeof hit.value === 'string' && hit.value ? hit.value : null;
    },
  };
}