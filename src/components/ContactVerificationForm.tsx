import { useState, type FormEvent } from 'react';
import { supabase } from '../utils/supabaseClient';

type ContactVerificationFormProps = {
  kind: 'mobile' | 'email';
  onVerified: (value: string, its: string) => void;
};

async function changeContact(body: Record<string, string>) {
  const { data, error } = await supabase.functions.invoke<{ challenge?: string; value?: string }>('member-contact', { body });
  if (error) {
    const response = error.context;
    if (response instanceof Response) {
      const result = await response.json().catch(() => null);
      if (typeof result?.error === 'string') throw new Error(result.error);
    }
    throw new Error('Could not complete your request. Please try again.');
  }
  if (!data) throw new Error('Could not complete your request. Please try again.');
  return data;
}

const fieldClass = 'flex flex-col gap-1.5 text-sm font-semibold text-[#5C130F]';
const inputClass = 'w-full min-w-0 border border-editorial-border bg-editorial-bg px-3 py-2 text-sm text-editorial-ink focus:outline-none focus:ring-2 focus:ring-editorial-accent';
const buttonClass = 'bg-[#5C130F] px-3 py-2 text-sm font-semibold text-white hover:bg-[#46110e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#BA8332] disabled:opacity-50';
const linkClass = 'text-left text-sm font-semibold text-[#5C130F] underline underline-offset-4 disabled:opacity-50';

export default function ContactVerificationForm({ kind, onVerified }: ContactVerificationFormProps) {
  const [its, setIts] = useState('');
  const [value, setValue] = useState('');
  const [challenge, setChallenge] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const isEmail = kind === 'email';

  const requestCode = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await changeContact({ action: 'request', kind, its, value });
      if (!result.challenge) throw new Error('Could not issue a verification code. Please try again.');
      setChallenge(result.challenge);
      setCode('');
      setMessage(isEmail ? 'Code sent to the new email address.' : 'Code sent to your current sign-in email.');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not send the verification code.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    if (!challenge) {
      await requestCode();
      return;
    }

    setBusy(true);
    setError('');
    try {
      const result = await changeContact({ action: 'verify', kind, challenge, code });
      if (!result.value) throw new Error('Could not save the change. Please try again.');
      onVerified(result.value, its.trim());
      setChallenge('');
      setCode('');
      setIts('');
      setValue('');
      setMessage(isEmail ? 'Sign-in email updated.' : 'Mobile number updated.');
    } catch (verifyError) {
      setError(verifyError instanceof Error ? verifyError.message : 'Could not verify the code.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      {isEmail ? (
        <label className={fieldClass}>
          Member ITS number
          <input className={inputClass} inputMode="numeric" pattern="[0-9]{8}" maxLength={8} required value={its} readOnly={Boolean(challenge)} disabled={busy} onChange={event => setIts(event.target.value)} />
        </label>
      ) : null}

      <label className={fieldClass}>
        {isEmail ? 'New email address' : 'New mobile number'}
        <input className={inputClass} type={isEmail ? 'email' : 'tel'} autoComplete={isEmail ? 'off' : 'tel'} required value={value} readOnly={Boolean(challenge)} disabled={busy} onChange={event => setValue(event.target.value)} />
      </label>

      {challenge ? (
        <label className={fieldClass}>
          Six-digit code
          <input className={inputClass} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} disabled={busy} onChange={event => setCode(event.target.value.replace(/\D/g, ''))} />
        </label>
      ) : null}

      <button type="submit" className={buttonClass} disabled={busy}>
        {challenge ? (busy ? 'Verifying…' : 'Verify and save') : (busy ? 'Sending…' : 'Send code')}
      </button>

      {challenge ? (
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          <button type="button" className={linkClass} disabled={busy} onClick={() => void requestCode()}>Send a new code</button>
          <button type="button" className={linkClass} disabled={busy} onClick={() => {
            setChallenge('');
            setCode('');
            setError('');
            setMessage('');
          }}>Start over</button>
        </div>
      ) : null}

      {message ? <p role="status" className="text-sm text-green-800">{message}</p> : null}
      {error ? <p role="alert" className="text-sm text-red-800">{error}</p> : null}
    </form>
  );
}
