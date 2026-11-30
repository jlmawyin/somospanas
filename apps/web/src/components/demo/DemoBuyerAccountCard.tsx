import React, { useRef, useState } from 'react';
import { UI_LABELS } from '@fiestapay/shared';
import { fetchDemoBuyerAccount, type DemoBuyerResponse } from '../../api/demo-buyer';
import { useI18n, useMessages } from '../../i18n/I18nContext';
import { buyerCatalog } from '../../i18n/catalogs/buyer';

type LoadState = 'idle' | 'loading' | 'ready' | 'unavailable' | 'error';
type CopyField = 'email' | 'password';

const CARD_STYLE: React.CSSProperties = {
  backgroundColor: 'var(--color-surface)',
  border: '1.5px solid var(--color-border)',
  borderRadius: 'var(--radius-lg)',
  padding: '1rem 1.1rem',
  boxShadow: 'var(--shadow-md)',
};

/**
 * Explicit disclosure of the dedicated fictitious Personal sandbox buyer. The account is
 * fetched only after a click, and is never placed in local/session storage or a URL.
 */
export const DemoBuyerAccountCard: React.FC = () => {
  const { locale } = useI18n();
  const m = useMessages(buyerCatalog);
  const labels = UI_LABELS[locale];
  const [loadState, setLoadState] = useState<LoadState>('idle');
  const [account, setAccount] = useState<Extract<DemoBuyerResponse, { available: true }> | null>(null);
  const [copying, setCopying] = useState<CopyField | null>(null);
  const [copyMessage, setCopyMessage] = useState<string | null>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const loadAccount = async () => {
    if (loadState === 'loading') return;
    setLoadState('loading');
    setCopyMessage(null);
    try {
      const response = await fetchDemoBuyerAccount();
      if (response.available) {
        setAccount(response);
        setLoadState('ready');
      } else {
        setAccount(null);
        setLoadState('unavailable');
      }
    } catch {
      setAccount(null);
      setLoadState('error');
    }
  };

  const copy = async (field: CopyField) => {
    if (!account || copying) return;
    const value = field === 'email' ? account.email : account.password;
    setCopying(field);
    setCopyMessage(null);
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
        throw new Error('clipboard unavailable');
      }
      await navigator.clipboard.writeText(value);
      setCopyMessage(field === 'email' ? m.emailCopied : m.passwordCopied);
    } catch {
      // Manual fallback: select the exact value so the user can copy it. Never surface the
      // browser's technical clipboard error as the account state.
      const input = field === 'email' ? emailRef.current : passwordRef.current;
      input?.focus();
      input?.select();
      setCopyMessage(m.copyFallback);
    } finally {
      setCopying(null);
    }
  };

  return (
    <section style={CARD_STYLE} aria-labelledby="demo-buyer-title" data-testid="demo-buyer-account-card">
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
        <h2 id="demo-buyer-title" style={{ fontSize: '1.15rem', margin: 0 }}>
          {m.title}
        </h2>
        <span className="badge badge-teal">{m.badge}</span>
      </div>
      <p style={{ margin: '0.4rem 0 0.75rem', fontSize: '0.85rem', color: 'var(--color-ink-muted)' }}>
        {m.description}
      </p>

      {loadState === 'idle' || loadState === 'error' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', alignItems: 'flex-start' }}>
          {loadState === 'error' ? (
            <p role="alert" style={{ margin: 0, fontSize: '0.85rem', color: 'var(--color-coral-hover)' }}>
              {m.loadError}
            </p>
          ) : null}
          <button type="button" className="btn btn-secondary" onClick={() => void loadAccount()}>
            {loadState === 'error' ? m.retry : labels.testAccount}
          </button>
        </div>
      ) : null}

      {loadState === 'loading' ? (
        <p role="status" style={{ margin: 0, fontSize: '0.85rem', color: 'var(--color-ink-muted)' }}>
          {m.loading}
        </p>
      ) : null}

      {loadState === 'unavailable' ? (
        <p role="alert" style={{ margin: 0, fontSize: '0.85rem', color: 'var(--color-ink-muted)' }}>
          {m.unavailable}
        </p>
      ) : null}

      {loadState === 'ready' && account ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
          <div style={{ display: 'grid', gap: '0.6rem' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.8rem', fontWeight: 700 }}>
              {m.emailLabel}
              <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                <input
                  ref={emailRef}
                  readOnly
                  value={account.email}
                  aria-label={m.emailAria}
                  autoComplete="off"
                  spellCheck={false}
                  style={{ flex: '1 1 220px', minWidth: 0, padding: '0.5rem', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', color: 'var(--color-ink)', backgroundColor: 'var(--color-surface)' }}
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={copying !== null}
                  onClick={() => void copy('email')}
                >
                  {copying === 'email' ? m.copying : labels.copyEmail}
                </button>
              </div>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.8rem', fontWeight: 700 }}>
              {m.passwordLabel}
              <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                <input
                  ref={passwordRef}
                  readOnly
                  value={account.password}
                  aria-label={m.passwordAria}
                  autoComplete="off"
                  spellCheck={false}
                  style={{ flex: '1 1 220px', minWidth: 0, padding: '0.5rem', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', color: 'var(--color-ink)', backgroundColor: 'var(--color-surface)' }}
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={copying !== null}
                  onClick={() => void copy('password')}
                >
                  {copying === 'password' ? m.copying : labels.copyPassword}
                </button>
              </div>
            </label>
          </div>
          {copyMessage ? (
            <p role="status" style={{ margin: 0, fontSize: '0.8rem', color: 'var(--color-ink-muted)' }}>
              {copyMessage}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
};
