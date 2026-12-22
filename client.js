/**
 * TruStats patent intelligence — DSH Client plugin.
 *
 * A Settings section that owns the account, website membership and device credentials.
 * It talks only to the Host plugin's loopback routes under /trustats-patent.
 * Secrets never reach this module: the Host writes the API key into the
 * credential store and returns status only.
 */

window.__ModuleLoader__.load({
  id: 'dsh-trustats-patent',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const NS = 'trustats-patent';

    function deviceAuthorizationUrl(login) {
      try {
        const url = new URL(login.verification_uri_complete || login.verification_uri);
        const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
        if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) return null;
        if (url.username || url.password || url.pathname !== '/dsh/device') return null;
        if (!url.searchParams.has('code') && /^[2-9A-HJ-NP-Z]{8}$/.test(login.user_code ?? '')) {
          url.searchParams.set('code', login.user_code);
        }
        return url.href;
      } catch {
        return null;
      }
    }

    const zh = {
      nav: '全量专利情报',
      title: '全量专利情报',
      subtitle: 'A 股上市公司专利、研发简报与受让证据。数据来自国家知识产权局公告，按日更新。',
      connected: '已配置 Key',
      disconnected: '未配置 Key',
      loading: '正在读取账户状态…',
      intro: '已有官网 Key？手动填写并保存后即可直接发起查询，无需绑定设备。',
      startTrial: '扫码绑定官网账户（可选）',
      manualKey: '已有 Key？手动填写',
      manualHint: '请仅在下方填写官网 Key，不要发到聊天中。保存会替换本机 Key 并退出设备登录。',
      manualPlaceholder: 'ipwb_…',
      save: '保存',
      cancel: '取消',
      scanTitle: '手机扫码登录',
      openBinding: '打开设备授权页',
      directQuery: '已配置 Key，可直接发起查询，无需绑定设备。',
      firstQuery: '新开会话，发送「用全量专利情报查询中芯国际的研发简报」。',
      scanHint: '扫码或打开下方地址，在同一浏览器登录官网并用同一手机号验证。只确认自己的设备码。绑定会保存设备 Key，替换本机原有 Key。',
      code: '设备码',
      loginExpired: '登录二维码已过期，请重新发起。',
      retry: '重试',
      account: '账户',
      trialPlan: '免费试用',
      paidPlan: '月度订阅',
      noPlan: '未开通',
      used: '已用',
      remaining: '剩余',
      expires: '到期',
      reset: '重置',
      usage: '今日额度',
      tasksToday: '研究调用',
      recordsToday: '专利明细',
      recordsMonth: '本期专利明细',
      refresh: '刷新',
      logout: '退出登录',
      clearKey: '清除本机 Key',
      keyConfigured: '本机已配置 Key',
      keyMissing: '本机未配置 Key',
      setupSteps: '还没有 Key？点「官网账户与 Key」登录领取，或选择扫码绑定。官网新用户可试用 20 次。',
      openAccount: '官网账户与 Key',
      openBuy: '官网开通 / 续费',
      websitePlan: '同一官网账户跨平台共用额度。可在官网查看用量、开通或续费。',
      openHelp: 'Key 领取说明',
      offline: '暂时无法连接服务，显示的是缓存状态。',
      month: '月',
      manualSaved: 'Key 已保存。',
      loginFirst: '请先登录。',
      reissueKey: '重新签发 Key',
      reissueHint: '支付成功但 Key 未写入时使用。',
      keyIssued: 'Key 已写入，工具将在下一次连接时生效。',
    };

    const en = {
      nav: 'Comprehensive Patent Intelligence',
      title: 'Comprehensive Patent Intelligence',
      subtitle: 'Patents, R&D briefs and acquisition evidence for A-share listed companies, from CNIPA publications and updated daily.',
      connected: 'Key configured',
      disconnected: 'No key configured',
      loading: 'Reading account status…',
      intro: 'Already have a website key? Save it to start querying. No device linking required.',
      startTrial: 'Link website account (optional)',
      manualKey: 'Have a key? Enter it manually',
      manualHint: 'Enter your website key here, never in chat. Saving replaces the local key and signs out of the device session.',
      manualPlaceholder: 'ipwb_…',
      save: 'Save',
      cancel: 'Cancel',
      scanTitle: 'Scan to sign in',
      openBinding: 'Open device authorization',
      directQuery: 'Key configured. Start querying directly. No device linking required.',
      firstQuery: 'Start a new chat and ask “Use Comprehensive Patent Intelligence to run an R&D brief for SMIC”.',
      scanHint: 'Sign in to the website in the same browser and verify the same phone number. Confirm only your own device code. This replaces the saved key.',
      code: 'Device code',
      loginExpired: 'This sign-in code expired. Start again.',
      retry: 'Retry',
      account: 'Account',
      trialPlan: 'Free trial',
      paidPlan: 'Monthly plan',
      noPlan: 'Not active',
      used: 'Used',
      remaining: 'Left',
      expires: 'Expires',
      reset: 'Resets',
      usage: 'Today',
      tasksToday: 'Research calls',
      recordsToday: 'Records',
      recordsMonth: 'Records this period',
      refresh: 'Refresh',
      logout: 'Sign out',
      clearKey: 'Remove key from this device',
      keyConfigured: 'Key configured on this device',
      keyMissing: 'No key on this device',
      setupSteps: 'Need a key? Select “Website account and key” to claim one or link your device. New accounts get 20 trial queries.',
      openAccount: 'Website account and key',
      openBuy: 'Subscribe or renew on the website',
      websitePlan: 'Your account shares one quota across platforms. Check usage, subscribe or renew on the website.',
      openHelp: 'Key help',
      offline: 'Cannot reach the service; showing the last known state.',
      month: 'month',
      manualSaved: 'Key saved.',
      loginFirst: 'Sign in first.',
      reissueKey: 'Re-issue key',
      reissueHint: 'Use this when payment succeeded but the key was not stored.',
      keyIssued: 'Key stored. Tools pick it up on the next connection.',
    };

    function apiPath(path) {
      const relative = String(path).replace(/^\/+/, '');
      if (typeof document === 'undefined' || !document.baseURI) return `/${relative}`;
      try {
        return new URL(relative, document.baseURI).pathname;
      } catch {
        return `/${relative}`;
      }
    }

    async function call(path, { method = 'GET', body } = {}) {
      const response = await fetch(apiPath(path), {
        method,
        headers: { 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      let payload = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }
      if (!response.ok || !payload || payload.ok === false) {
        const detail = (payload && payload.error) || {};
        const error = new Error(detail.message || `HTTP ${response.status}`);
        error.code = detail.code || `http_${response.status}`;
        throw error;
      }
      return payload.data;
    }

    function formatDate(value) {
      if (!value) return '';
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return String(value);
      return date.toLocaleString();
    }

    const styles = {
      root: { display: 'grid', gap: 12, maxWidth: 720, padding: '4px 0 24px' },
      card: {
        border: '1px solid color-mix(in srgb, currentColor 18%, transparent)',
        borderRadius: 10,
        padding: 16,
        display: 'grid',
        gap: 10,
      },
      row: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' },
      muted: { opacity: 0.68, fontSize: 12, lineHeight: 1.5 },
      title: { fontSize: 15, fontWeight: 600, margin: 0 },
      label: { fontSize: 12, opacity: 0.7, margin: 0 },
      value: { fontSize: 13, margin: 0 },
      error: {
        border: '1px solid color-mix(in srgb, #d9534f 55%, transparent)',
        borderRadius: 8,
        padding: '8px 10px',
        fontSize: 12,
        lineHeight: 1.5,
      },
      dot: { width: 8, height: 8, borderRadius: 4, background: 'currentColor', display: 'inline-block' },
      link: { color: 'inherit', textDecoration: 'underline', fontSize: 12, cursor: 'pointer' },
      button: {
        font: 'inherit',
        fontSize: 13,
        padding: '6px 12px',
        borderRadius: 7,
        border: '1px solid color-mix(in srgb, currentColor 28%, transparent)',
        background: 'transparent',
        color: 'inherit',
        cursor: 'pointer',
      },
      primary: {
        font: 'inherit',
        fontSize: 13,
        padding: '6px 12px',
        borderRadius: 7,
        border: '1px solid currentColor',
        background: 'color-mix(in srgb, currentColor 10%, transparent)',
        color: 'inherit',
        cursor: 'pointer',
        fontWeight: 600,
      },
      input: {
        font: 'inherit',
        fontSize: 13,
        padding: '6px 8px',
        borderRadius: 7,
        border: '1px solid color-mix(in srgb, currentColor 28%, transparent)',
        background: 'transparent',
        color: 'inherit',
        minWidth: 220,
        flex: '1 1 220px',
      },
      bar: {
        height: 6,
        borderRadius: 3,
        background: 'color-mix(in srgb, currentColor 12%, transparent)',
        overflow: 'hidden',
      },
      barFill: {
        height: '100%',
        borderRadius: 3,
        background: 'currentColor',
        opacity: 0.55,
      },
      qr: {
        width: 200,
        height: 200,
        background: '#fff',
        padding: 8,
        borderRadius: 8,
        display: 'block',
      },
    };

    function Button(props) {
      const base = props.primary ? styles.primary : styles.button;
      return h('button', {
        type: 'button',
        onClick: props.onClick,
        disabled: props.disabled === true,
        style: props.disabled === true
          ? { ...base, opacity: 0.5, cursor: 'default' }
          : base,
      }, props.label);
    }

    function Section(props) {
      const t = props.t;
      const [status, setStatus] = React.useState(null);
      const [error, setError] = React.useState('');
      const [notice, setNotice] = React.useState('');
      const [busy, setBusy] = React.useState('');
      const [login, setLogin] = React.useState(null);
      const [manualOpen, setManualOpen] = React.useState(false);
      const [manualKey, setManualKey] = React.useState('');

      const refresh = React.useCallback(async () => {
        try {
          const data = await call('/trustats-patent/api/status');
          setStatus(data);
          setError('');
        } catch (failure) {
          setError(failure.message);
        }
      }, []);

      React.useEffect(() => {
        refresh();
      }, [refresh]);

      React.useEffect(() => {
        if (!login) return undefined;
        let alive = true;
        let timer = null;
        const delay = Math.max(1500, Number(login.poll_after_ms) || 2000);
        const tick = async () => {
          try {
            const data = await call('/trustats-patent/api/login/poll', { method: 'POST', body: {} });
            if (!alive) return;
            if (data.state === 'authorized') {
              setLogin(null);
              setStatus(data.status);
              if (!data.key_issued) setNotice(t('keyMissing'));
              return;
            }
            if (data.state === 'expired') {
              setLogin(null);
              setError(t('loginExpired'));
              return;
            }
          } catch (failure) {
            if (!alive) return;
            setError(failure.message);
            if (failure.code === 'expired_token' || failure.code === 'invalid_token') {
              setLogin(null);
              return;
            }
          }
          if (alive) timer = setTimeout(tick, delay);
        };
        timer = setTimeout(tick, delay);
        return () => {
          alive = false;
          if (timer) clearTimeout(timer);
        };
      }, [login, t]);


      async function startLogin() {
        setBusy('login');
        setError('');
        setNotice('');
        try {
          setLogin(await call('/trustats-patent/api/login/start', { method: 'POST', body: {} }));
        } catch (failure) {
          setError(failure.message);
        } finally {
          setBusy('');
        }
      }

      async function logout() {
        setBusy('logout');
        setError('');
        setNotice('');
        try {
          setStatus(await call('/trustats-patent/api/logout', { method: 'POST', body: {} }));
        } catch (failure) {
          setError(failure.message);
        } finally {
          setBusy('');
        }
      }

      async function saveKey() {
        const key = manualKey.trim();
        if (!key) return;
        setBusy('key');
        setError('');
        try {
          setStatus(await call('/trustats-patent/api/key', { method: 'POST', body: { key } }));
          setManualKey('');
          setManualOpen(false);
          setNotice(t('manualSaved'));
        } catch (failure) {
          setError(failure.message);
        } finally {
          setBusy('');
        }
      }

      async function clearKey() {
        setBusy('key');
        try {
          setStatus(await call('/trustats-patent/api/key/clear', { method: 'POST', body: {} }));
        } catch (failure) {
          setError(failure.message);
        } finally {
          setBusy('');
        }
      }

      async function reissueKey() {
        setBusy('reissue');
        setError('');
        try {
          setStatus(await call('/trustats-patent/api/key/refresh', { method: 'POST', body: {} }));
          setNotice(t('keyIssued'));
        } catch (failure) {
          setError(failure.message);
        } finally {
          setBusy('');
        }
      }

      // Keep recovery links available even if the account status request fails.
      const website = h('div', { style: styles.card },
        h('span', { style: styles.muted }, 'TruStats · v0.1.15'),
        h('div', { style: styles.row },
          ...[['openBuy', '/buy'], ['openAccount', '/account'], ['openHelp', '/help/api-key']]
            .map(([label, path]) => h('a', {
              key: label, href: 'https://trustats.cn' + path,
              target: '_blank', rel: 'noopener noreferrer', style: styles.link,
            }, t(label))),
        ),
        h('p', { style: styles.muted }, t('websitePlan')),
      );
      if (!status) {
        return h('div', { style: styles.root },
          website,
          error
            ? h('div', { style: styles.error }, `${t('loading')} ${error}`)
            : h('p', { style: styles.muted }, t('loading')));
      }

      const plan = status.plan;
      const trial = status.trial;
      const usage = status.usage;
      const connected = Boolean(status.configured);
      const firstQuery = connected ? h('p', { style: styles.muted }, t('firstQuery')) : null;
      const bindingUrl = login ? deviceAuthorizationUrl(login) : null;
      const trialUsed = trial ? Number(trial.used) || 0 : 0;
      const trialLimit = trial ? Number(trial.limit) || 0 : 0;
      const trialPercent = trialLimit > 0 ? Math.min(100, Math.round((trialUsed / trialLimit) * 100)) : 0;

      const head = h('div', { style: styles.row },
        h('p', { style: styles.title }, t('title')),
        h('span', { style: { display: 'inline-flex', gap: 6, alignItems: 'center' } },
          h('span', {
            style: {
              ...styles.dot,
              background: connected
                ? 'var(--dsw-alias-state-success-primary)'
                : 'var(--dsw-alias-state-idle-primary)',
            },
          }),
          h('span', { style: styles.muted }, connected ? t('connected') : t('disconnected'))),
      );

      const banners = [
        error ? h('div', { key: 'error', style: styles.error }, error) : null,
        status.offline ? h('div', { key: 'offline', style: styles.muted }, t('offline')) : null,
        notice ? h('div', { key: 'notice', style: styles.muted }, notice) : null,
      ];

      if (login) {
        return h('div', { style: styles.root },
          head,
          website,
          ...banners,
          h('div', { style: styles.card },
            h('p', { style: styles.title }, t('scanTitle')),
            h('p', { style: styles.muted }, t('scanHint')),
            login.qr ? h('img', { src: login.qr, alt: '', style: styles.qr }) : null,
            h('div', { style: styles.row },
              h('span', { style: styles.label }, t('code')),
              h('code', { style: { fontSize: 18, letterSpacing: 2 } }, login.user_code || ''),
            ),
            bindingUrl
              ? h('a', { href: bindingUrl, target: '_blank', rel: 'noopener noreferrer', style: styles.link }, t('openBinding'))
              : null,
            h('div', { style: styles.row },
              h(Button, { label: t('cancel'), onClick: () => setLogin(null) }),
            ),
          ),
        );
      }

      if (!status.logged_in) {
        // A manually saved website key works without a device session.
        return h('div', { style: styles.root },
          head,
          ...banners,
          h('div', { style: styles.card },
            h('p', { style: styles.value }, connected ? t('directQuery') : t('intro')),
            firstQuery,
            !connected ? h('p', { style: styles.muted }, t('setupSteps')) : null,
            h('div', { style: styles.row },
              h(Button, {
                primary: !connected && !manualOpen,
                label: manualOpen ? t('cancel') : t('manualKey'),
                onClick: () => setManualOpen(!manualOpen),
              }),
              h(Button, {
                label: busy === 'login' ? t('loading') : t('startTrial'),
                onClick: startLogin,
                disabled: busy !== '',
              }),
            ),
            manualOpen
              ? h('div', { style: { display: 'grid', gap: 8 } },
                  h('p', { style: styles.muted }, t('manualHint')),
                  h('div', { style: styles.row },
                    h('input', {
                      type: 'password',
                      value: manualKey,
                      placeholder: t('manualPlaceholder'),
                      onChange: (event) => setManualKey(event.target.value),
                      style: styles.input,
                      spellCheck: false,
                    }),
                    h(Button, { label: t('save'), onClick: saveKey, disabled: busy !== '' || !manualKey.trim() }),
                  ),
                )
              : null,
          ),
          website,
          h('p', { style: styles.muted }, t('subtitle')),
        );
      }

      const planLabel = plan && plan.active
        ? (plan.kind === 'trial' ? t('trialPlan') : t('paidPlan'))
        : t('noPlan');
      // The server always reports the trial ledger; show it only while the trial is the active plan.
      const showTrial = Boolean(plan && plan.kind === 'trial' && trial);

      const accountCard = h('div', { style: styles.card },
        h('div', { style: styles.row },
          h('p', { style: styles.label }, t('account')),
          h('p', { style: styles.value }, (status.account && status.account.phone_masked) || '—'),
        ),
        h('div', { style: styles.row },
          h('p', { style: styles.label }, planLabel),
          plan && plan.expires_at ? h('p', { style: styles.muted }, `${t('expires')} ${formatDate(plan.expires_at)}`) : null,
        ),
        showTrial
          ? h('div', { style: { display: 'grid', gap: 6 } },
              h('div', { style: styles.row },
                h('span', { style: styles.muted }, `${t('used')} ${trial.used}/${trial.limit}`),
                h('span', { style: styles.muted }, `${t('remaining')} ${trial.remaining}`),
              ),
              h('div', { style: styles.bar }, h('div', { style: { ...styles.barFill, width: `${trialPercent}%` } })),
            )
          : null,
        usage
          ? h('div', { style: { display: 'grid', gap: 4 } },
              h('p', { style: styles.label }, t('usage')),
              h('p', { style: styles.value },
                `${t('tasksToday')} ${usage.tasks_day_used}/${usage.tasks_day_limit} · ${t('recordsToday')} ${usage.records_day_used}/${usage.records_day_limit}`),
              usage.records_month_used != null && usage.records_month_limit != null
                ? h('p', { style: styles.value }, `${t('recordsMonth')} ${usage.records_month_used}/${usage.records_month_limit}`)
                : null,
              usage.reset_at ? h('p', { style: styles.muted }, `${t('reset')} ${formatDate(usage.reset_at)}`) : null,
            )
          : null,
        h('div', { style: styles.row },
          h(Button, { label: t('refresh'), onClick: refresh, disabled: busy !== '' }),
          h(Button, { label: t('logout'), onClick: logout, disabled: busy !== '' }),
        ),
      );

      const keyCard = h('div', { style: styles.card },
        h('p', { style: styles.label }, connected ? t('keyConfigured') : t('keyMissing')),
        firstQuery,
        manualOpen ? h('p', { style: styles.muted }, t('manualHint')) : null,
        status.logged_in && plan?.active
          ? h('div', { style: styles.row },
              h(Button, {
                label: busy === 'reissue' ? t('loading') : t('reissueKey'),
                onClick: reissueKey,
                disabled: busy !== '',
              }),
              h('span', { style: styles.muted }, t('reissueHint')),
            )
          : null,
        h('div', { style: styles.row },
          h(Button, { label: t('manualKey'), onClick: () => setManualOpen(!manualOpen) }),
          h(Button, { label: t('clearKey'), onClick: clearKey, disabled: busy !== '' }),
        ),
        manualOpen
          ? h('div', { style: styles.row },
              h('input', {
                type: 'password',
                value: manualKey,
                placeholder: t('manualPlaceholder'),
                onChange: (event) => setManualKey(event.target.value),
                style: styles.input,
                spellCheck: false,
              }),
              h(Button, { label: t('save'), onClick: saveKey, disabled: busy !== '' || !manualKey.trim() }),
            )
          : null,
      );

      return h('div', { style: styles.root },
        head,
        h('p', { style: styles.muted }, t('subtitle')),
        ...banners,
        website,
        accountCard,
        keyCard,
      );
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(
          () => ctx.locale.register(NS, { zh, en }),
          'trustats-patent: dictionaries',
        );
        const t = ctx.locale.bind(NS);
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'trustats-patent',
          order: 45,
          label: () => t('nav'),
          locale: NS,
        }, () => h(Section, { t })));
      },
    };
  },
});
