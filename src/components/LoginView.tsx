import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api';
import type { AuthUser, UserRole } from '../types/school';
import { OfficialSchoolHeader } from './SchoolArtwork';

interface LoginViewProps {
  initialRole?: UserRole;
  onSuccess: (user: AuthUser) => void;
  onBackHome: () => void;
}

type ForgotStep = 'none' | 'request' | 'verify';

export function LoginView({ initialRole = 'student', onSuccess, onBackHome }: LoginViewProps) {
  const [role, setRole] = useState<UserRole>(initialRole);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Forgot Password flow state
  const [forgotStep, setForgotStep] = useState<ForgotStep>('none');
  const [recoveryContact, setRecoveryContact] = useState('');
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [newResetPassword, setNewResetPassword] = useState('');
  const [confirmResetPassword, setConfirmResetPassword] = useState('');

  // Admin first-run status
  const [adminStatus, setAdminStatus] = useState<{
    checked: boolean;
    needsSetup: boolean;
    envManaged: boolean;
  }>({ checked: false, needsSetup: false, envManaged: false });

  // Admin first-run setup fields
  const [setupName, setSetupName] = useState('Principal / School Administrator');
  const [setupEmail, setSetupEmail] = useState('sbrpublicschoolshorapur@gmail.com');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');

  useEffect(() => {
    setRole(initialRole);
    if (initialRole === 'admin') {
      setIdentifier('SBR-ADM-01');
    } else {
      setIdentifier('');
    }
  }, [initialRole]);

  useEffect(() => {
    if (role === 'admin' && !adminStatus.checked) {
      apiRequest<{ needsSetup: boolean; envManaged: boolean }>('/api/auth/admin-status')
        .then((res) => setAdminStatus({ checked: true, ...res }))
        .catch(() => setAdminStatus({ checked: true, needsSetup: false, envManaged: false }));
    }
  }, [role, adminStatus.checked]);

  const handleRoleSwitch = (nextRole: UserRole) => {
    setRole(nextRole);
    setError(null);
    setSuccessMessage(null);
    setPassword('');
    setForgotStep('none');
    setRecoveryNotice(null);
    if (nextRole === 'admin') {
      setIdentifier('SBR-ADM-01');
    } else {
      setIdentifier('');
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: { role, identifier: identifier.trim(), password },
      });
      setAuthToken(res.token);
      onSuccess(res.user);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Sign-in failed. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  const handleAdminSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (setupPassword.length < 8) {
      setError('Administrator password must be at least 8 characters long.');
      return;
    }
    if (setupPassword !== setupConfirm) {
      setError('Passwords do not match. Please re-enter carefully.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/admin-setup', {
        method: 'POST',
        body: {
          full_name: setupName.trim(),
          email: setupEmail.trim(),
          password: setupPassword,
        },
      });
      setAuthToken(res.token);
      onSuccess(res.user);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to initialize administrator account.');
    } finally {
      setLoading(false);
    }
  };

  const handleRequestPasswordRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setRecoveryNotice(null);
    if (!recoveryContact.trim()) {
      setError('Please enter your registered mobile number or email address.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{
        success: boolean;
        message: string;
        freePlanNote?: string;
        requiresAdminCode?: boolean;
      }>('/api/auth/forgot-password/request', {
        method: 'POST',
        body: {
          role,
          contact: recoveryContact.trim(),
        },
      });
      setRecoveryNotice(res.message);
      setForgotStep('verify');
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Unable to submit password recovery request.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyAndResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const minLen = role === 'admin' ? 8 : 6;
    if (otpCode.trim().length !== 6) {
      setError('Please enter the 6-digit recovery OTP code.');
      return;
    }
    if (newResetPassword.length < minLen) {
      setError(`New password must be at least ${minLen} characters long.`);
      return;
    }
    if (newResetPassword !== confirmResetPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ success: boolean; message: string }>(
        '/api/auth/forgot-password/verify-reset',
        {
          method: 'POST',
          body: {
            role,
            contact: recoveryContact.trim(),
            otp: otpCode.trim(),
            newPassword: newResetPassword,
          },
        }
      );
      setSuccessMessage(
        res.message || 'Password reset successful. Please sign in with your new password.'
      );
      setForgotStep('none');
      setOtpCode('');
      setNewResetPassword('');
      setConfirmResetPassword('');
      setPassword('');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to verify recovery code.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Top return bar */}
      <div className="bg-white border-b border-slate-200 px-4 sm:px-8 py-3.5">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-blue-800 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>Back to Home</span>
          </button>
          <span className="text-xs text-slate-500 hidden sm:inline">
            Secure Role-Based Portal · Shorapur, Karnataka
          </span>
        </div>
      </div>

      {/* Main container */}
      <div className="flex-1 flex flex-col items-center justify-center px-3 sm:px-6 py-6 sm:py-8">
        {/* Official School Poster (Single clean header matching Home Page) */}
        <div className="w-full max-w-4xl mb-4 bg-white border border-slate-200 rounded-xl p-2 sm:p-3 shadow-xs">
          <OfficialSchoolHeader className="max-w-3xl mx-auto" />
        </div>

        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-5 bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
          {/* Left Institutional Info Panel */}
          <div className="lg:col-span-2 bg-blue-950 text-white p-6 sm:p-7 flex flex-col justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-blue-300">
                Official Portal Access
              </p>
              <h1 className="mt-1.5 text-xl sm:text-2xl font-bold tracking-tight text-white leading-snug">
                Campus Portal Sign In
              </h1>
              <p className="mt-2.5 text-sm text-blue-200 leading-relaxed">
                Authorized students, faculty, and school administrators can access attendance,
                timetables, study materials, hall tickets, fees, and examination records.
              </p>
            </div>

            <div className="mt-6 pt-5 border-t border-blue-800/70 space-y-3 text-xs text-blue-200">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-blue-300 shrink-0 mt-0.5" />
                <span>
                  Private academic records and examination results are restricted strictly to each
                  authorized account.
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <Lock className="w-4 h-4 text-blue-300 shrink-0 mt-0.5" />
                <span>
                  Passwords are securely encrypted and never displayed in plain text.
                </span>
              </div>
            </div>
          </div>

          {/* Right Form Panel */}
          <div className="lg:col-span-3 p-5 sm:p-7">
            {/* Role Segmented Tabs (Strictly Student, Teacher, Admin — No Parent Login) */}
            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg mb-5" role="tablist">
              {(
                [
                  { id: 'student', label: 'Student', icon: UserCheck },
                  { id: 'teacher', label: 'Teacher', icon: Users },
                  { id: 'admin', label: 'Admin', icon: KeyRound },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={role === id}
                  onClick={() => handleRoleSwitch(id)}
                  className={`flex items-center justify-center gap-1.5 py-2.5 px-2 text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    role === id
                      ? 'bg-white text-blue-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {successMessage && (
              <div
                role="status"
                className="mb-4 p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 flex items-start gap-2.5"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <span>{successMessage}</span>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="mb-4 p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-sm text-rose-800"
              >
                {error}
              </div>
            )}

            {/* Admin First-Run Claim Form when no admin password is configured yet */}
            {role === 'admin' && adminStatus.checked && adminStatus.needsSetup ? (
              <form onSubmit={handleAdminSetup} className="space-y-4">
                <div className="p-4 rounded-lg bg-blue-50 border border-blue-200 text-sm text-blue-900">
                  <p className="font-semibold">First-Run Administrator Setup</p>
                  <p className="mt-1 text-xs text-blue-800 leading-relaxed">
                    No administrator password has been configured yet. Create the chief
                    administrator account (<span className="font-mono font-semibold">SBR-ADM-01</span>)
                    now to unlock the Administrator Dashboard.
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5">
                    Administrator Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={setupName}
                    onChange={(e) => setSetupName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:border-blue-600 focus:ring-2 focus:ring-blue-100 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5">
                    Official School Email
                  </label>
                  <input
                    type="email"
                    required
                    value={setupEmail}
                    onChange={(e) => setSetupEmail(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:border-blue-600 focus:ring-2 focus:ring-blue-100 outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1.5">
                      Create Password (min 8 chars)
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={setupPassword}
                      onChange={(e) => setSetupPassword(e.target.value)}
                      placeholder="Enter strong password"
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:border-blue-600 focus:ring-2 focus:ring-blue-100 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1.5">
                      Confirm Password
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={setupConfirm}
                      onChange={(e) => setSetupConfirm(e.target.value)}
                      placeholder="Re-enter password"
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:border-blue-600 focus:ring-2 focus:ring-blue-100 outline-none"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                >
                  {loading ? 'Configuring Administrator...' : 'Claim Administrator Account & Sign In'}
                </button>
              </form>
            ) : forgotStep === 'request' ? (
              /* FORGOT PASSWORD STEP 1: ENTER REGISTERED MOBILE / EMAIL */
              <form onSubmit={handleRequestPasswordRecovery} className="space-y-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">
                    Forgot Password ({role === 'student' ? 'Student' : role === 'teacher' ? 'Teacher' : 'Administrator'})
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Enter your registered mobile number or email address to verify your account and
                    request a secure 6-digit password recovery code.
                  </p>
                </div>

                <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5">
                  <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-semibold">Free Plan Recovery Notice</p>
                    <p className="leading-relaxed">
                      Automatic SMS/Email OTP gateways require a paid third-party service. On this
                      free deployment, submitting this request logs a secure recovery ticket so the
                      School Administrator can approve and provide your one-time 6-digit code
                      (valid for 15 minutes).
                    </p>
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5">
                    Registered Mobile Number or Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      value={recoveryContact}
                      onChange={(e) => setRecoveryContact(e.target.value)}
                      placeholder="e.g. 9845012345 or email@example.com"
                      className="w-full pl-9 pr-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:border-blue-600 focus:ring-2 focus:ring-blue-100 outline-none"
                    />
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                  <button
                    type="submit"
                    disabled={loading}
                    className="flex-1 py-2.5 px-4 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                  >
                    {loading ? 'Submitting Request...' : 'Request Recovery Code'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setForgotStep('verify');
                      setError(null);
                    }}
                    className="py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium rounded-lg transition-colors cursor-pointer"
                  >
                    I Already Have a Code
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setForgotStep('none');
                    setError(null);
                  }}
                  className="text-xs font-semibold text-blue-700 hover:text-blue-900 cursor-pointer"
                >
                  ← Return to Sign In
                </button>
              </form>
            ) : forgotStep === 'verify' ? (
              /* FORGOT PASSWORD STEP 2: ENTER 6-DIGIT CODE + NEW PASSWORD */
              <form onSubmit={handleVerifyAndResetPassword} className="space-y-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">
                    Verify Recovery Code & Set New Password
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Enter your registered mobile/email, the 6-digit recovery code issued by the
                    School Administrator, and your new password.
                  </p>
                </div>

                {recoveryNotice && (
                  <div className="p-3.5 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-900 leading-relaxed">
                    {recoveryNotice}
                  </div>
                )}

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5">
                    Registered Mobile Number or Email
                  </label>
                  <input
                    type="text"
                    required
                    value={recoveryContact}
                    onChange={(e) => setRecoveryContact(e.target.value)}
                    placeholder="Enter your registered mobile or email"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:border-blue-600 focus:ring-2 focus:ring-blue-100 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5">
                    6-Digit Recovery Code (OTP)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
                    placeholder="Enter 6-digit code"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm font-mono tracking-widest focus:border-blue-600 focus:ring-2 focus:ring-blue-100 outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1.5">
                      New Password (min {role === 'admin' ? 8 : 6} chars)
                    </label>
                    <input
                      type="password"
                      required
                      minLength={role === 'admin' ? 8 : 6}
                      value={newResetPassword}
                      onChange={(e) => setNewResetPassword(e.target.value)}
                      placeholder="New password"
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:border-blue-600 focus:ring-2 focus:ring-blue-100 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1.5">
                      Confirm New Password
                    </label>
                    <input
                      type="password"
                      required
                      minLength={role === 'admin' ? 8 : 6}
                      value={confirmResetPassword}
                      onChange={(e) => setConfirmResetPassword(e.target.value)}
                      placeholder="Re-enter password"
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:border-blue-600 focus:ring-2 focus:ring-blue-100 outline-none"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                >
                  {loading ? 'Resetting Password...' : 'Verify Code & Reset Password'}
                </button>

                <div className="flex items-center justify-between text-xs pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setForgotStep('request');
                      setError(null);
                    }}
                    className="font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    Request a new code
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setForgotStep('none');
                      setError(null);
                    }}
                    className="font-semibold text-blue-700 hover:text-blue-900 cursor-pointer"
                  >
                    ← Back to Sign In
                  </button>
                </div>
              </form>
            ) : (
              /* STANDARD SIGN-IN FORM */
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">
                    {role === 'student'
                      ? 'Student Portal Login'
                      : role === 'teacher'
                      ? 'Teacher Portal Login'
                      : 'Administrator Login'}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {role === 'student'
                      ? 'Enter your official SBR Student ID / Admission Number and password.'
                      : role === 'teacher'
                      ? 'Enter your official Teacher ID and password to access your classes.'
                      : 'Authorized school office administrators only (ID: SBR-ADM-01).'}
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5">
                    {role === 'student'
                      ? 'Student ID / Admission Number'
                      : role === 'teacher'
                      ? 'Teacher ID'
                      : 'Administrator ID'}
                  </label>
                  <input
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder={
                      role === 'student'
                        ? 'Enter Student ID (e.g. SBR-C10-01)'
                        : role === 'teacher'
                        ? 'Enter Teacher ID (e.g. SBR-HS-01)'
                        : 'SBR-ADM-01'
                    }
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm font-mono focus:border-blue-600 focus:ring-2 focus:ring-blue-100 outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-sm font-medium text-slate-700">Password</label>
                    {role !== 'teacher' && (
                      <button
                        type="button"
                        onClick={() => {
                          setForgotStep('request');
                          setError(null);
                          setSuccessMessage(null);
                        }}
                        className="text-xs font-semibold text-blue-700 hover:text-blue-900 cursor-pointer"
                      >
                        Forgot Password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full pl-3.5 pr-10 py-2.5 rounded-lg border border-slate-300 text-sm focus:border-blue-600 focus:ring-2 focus:ring-blue-100 outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                >
                  {loading
                    ? 'Verifying Credentials...'
                    : role === 'student'
                    ? 'Sign In as Student'
                    : role === 'teacher'
                    ? 'Sign In as Teacher'
                    : 'Sign In as Administrator'}
                </button>

                <p className="text-xs text-slate-500 pt-2 border-t border-slate-100 leading-relaxed">
                  {role === 'teacher' ? (
                    <>
                      Teachers sign in directly using their official Teacher ID and permanent
                      school-assigned password. Contact the SBR Public School office for login
                      assistance.
                    </>
                  ) : (
                    <>
                      Need login credentials or unable to sign in? Contact the SBR Public School
                      office or use <span className="font-semibold text-slate-700">Forgot Password</span>{' '}
                      with your registered mobile number or email address.
                    </>
                  )}
                </p>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
