import React, { useState } from 'react';
import { Lock, AlertCircle, UserCheck, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import type { AuthorityUser } from '@floodguard/shared';
import { authorityClient } from '../services/client';
import { BrandLogo } from './Badges';
import heroBengaluru from '../assets/ui/hero_bengaluru.jpg';

interface Props {
  users: AuthorityUser[];
  onLogin: (user: AuthorityUser) => void;
}

const DEMO_OPERATORS: Array<{ email: string; role: AuthorityUser['role']; name: string }> = [
  {
    email: 'ananya.deshmukh@floodguard.demo',
    role: 'Command Officer',
    name: 'Ananya Deshmukh, IAS',
  },
  {
    email: 'karthik.gowda@floodguard.demo',
    role: 'Ward Engineer',
    name: 'Karthik Gowda',
  },
];

export function AuthLoginScreen({ users, onLogin }: Props) {
  const [email, setEmail] = useState('ananya.deshmukh@floodguard.demo');
  const [password, setPassword] = useState('DemoPass#2026');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showRecoveryNotice, setShowRecoveryNotice] = useState(false);

  const performLogin = async (loginEmail: string, loginPass: string, fallbackRole?: AuthorityUser['role']) => {
    setError('');
    if (!loginEmail.trim() || !loginEmail.includes('@')) {
      setError('Enter a valid institutional operator email.');
      return;
    }
    if (loginPass.trim().length < 4) {
      setError('Password must be at least 4 characters.');
      return;
    }
    setLoading(true);
    try {
      await authorityClient.login(loginEmail.trim(), loginPass);
      const authUser = authorityClient.getAuthenticatedUser();
      if (authUser && authUser.role === 'CITIZEN') {
        await authorityClient.logout();
        setError('Citizen accounts cannot access the Authority Command Workspace.');
        setLoading(false);
        return;
      }
      const matched = users.find((u) => u.email.toLowerCase() === loginEmail.trim().toLowerCase());
      onLogin(
        matched ?? {
          id: authUser?.id ?? 'op-1',
          name: authUser?.fullName ?? loginEmail,
          email: authUser?.email ?? loginEmail,
          role: fallbackRole ?? (authUser?.role === 'ADMIN' ? 'Command Officer' : 'Ward Engineer'),
          department: 'Bengaluru Flood Command Cell',
          assignedZones: ['All Zones'],
          active: true,
          lastActive: 'Active now',
        }
      );
    } catch (err: any) {
      setError(err?.message || 'Authentication failed. Check backend connectivity and credentials.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void performLogin(email, password);
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        backgroundColor: '#F5F8FC',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Top Workspace Bar */}
      <header
        style={{
          height: 62,
          background: '#FFFFFF',
          borderBottom: '1px solid #E2E8F0',
          padding: '0 32px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <BrandLogo size={32} />
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
            <span style={{ fontFamily: 'var(--fg-font-display)', fontWeight: 800, fontSize: 18, color: '#0F172A', letterSpacing: '-0.02em' }}>
              Floodguard
            </span>
            <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', letterSpacing: '0.06em' }}>
              COMMAND
            </span>
          </div>
        </div>
        <span
          className="fg-mono"
          style={{
            fontSize: 11,
            fontWeight: 600,
            color: '#005ED6',
            background: '#EFF6FF',
            border: '1px solid #DBEAFE',
            borderRadius: 999,
            padding: '4px 12px',
          }}
        >
          {authorityClient.mode.toUpperCase()} ENVIRONMENT
        </span>
      </header>

      {/* Main Split Stage */}
      <main
        style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '36px 28px',
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: 1120,
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
            gap: 48,
            alignItems: 'center',
          }}
        >
          {/* Left Form Column */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18, maxWidth: 450 }}>
            <div>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  background: '#EFF6FF',
                  color: '#005ED6',
                  border: '1px solid #DBEAFE',
                  borderRadius: 999,
                  padding: '4px 12px',
                  fontSize: 11.5,
                  fontWeight: 700,
                  letterSpacing: '0.03em',
                }}
              >
                <ShieldCheck size={13} /> BENGALURU PILOT OPERATIONS
              </span>
              <h1
                style={{
                  margin: '16px 0 8px',
                  fontSize: 38,
                  lineHeight: 1.12,
                  fontWeight: 800,
                  color: '#0F172A',
                }}
              >
                Authority Sign In
              </h1>
              <p style={{ margin: 0, fontSize: 15, color: '#475569', lineHeight: 1.55 }}>
                Predict. Understand. Prioritize. Respond. Access verified flood triage, map corridors, and crew orchestration.
              </p>
            </div>

            <form
              onSubmit={handleSubmit}
              style={{
                background: '#FFFFFF',
                border: '1px solid rgba(15, 23, 42, 0.08)',
                borderRadius: 20,
                padding: 24,
                boxShadow: '0 2px 6px rgba(15, 23, 42, 0.03), 0 16px 36px -14px rgba(15, 23, 42, 0.1)',
                display: 'flex',
                flexDirection: 'column',
                gap: 16,
              }}
            >
              <div>
                <label
                  htmlFor="auth-email"
                  style={{ display: 'block', fontSize: 12.5, color: '#334155', fontWeight: 700, marginBottom: 6 }}
                >
                  Work Email
                </label>
                <input
                  id="auth-email"
                  type="email"
                  className="fg-input"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@bengaluru.floodguard.demo"
                />
              </div>

              <div>
                <label
                  htmlFor="auth-password"
                  style={{ display: 'block', fontSize: 12.5, color: '#334155', fontWeight: 700, marginBottom: 6 }}
                >
                  Password
                </label>
                <div style={{ position: 'relative' }}>
                  <input
                    id="auth-password"
                    type={showPass ? 'text' : 'password'}
                    className="fg-input"
                    style={{ paddingRight: 38 }}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    aria-label={showPass ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPass((v) => !v)}
                    style={{
                      position: 'absolute',
                      right: 10,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      color: '#64748B',
                      cursor: 'pointer',
                      padding: 4,
                      display: 'inline-flex',
                    }}
                  >
                    {showPass ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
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
                    borderRadius: 10,
                    background: '#FEF2F2',
                    border: '1px solid #FECACA',
                    color: '#B91C1C',
                    fontSize: 12.5,
                  }}
                >
                  <AlertCircle size={15} />
                  <span>{error}</span>
                </div>
              )}

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingTop: 2 }}>
                <button
                  type="submit"
                  disabled={loading}
                  className="fg-btn fg-btn-primary"
                  style={{ padding: '11px 24px', borderRadius: 12, fontSize: 14 }}
                >
                  <Lock size={14} />
                  <span>{loading ? 'Signing in...' : 'Sign In'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowRecoveryNotice((v) => !v)}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#005ED6',
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: 'pointer',
                    padding: 0,
                    fontFamily: 'inherit',
                  }}
                >
                  Recover account
                </button>
              </div>
            </form>

            {showRecoveryNotice && (
              <div
                style={{
                  background: '#FFFFFF',
                  border: '1px solid #DBEAFE',
                  borderRadius: 12,
                  padding: '10px 14px',
                  fontSize: 12.5,
                  color: '#334155',
                }}
              >
                Contact your Bengaluru Command Administrator or select a seeded demonstration account below.
              </div>
            )}

            {/* Demo Quick Sign-In */}
            <div style={{ paddingTop: 4 }}>
              <div style={{ fontSize: 11, color: '#64748B', fontWeight: 700, marginBottom: 8, letterSpacing: '0.06em' }}>
                SEEDED DEMONSTRATION ACCOUNTS
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                {DEMO_OPERATORS.map((u) => (
                  <button
                    key={u.email}
                    type="button"
                    disabled={loading}
                    className="fg-btn fg-btn-secondary"
                    style={{
                      justifyContent: 'flex-start',
                      padding: '9px 12px',
                      fontSize: 12,
                      textAlign: 'left',
                    }}
                    onClick={() => void performLogin(u.email, 'DemoPass#2026', u.role)}
                  >
                    <UserCheck size={14} color="#0066E8" />
                    <div style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      <div style={{ fontWeight: 700, color: '#0F172A' }}>{u.role}</div>
                      <div style={{ fontSize: 11, color: '#64748B' }}>{u.name.split(',')[0]}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Right Framed Bengaluru Civic Artwork */}
          <div
            style={{
              position: 'relative',
              borderRadius: 26,
              overflow: 'hidden',
              background: '#FFFFFF',
              border: '1px solid rgba(15, 23, 42, 0.08)',
              boxShadow: '0 24px 60px -18px rgba(15, 23, 42, 0.18)',
              padding: 10,
            }}
          >
            <img
              src={heroBengaluru}
              alt="Bengaluru Vidhana Soudha civic illustration"
              style={{ width: '100%', height: 'auto', display: 'block', borderRadius: 18, objectFit: 'cover' }}
            />
            <div
              style={{
                position: 'absolute',
                bottom: 22,
                left: 22,
                right: 22,
                background: 'rgba(255, 255, 255, 0.92)',
                backdropFilter: 'blur(12px)',
                border: '1px solid rgba(15, 23, 42, 0.08)',
                borderRadius: 14,
                padding: '11px 16px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 12,
              }}
            >
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: '#0F172A' }}>
                  Bengaluru Urban Flood Response Cell
                </div>
                <div style={{ fontSize: 11.5, color: '#64748B' }}>
                  Decision support across Koramangala, Bellandur, Silk Board &amp; Mahadevapura
                </div>
              </div>
              <span
                className="fg-badge"
                style={{ background: '#EFF6FF', color: '#005ED6', borderColor: '#DBEAFE', flexShrink: 0 }}
              >
                Pilot v1.0
              </span>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
