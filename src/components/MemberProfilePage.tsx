import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, CheckCircle2, LockKeyhole } from 'lucide-react';
import type { UserProfile } from '../types';
import type { MemberDetailsUpdate } from '../utils/memberProfile';
import { MOHALLA_OPTIONS } from '../utils/mockData';
import { translations, type LanguageType } from '../utils/translations';
import { emailRecoverySupportLink } from '../utils/authHelpers';
import ProfilePhotoUpload from './ProfilePhotoUpload';
import ContactVerificationForm from './ContactVerificationForm';
import EquipmentListEditor from './EquipmentListEditor';

interface MemberProfilePageProps {
  lang: LanguageType;
  member: UserProfile;
  onBackToPortal: () => void;
  onSave: (updates: MemberDetailsUpdate) => Promise<void>;
  onPhotoUploaded: (url: string) => void;
  onMobileVerified: (mobile: string) => void;
  canRecoverEmail: boolean;
  onEmailRecovered: (email: string, its: string) => void;
}

type EquipmentField = 'cameras' | 'lenses' | 'other_equipment';
type ProfileForm = Record<Exclude<keyof MemberDetailsUpdate, EquipmentField>, string>;
type EquipmentForm = Record<EquipmentField, string[]>;

const personalFields = [
  { key: 'full_name', label: 'Full name', autoComplete: 'name' },
  { key: 'full_name_ar', label: 'Full name in Arabic', dir: 'rtl' },
  { key: 'city_raza', label: 'City', autoComplete: 'address-level2' },
] as const;

const equipmentFields = [
  { key: 'cameras', label: 'Cameras', itemLabel: 'camera', placeholder: 'Sony A7 IV' },
  { key: 'lenses', label: 'Lenses', itemLabel: 'lens', placeholder: 'Sony 24–70 mm f/2.8' },
  { key: 'other_equipment', label: 'Other equipment', itemLabel: 'equipment', placeholder: 'Tripod' },
] as const;

const inputClass = 'w-full border border-editorial-border bg-editorial-bg px-3 py-2.5 text-sm text-editorial-ink focus:outline-none focus:ring-2 focus:ring-editorial-accent';
const labelClass = 'flex min-w-0 flex-col gap-1.5 text-sm font-semibold text-[#5C130F]';

function equipmentList(items: string[]) {
  return items.map(item => item.trim()).filter(Boolean);
}

export default function MemberProfilePage({ lang, member, onBackToPortal, onSave, onPhotoUploaded, onMobileVerified, canRecoverEmail, onEmailRecovered }: MemberProfilePageProps) {
  const [draft, setDraft] = useState<Partial<ProfileForm>>({});
  const [equipmentDraft, setEquipmentDraft] = useState<Partial<EquipmentForm>>({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [editingMobile, setEditingMobile] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    titleRef.current?.focus({ preventScroll: true });
  }, []);

  const saved: ProfileForm = {
    full_name: member.fullName,
    full_name_ar: member.fullNameAr ?? '',
    city_raza: member.cityRaza ?? '',
    mohalla: member.mohalla ?? '',
  };
  const savedEquipment: EquipmentForm = {
    cameras: member.cameras ?? [],
    lenses: member.lenses ?? [],
    other_equipment: member.otherEquipment?.split(/\r?\n/) ?? [],
  };
  const values = { ...saved, ...draft };
  const equipment = { ...savedEquipment, ...equipmentDraft };
  const changedEquipment = equipmentFields.filter(({ key }) =>
    equipmentDraft[key] && JSON.stringify(equipmentList(equipment[key])) !== JSON.stringify(equipmentList(savedEquipment[key]))
  );
  const hasChanges = changedEquipment.length > 0 || (Object.keys(draft) as (keyof ProfileForm)[]).some(key => values[key] !== saved[key]);
  const hasLegacyMohalla = saved.mohalla && !MOHALLA_OPTIONS.includes(saved.mohalla);

  const updateField = (key: keyof ProfileForm, value: string) => {
    setDraft(previous => ({ ...previous, [key]: value }));
    setMessage('');
    setError('');
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!hasChanges || saving) return;

    const updates: MemberDetailsUpdate = {};
    for (const key of Object.keys(draft) as (keyof ProfileForm)[]) {
      if (values[key] === saved[key]) continue;

      const value = values[key].trim();
      if (key === 'full_name') {
        if (value.length < 3) {
          setError('Enter at least three characters for your full name.');
          return;
        }
        updates.full_name = value;
      } else {
        updates[key] = value || null;
      }
    }

    for (const { key } of changedEquipment) {
      const items = equipmentList(equipment[key]);
      if (key === 'other_equipment') updates.other_equipment = items.join('\n') || null;
      else updates[key] = items;
    }

    setSaving(true);
    setError('');
    setMessage('');
    try {
      await onSave(updates);
      setDraft({});
      setEquipmentDraft({});
      setMessage('Profile saved.');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save your profile. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
      <button
        type="button"
        onClick={onBackToPortal}
        className="mb-4 inline-flex items-center gap-2 rounded-sm px-1 py-1 text-sm font-semibold text-[#5C130F] hover:underline focus-visible:ring-2 focus-visible:ring-editorial-accent"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        {translations[lang].backToPortal}
      </button>
      <header className="editorial-card flex items-center justify-between gap-5 border-l-4 border-l-[#BA8332] p-5 sm:p-7">
        <div className="min-w-0">
          <h1 ref={titleRef} tabIndex={-1} className="font-serif text-3xl font-semibold text-[#5C130F] sm:text-4xl">My profile</h1>
          <p className="mt-2 break-words text-sm text-editorial-ink">{member.fullName}</p>
          <p className="mt-1 text-xs text-editorial-ink/75">ITS <span className="font-mono">{member.itsNumber}</span></p>
        </div>
        <ProfilePhotoUpload src={member.avatarUrl} name={member.fullName} itsNumber={member.itsNumber} onUploaded={onPhotoUploaded} />
      </header>

      <div className="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <form onSubmit={handleSubmit} className="space-y-5">
          <fieldset disabled={saving} className="min-w-0 space-y-5">
            <legend className="sr-only">Editable profile details</legend>
            <section aria-labelledby="personal-details" className="editorial-card p-5 sm:p-7">
              <h2 id="personal-details" className="font-serif text-xl font-semibold text-[#5C130F]">Personal details</h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {personalFields.map(field => (
                  <label key={field.key} className={labelClass}>
                    {field.label}
                    <input
                      className={inputClass}
                      autoComplete={'autoComplete' in field ? field.autoComplete : undefined}
                      dir={'dir' in field ? field.dir : undefined}
                      value={values[field.key]}
                      onChange={event => updateField(field.key, event.currentTarget.value)}
                    />
                  </label>
                ))}
                <label className={labelClass}>
                  Mohalla
                  <select className={inputClass} value={values.mohalla} onChange={event => updateField('mohalla', event.currentTarget.value)}>
                    <option value="">Select a mohalla</option>
                    {hasLegacyMohalla ? <option value={saved.mohalla}>{saved.mohalla}</option> : null}
                    {MOHALLA_OPTIONS.map(mohalla => <option key={mohalla} value={mohalla}>{mohalla}</option>)}
                  </select>
                </label>
              </div>
            </section>

            <section aria-labelledby="profile-equipment" className="editorial-card p-5 sm:p-7">
              <h2 id="profile-equipment" className="font-serif text-xl font-semibold text-[#5C130F]">Equipment</h2>
              <div className="mt-4 grid gap-5 sm:grid-cols-2">
                {equipmentFields.map(field => (
                  <div key={field.key} className={field.key === 'other_equipment' ? 'sm:col-span-2' : undefined}>
                    <EquipmentListEditor
                      label={field.label}
                      itemLabel={field.itemLabel}
                      placeholder={field.placeholder}
                      items={equipment[field.key]}
                      onChange={items => {
                        setEquipmentDraft(previous => ({ ...previous, [field.key]: items }));
                        setMessage('');
                        setError('');
                      }}
                    />
                  </div>
                ))}
              </div>
            </section>
          </fieldset>

          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={!hasChanges || saving} className="bg-[#5C130F] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#46110e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#BA8332] disabled:cursor-not-allowed disabled:opacity-50">
              {saving ? 'Saving…' : 'Save changes'}
            </button>
            {message ? <p role="status" className="flex items-center gap-1.5 text-sm text-green-800"><CheckCircle2 aria-hidden="true" className="size-4" />{message}</p> : null}
            {error ? <p role="alert" className="text-sm text-red-800">{error}</p> : null}
          </div>
        </form>

        <div className="min-w-0 space-y-5">
          <section aria-labelledby="profile-contact" className="editorial-card p-5 sm:p-7">
            <h2 id="profile-contact" className="font-serif text-xl font-semibold text-[#5C130F]">Contact details</h2>
            <dl className="mt-4 space-y-4 text-sm">
              <div>
                <dt className="font-semibold text-[#5C130F]">Email address</dt>
                <dd className="mt-1 break-words">{member.email || 'Not provided'}</dd>
              </div>
              <div>
                <dt className="font-semibold text-[#5C130F]">Mobile number</dt>
                <dd className="mt-1 break-words">{member.mobile || 'Not provided'}</dd>
              </div>
            </dl>
            <div className="mt-4 border-t border-editorial-border pt-4">
              <button
                type="button"
                aria-expanded={editingMobile}
                aria-controls="change-mobile-number"
                onClick={() => setEditingMobile(!editingMobile)}
                className="text-left text-sm font-semibold text-[#5C130F] underline underline-offset-4"
              >
                {editingMobile ? 'Close mobile change' : 'Change mobile number'}
              </button>
              <div id="change-mobile-number" className="mt-3" hidden={!editingMobile}>
                {editingMobile ? (
                  <>
                    <p className="mb-3 text-sm text-editorial-ink/75">We’ll send a code to your current sign-in email.</p>
                    <ContactVerificationForm kind="mobile" onVerified={onMobileVerified} />
                  </>
                ) : null}
              </div>
              <p className="mt-3 flex items-start gap-2 text-sm text-editorial-ink/75">
                <LockKeyhole aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[#5C130F]" />
                <span><a href={emailRecoverySupportLink} className="font-semibold text-[#5C130F] underline underline-offset-4">Contact IT</a> to change your sign-in email, even if you no longer have access to it.</span>
              </p>
            </div>
          </section>

          {canRecoverEmail ? (
            <section aria-labelledby="it-email-recovery" className="editorial-card p-5 sm:p-7">
              <h2 id="it-email-recovery" className="font-serif text-xl font-semibold text-[#5C130F]">IT email recovery</h2>
              <p className="mb-4 mt-2 text-sm text-editorial-ink/75">Confirm the member’s identity first. Send a code to the new address and ask the member for that code.</p>
              <ContactVerificationForm kind="email" onVerified={onEmailRecovered} />
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
