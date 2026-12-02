import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { LanguageType, translations } from '../utils/translations';
import PaintSplashReveal from './PaintSplashReveal';
import { hasSeenLandingIntro, rememberLandingIntro } from '../utils/landingIntro';

interface LandingHeroProps {
  lang: LanguageType;
  isSignedIn?: boolean;
  onJoinClick: () => void;
  onLoginClick: () => void;
}

export default function LandingHero({ lang, isSignedIn = false, onJoinClick, onLoginClick }: LandingHeroProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [shouldPlayIntro] = useState(() => !isSignedIn && !hasSeenLandingIntro()
    && !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [isPlaying, setIsPlaying] = useState(false);
  const [hasEnded, setHasEnded] = useState(!shouldPlayIntro);
  const [isReady, setIsReady] = useState(!shouldPlayIntro);
  const [revealUnavailable, setRevealUnavailable] = useState(false);
  const finishReveal = useCallback(() => setIsReady(true), []);
  const handleRevealUnavailable = useCallback(() => setRevealUnavailable(true), []);
  const phase = !hasEnded ? 'logo' : isReady ? 'ready' : 'revealing';

  useEffect(() => {
    if (!hasEnded || isReady || !revealUnavailable) return;
    const timer = window.setTimeout(finishReveal, 2000);
    return () => window.clearTimeout(timer);
  }, [hasEnded, isReady, revealUnavailable, finishReveal]);
  const [hasError, setHasError] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const isRtl = lang === 'ar';
  const t = translations[lang];

  useEffect(() => {
    // Count the first visit immediately, including an interrupted or skipped intro.
    rememberLandingIntro();
    if (shouldPlayIntro) {
      void videoRef.current?.play().catch(() => setIsPlaying(false));
    }
  }, [shouldPlayIntro]);

  useEffect(() => {
    if (!isSignedIn) return;
    videoRef.current?.pause();
    setIsPlaying(false);
    setHasEnded(true);
    setIsReady(true);
  }, [isSignedIn]);

  const togglePlayback = () => {
    const video = videoRef.current;
    if (!video) return;
    if (!video.paused) {
      video.pause();
      return;
    }
    if (hasEnded || video.ended || hasError) {
      video.currentTime = 0;
      setHasEnded(false);
      setIsReady(false);
      window.scrollTo({ top: 0, behavior: 'instant' });
      if (hasError) {
        setHasError(false);
        video.load();
      }
    }
    void video.play().catch(() => setIsPlaying(false));
  };

  const toggleSound = () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setIsMuted(video.muted);
    if (!hasEnded && !video.muted && video.paused && !video.ended) {
      void video.play().catch(() => setIsPlaying(false));
    }
  };

  const skipIntro = () => {
    videoRef.current?.pause();
    setIsPlaying(false);
    setHasEnded(true);
    setIsReady(true);
  };

  const playbackLabel = hasError
    ? (isRtl ? 'إعادة المحاولة' : 'Retry animation')
    : hasEnded
    ? (isRtl ? 'إعادة العرض' : 'Replay')
    : isPlaying ? (isRtl ? 'إيقاف مؤقت' : 'Pause') : (isRtl ? 'تشغيل' : 'Play');
  const soundLabel = isMuted ? (isRtl ? 'تشغيل الصوت' : 'Sound on') : (isRtl ? 'كتم الصوت' : 'Mute');

  return (
    <section className="landing-hero" data-phase={phase} data-reveal-fallback={revealUnavailable} data-playing={isPlaying} aria-label={isRtl ? 'مرحباً بكم في المصورين' : 'Welcome to Al Musawareen'} dir={isRtl ? 'rtl' : 'ltr'}>
      <div className="landing-hero-inner">
        <div className="landing-film">
          <div className={`landing-film-screen landing-film-screen--logo ${hasEnded ? 'landing-film-screen--revealed' : ''}`}>
            {hasError && (
              <div className="landing-film-fallback" role="status">
                <img src="/images/logo.svg" alt="Al Musawareen" />
                <p>{isRtl ? 'تعذر تشغيل الشعار. يرجى إعادة المحاولة.' : 'The logo animation could not load. Please retry.'}</p>
              </div>
            )}
              <video
                ref={videoRef}
                src="/videos/al-musawareen-logo-faded.mp4"
                poster="/images/logo.svg"
                hidden={hasError}
                aria-hidden={hasEnded || hasError}
                muted={isMuted}
                playsInline
                preload="auto"
                aria-label={isRtl ? 'فيلم المصورين' : 'Al Musawareen logo animation with original audio'}
                onPlay={() => { setIsPlaying(true); setHasEnded(false); setIsReady(false); setHasError(false); }}
                onPause={() => setIsPlaying(false)}
                onEnded={() => { setIsPlaying(false); setHasEnded(true); }}
                onVolumeChange={event => setIsMuted(event.currentTarget.muted)}
                onError={() => { setIsPlaying(false); setHasEnded(false); setHasError(true); }}
              />
            <img
              className="landing-introduction-photo"
              src="/images/photographers-introduction.jpg"
              alt={isRtl ? 'مصورون يوثقون المناسبة' : 'Al Musawareen photographers documenting the gathering'}
              aria-hidden={!hasEnded}
              fetchPriority="high"
            />
            <PaintSplashReveal active={hasEnded} immediate={isReady} onComplete={finishReveal} onUnavailable={handleRevealUnavailable} />
          </div>
            <div className="landing-video-controls">
              <button type="button" onClick={togglePlayback} className="landing-media-control" aria-label={playbackLabel}>
                {hasEnded || hasError ? <RotateCcw size={15} /> : isPlaying ? <Pause size={15} /> : <Play size={15} />}
                <span>{playbackLabel}</span>
              </button>
              <button type="button" onClick={toggleSound} className="landing-media-control" aria-label={soundLabel}>
                {isMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
                <span>{soundLabel}</span>
              </button>
              {!isReady && <button type="button" className="landing-media-control" onClick={skipIntro}>{isRtl ? 'تخطي المقدمة' : 'Skip intro'}</button>}
            </div>
        </div>
        <div className="landing-welcome" inert={!isReady} aria-hidden={!isReady}>
          <p className="landing-welcome-eyebrow">{t.title}</p>
          <h1 className="landing-welcome-title">{t.welcomeTitle}</h1>
          <div className="landing-welcome-rule" aria-hidden="true" />
          <p className="landing-welcome-description">{t.welcomeDesc}</p>
          <div className="landing-entry-actions">
            <button type="button" onClick={onJoinClick} className="landing-register">
              {t.register}<ArrowRight size={17} className={isRtl ? 'rotate-180' : ''} />
            </button>
            <button type="button" onClick={onLoginClick} className="landing-signin">{t.login}</button>
          </div>
        </div>
      </div>
    </section>
  );
}
