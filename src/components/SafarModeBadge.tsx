import { translations, type LanguageType } from '../utils/translations';
import type { SafarModeStatus } from '../utils/safarMode';

interface SafarModeBadgeProps {
  lang: LanguageType;
  status: SafarModeStatus;
  description?: string;
  onRetry?: () => void;
}

export default function SafarModeBadge({ lang, status, description, onRetry }: SafarModeBadgeProps) {
  const t = translations[lang];
  const labels = {
    loading: t.safarModeStatusLoading,
    active: t.safarModeStatusOn,
    inactive: t.safarModeStatusOff,
    unavailable: t.safarModeStatusUnavailable,
  };
  const isActive = status === 'active';
  const isConfirmed = isActive || status === 'inactive';

  return (
    <div className="space-y-1">
      <div role="status" className="space-y-1">
        <span className={`text-[9px] sm:text-[10px] font-sans font-semibold px-2.5 py-1 rounded-md uppercase tracking-wider inline-flex items-center gap-1.5 ${
          isActive ? 'bg-[#BA8332] text-white shadow-xs' : 'bg-[rgba(186,131,50,0.15)] text-[#5C130F]'
        }`}>
          {isConfirmed ? <span aria-hidden="true" className={`w-1.5 h-1.5 rounded-full ${isActive ? 'bg-white animate-pulse' : 'bg-[#5C130F]'}`} /> : null}
          {labels[status]}
        </span>
        {isConfirmed && description ? <p className="text-[10px] font-sans italic text-[#3A1A14]/70">{description}</p> : null}
      </div>
      {status === 'unavailable' && onRetry ? (
        <button type="button" onClick={onRetry} className="text-[10px] font-semibold text-[#5C130F] underline underline-offset-2">
          {t.safarModeRetry}
        </button>
      ) : null}
    </div>
  );
}
