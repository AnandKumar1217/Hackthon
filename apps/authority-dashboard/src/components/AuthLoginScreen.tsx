import React, { useState } from 'react';
import { Lock, Shield, ArrowRight, AlertCircle, UserCheck } from 'lucide-react';
import type { AuthorityUser } from '@floodguard/shared';
import { BrandLogo } from './Badges';

interface Props {
  users: AuthorityUser[];
  onLogin: (user: AuthorityUser) => void;
}

export function AuthLoginScreen({ users, onLogin }: Props) {
  const [email, setEmail] = useState(users[0]?.email ?? 'ananya.deshmukh@floodguard.demo');
  const [password, setPassword] = useState('BengaluruOps#2026');
  const [error, setError] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!email.trim() || !email.includes('@')) {
      setError('Enter a valid institutional operator email.');
      return;
    }
    if (password.trim().length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    const matched =
      users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase()) ?? users[0];
    if (!matched.active) {
      setError('This operator account is currently suspended.');
      return;
    }
    onLogin(matched);
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        background:
          'radial-gradient(circle at 20% 20%, rgba(6, 182, 212, 0.14), transparent 45%), radial-gradient(circle at 80% 80%, rgba(14, 165, 233, 0.1), transparent 40%), #060D1A',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 940,
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
          background: '#0B1528',
          border: '1px solid #1E3252',
          borderRadius: 18,
          overflow: 'hidden',
          boxShadow: '0 28px 80px rgba(0,0,0,0.6)',
        }}
      >
        <div
          style={{
            padding: 36,
            background: 'linear-gradient(160deg, #09172E 0%, #0D2342 100%)',
            borderRight: '1px solid #1B2E4B',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: 24,
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
              <BrandLogo size={42} />
              <div>
                <div style={{ fontWeight: 800, fontSize: 20, letterSpacing: '0.06em' }}>
                  FLOODGUARD
                </div>
                <div style={{ fontSize: 12, color: '#22D3EE', fontWeight: 600 }}>
                  BENGALURU COMMAND CENTER
                </div>
              </div>
            </div>
            <h1 style={{ fontSize: 26, lineHeight: 1.25, margin: '0 0 12px', fontWeight: 700 }}>
              Urban Flood Intelligence & Response Orchestration
            </h1>
            <p style={{ color: '#94A3B8', fontSize: 14, lineHeight: 1.6, margin: 0 }}>
              Predict. Understand. Prioritize. Respond. Prevent. Unified situational awareness
              connecting citizen reports, AI advisory triage, and municipal field dispatch.
            </p>
          </div>

          <div
            style={{
              background: 'rgba(6, 182, 212, 0.08)',
              border: '1px solid rgba(6, 182, 212, 0.3)',
              borderRadius: 10,
              padding: 14,
              fontSize: 12,
              color: '#BAE6FD',
              lineHeight: 1.5,
            }}
          >
            <strong>DEMONSTRATION ENVIRONMENT:</strong> This portal uses synthetic Bengaluru
            demonstration scenarios. Government APIs, CCTV feeds, and live weather radars are not
            connected in Phase 1.
          </div>
        </div>

        <div style={{ padding: 36 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
            <Shield size={16} color="#22D3EE" />
            <span style={{ fontSize: 12, color: '#22D3EE', fontWeight: 700 }}>
              AUTHORIZED OPERATIONS SIGN-IN
            </span>
          </div>
          <h2 style={{ margin: '0 0 20px', fontSize: 20 }}>Operator Authentication</h2>

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <label
                htmlFor="auth-email"
                style={{ display: 'block', fontSize: 12, color: '#94A3B8', marginBottom: 6 }}
              >
                Department Email
              </label>
              <input
                id="auth-email"
                type="email"
                className="fg-input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="operator@floodguard.demo"
              />
            </div>

            <div>
              <label
                htmlFor="auth-password"
                style={{ display: 'block', fontSize: 12, color: '#94A3B8', marginBottom: 6 }}
              >
                Access Passkey
              </label>
              <div style={{ position: 'relative' }}>
                <input
                  id="auth-password"
                  type="password"
                  className="fg-input"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <Lock
                  size={14}
                  color="#64748B"
                  style={{ position: 'absolute', right: 12, top: 12 }}
                />
              </div>
            </div>

            {error && (
              <div
                role="alert"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '9px 12px',
                  borderRadius: 8,
                  background: 'rgba(239, 68, 68, 0.14)',
                  border: '1px solid rgba(239, 68, 68, 0.4)',
                  color: '#FCA5A5',
                  fontSize: 12,
                }}
              >
                <AlertCircle size={15} />
                <span>{error}</span>
              </div>
            )}

            <button type="submit" className="fg-btn fg-btn-primary" style={{ padding: '11px 16px' }}>
              <span>Enter Command Center</span>
              <ArrowRight size={16} />
            </button>
          </form>

          <div style={{ marginTop: 22, paddingTop: 18, borderTop: '1px solid #1B2E4B' }}>
            <div style={{ fontSize: 11, color: '#94A3B8', fontWeight: 600, marginBottom: 10 }}>
              QUICK DEMO ROLE SWITCHER
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              {users.slice(0, 4).map((u) => (
                <button
                  key={u.id}
                  type="button"
                  className="fg-btn fg-btn-secondary"
                  style={{
                    justifyContent: 'flex-start',
                    padding: '8px 10px',
                    fontSize: 11,
                    textAlign: 'left',
                  }}
                  onClick={() => onLogin(u)}
                >
                  <UserCheck size={13} color="#22D3EE" />
                  <div style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    <div style={{ fontWeight: 600, color: '#F1F5F9' }}>{u.role}</div>
                    <div style={{ fontSize: 10, color: '#94A3B8' }}>{u.name.split(',')[0]}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
