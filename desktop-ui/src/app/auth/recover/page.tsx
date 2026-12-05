'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'use-intl';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import toast from 'react-hot-toast';
import { ArrowLeft, Check, Eye, EyeOff } from 'lucide-react';

type RecoverStep = 1 | 2 | 3;

export default function RecoverAccessPage() {
  const router = useRouter();
  const t = useTranslations('auth');
  const tSetup = useTranslations('setup');

  const [step, setStep] = useState<RecoverStep>(1);
  const [email, setEmail] = useState('');
  const [pinDigits, setPinDigits] = useState<string[]>(['', '', '', '']);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [pinAvailable, setPinAvailable] = useState<boolean | null>(null);
  const digitRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    api
      .get('/auth/setup/status')
      .then(({ data }) => setPinAvailable(!!data.masterPinAvailable))
      .catch(() => {
        console.warn('[RecoverAccess] Could not verify Master PIN availability');
        setPinAvailable(false);
      });
  }, []);

  useEffect(() => {
    if (step === 2) {
      digitRefs.current[0]?.focus();
    }
  }, [step]);

  const masterPin = pinDigits.join('');
  const passwordsEntered = newPassword.length > 0 && confirmPassword.length > 0;
  const passwordsMatch = !passwordsEntered || newPassword === confirmPassword;

  const isPasswordValid = (password: string) => {
    if (!password || password.length < 8) return false;
    if (!/[A-Z]/.test(password)) return false;
    if (!/[a-z]/.test(password)) return false;
    if (!/[0-9]/.test(password)) return false;
    return true;
  };

  const handleAccountNext = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!email.trim()) return;
    setStep(2);
  };

  const handleDigitChange = (index: number, raw: string) => {
    const cleaned = raw.replace(/\D/g, '');
    const next = [...pinDigits];
    next[index] = cleaned ? cleaned[0] : '';
    setPinDigits(next);
    setFormError(null);
    if (cleaned && index < pinDigits.length - 1) {
      digitRefs.current[index + 1]?.focus();
    }
  };

  const handleDigitKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !pinDigits[index] && index > 0) {
      digitRefs.current[index - 1]?.focus();
    }
  };

  const handleDigitPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 4);
    if (!pasted) return;
    const next = ['', '', '', ''];
    pasted.split('').forEach((char, idx) => {
      next[idx] = char;
    });
    setPinDigits(next);
    setFormError(null);
    const focusIndex = Math.min(pasted.length, 3);
    digitRefs.current[focusIndex]?.focus();
  };

  const handleVerifyNext = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!/^\d{4}$/.test(masterPin)) {
      setFormError(t('recoverPinFormat'));
      return;
    }
    setStep(3);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!/^\d{4}$/.test(masterPin)) {
      setFormError(t('recoverPinFormat'));
      setStep(2);
      return;
    }
    if (!isPasswordValid(newPassword)) {
      setFormError(t('recoverPasswordRequirements'));
      return;
    }
    if (newPassword !== confirmPassword) {
      setFormError(t('recoverPasswordMismatch'));
      return;
    }

    setLoading(true);
    try {
      await api.post('/auth/recover-password', {
        email: email.trim(),
        master_pin: masterPin,
        new_password: newPassword,
      });
      toast.success(t('recoverSuccess'));
      router.push('/auth/login');
    } catch (err: unknown) {
      const error = err as { response?: { status?: number; data?: { error?: string } } };
      const status = error.response?.status;

      if (status === 503) {
        setFormError(t('recoverPinUnavailable'));
      } else if (status === 429) {
        setFormError(t('recoverRateLimited'));
      } else if (status === 403) {
        setFormError(t('recoverWrongPin'));
        setStep(2);
      } else if (status === 404) {
        setFormError(t('recoverNoOwner'));
        setStep(1);
      } else {
        setFormError(t('recoverErrorGeneric'));
      }
    } finally {
      setLoading(false);
    }
  };

  const steps: Array<{ id: RecoverStep; label: string }> = [
    { id: 1, label: '1. Account' },
    { id: 2, label: '2. Verify' },
    { id: 3, label: '3. Reset' },
  ];

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-background px-4 pt-14 pb-10">
      <div className="w-full max-w-[480px] mx-auto">
        <div className="text-center mb-6">
          <img
            src="/logo.png"
            alt="Order It Up"
            width={72}
            height={72}
            className="mx-auto mb-3 object-contain"
          />
          <h1 className="text-2xl font-bold tracking-tight text-foreground">{t('recoverTitle')}</h1>
          <p className="text-muted-foreground text-sm mt-1">{t('recoverSubtitle')}</p>
        </div>

        <Card className="shadow-sm border-border/80">
          <CardContent className="pt-6">
            {pinAvailable === null ? (
              <p className="text-sm text-muted-foreground text-center py-6">{t('recoverChecking')}</p>
            ) : pinAvailable === false ? (
              <div className="text-center py-4 space-y-4">
                <p className="text-sm text-destructive font-medium">{t('recoverPinUnavailable')}</p>
                <button
                  type="button"
                  onClick={() => router.push('/auth/login')}
                  className="inline-flex items-center justify-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
                >
                  <ArrowLeft className="w-4 h-4 rtl-flip" /> {t('recoverBackToLogin')}
                </button>
              </div>
            ) : (
              <>
                <nav aria-label="Password reset progress" className="mb-7">
                  <ol className="flex items-center justify-between w-full">
                    {steps.map((item, idx) => {
                      const isCompleted = step > item.id;
                      const isActive = step === item.id;
                      return (
                        <li key={item.id} className="contents">
                          <div className="flex items-center gap-2 shrink-0">
                            {isCompleted ? (
                              <span className="w-6 h-6 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center justify-center">
                                <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
                              </span>
                            ) : isActive ? (
                              <span className="w-6 h-6 rounded-full bg-[#F07928] text-white text-xs font-semibold flex items-center justify-center shadow-xs">
                                {item.id}
                              </span>
                            ) : (
                              <span className="w-6 h-6 rounded-full bg-muted text-muted-foreground text-xs font-medium flex items-center justify-center border border-border">
                                {item.id}
                              </span>
                            )}
                            <span
                              className={`text-xs font-medium ${
                                isActive
                                  ? 'text-[#F07928] font-semibold'
                                  : isCompleted
                                    ? 'text-foreground'
                                    : 'text-muted-foreground'
                              }`}
                            >
                              {item.label}
                            </span>
                          </div>
                          {idx < steps.length - 1 && (
                            <div className="flex-1 h-px bg-border mx-3" aria-hidden="true" />
                          )}
                        </li>
                      );
                    })}
                  </ol>
                </nav>

                {step === 1 && (
                  <form onSubmit={handleAccountNext} className="space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="recover-email">{t('email')}</Label>
                      <Input
                        id="recover-email"
                        type="email"
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder={t('emailPlaceholder')}
                        dir="ltr"
                        required
                      />
                    </div>

                    {formError && (
                      <p className="text-sm text-destructive text-center font-medium">{formError}</p>
                    )}

                    <Button
                      type="submit"
                      className="w-full bg-[#F07928] hover:bg-[#D96A1A] text-white"
                      size="lg"
                    >
                      Continue
                    </Button>
                  </form>
                )}

                {step === 2 && (
                  <form onSubmit={handleVerifyNext} className="space-y-5">
                    <div className="text-center space-y-1">
                      <h2 className="text-lg font-semibold text-foreground">Verify your identity</h2>
                      <p className="text-xs text-muted-foreground">
                        {t('recoverPinHint')}{' '}
                        <span className="font-medium text-foreground" dir="ltr">
                          ({email})
                        </span>
                      </p>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <Label className="text-xs text-muted-foreground">{t('recoverPinLabel')}</Label>
                        <button
                          type="button"
                          onClick={() => setShowPin((prev) => !prev)}
                          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
                        >
                          {showPin ? <EyeOff size={14} /> : <Eye size={14} />}
                          <span>{showPin ? 'Hide' : 'Show'}</span>
                        </button>
                      </div>
                      <div
                        aria-label="4-digit Master PIN"
                        role="group"
                        className="flex items-center justify-center gap-3"
                      >
                        {pinDigits.map((digit, index) => (
                          <input
                            key={index}
                            ref={(el) => {
                              digitRefs.current[index] = el;
                            }}
                            aria-label={`PIN digit ${index + 1}`}
                            type={showPin ? 'text' : 'password'}
                            inputMode="numeric"
                            pattern="[0-9]*"
                            maxLength={1}
                            value={digit}
                            onChange={(e) => handleDigitChange(index, e.target.value)}
                            onKeyDown={(e) => handleDigitKeyDown(index, e)}
                            onPaste={handleDigitPaste}
                            className="w-13 h-13 text-center font-mono text-xl font-semibold tabular-nums rounded-lg bg-background border border-input text-foreground focus:outline-none focus:border-[#F07928] focus:ring-2 focus:ring-[#F07928]/25 transition-all"
                          />
                        ))}
                      </div>
                    </div>

                    {formError && (
                      <p className="text-sm text-destructive text-center font-medium">{formError}</p>
                    )}

                    <Button
                      type="submit"
                      className="w-full bg-[#F07928] hover:bg-[#D96A1A] text-white"
                      size="lg"
                    >
                      Verify &amp; Continue
                    </Button>

                    <div className="text-center">
                      <button
                        type="button"
                        onClick={() => {
                          setFormError(null);
                          setStep(1);
                        }}
                        className="text-xs text-muted-foreground hover:text-foreground transition-colors"
                      >
                        Change email address
                      </button>
                    </div>
                  </form>
                )}

                {step === 3 && (
                  <form onSubmit={handleSubmit} className="space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="new-password">{t('recoverNewPasswordLabel')}</Label>
                      <div className="relative">
                        <Input
                          id="new-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder={t('recoverNewPasswordPlaceholder')}
                          className="pe-10"
                          required
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute end-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground focus:outline-none"
                          tabIndex={-1}
                        >
                          {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="confirm-new-password">{t('recoverConfirmPasswordLabel')}</Label>
                      <Input
                        id="confirm-new-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder={t('recoverConfirmPasswordPlaceholder')}
                        required
                      />
                    </div>

                    {!isPasswordValid(newPassword) && newPassword.length > 0 && (
                      <p className="text-xs font-medium text-red-600">{t('recoverPasswordRequirements')}</p>
                    )}
                    {passwordsEntered && (
                      <p className={`text-xs font-medium ${passwordsMatch ? 'text-green-600' : 'text-red-600'}`}>
                        {passwordsMatch ? tSetup('passwordsMatch') : tSetup('passwordsMismatch')}
                      </p>
                    )}

                    {formError && (
                      <p className="text-sm text-destructive text-center font-medium">{formError}</p>
                    )}

                    <Button
                      type="submit"
                      disabled={loading}
                      className="w-full bg-[#F07928] hover:bg-[#D96A1A] text-white"
                      size="lg"
                    >
                      {loading ? t('recoverSubmitting') : t('recoverSubmit')}
                    </Button>
                  </form>
                )}

                <div className="mt-5 pt-4 border-t border-border text-center">
                  <button
                    type="button"
                    onClick={() => router.push('/auth/login')}
                    className="inline-flex items-center justify-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
                  >
                    <ArrowLeft className="w-4 h-4 rtl-flip" /> {t('recoverBackToLogin')}
                  </button>
                </div>
              </>
            )}
          </CardContent>
        </Card>

        <p className="text-center text-[11px] text-muted-foreground/80 mt-6 tracking-wide">
          Order It Up POS &bull; Developed by <span className="font-semibold text-foreground">IndentDev</span>
        </p>
      </div>
    </div>
  );
}
