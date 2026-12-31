import { AuthFlow } from '../components/AuthFlow';
import { useLang } from '../i18n/useLang';
import type { User } from '../auth/authService';

/**
 * Shown when someone is not signed in and arrives at /connect (from Claude or ChatGPT, or by hand). They sign in first,
 * then come straight back to the same address, including the pending connection request, to read what the app asks for
 * and choose Allow or Deny. Nothing is connected before that.
 */
export default function ConnectSignIn({ onLoginSuccess }: { onLoginSuccess: (user: User) => void }) {
  const { t, lang } = useLang();
  const here = `${window.location.pathname}${window.location.search}`;
  const asking = new URLSearchParams(window.location.search).has('request');
  return (
    <main className="fixed inset-0 z-50 flex justify-center overflow-y-auto overflow-x-hidden overscroll-contain bg-black px-4 pb-[max(2rem,env(safe-area-inset-bottom))] pt-[max(2rem,env(safe-area-inset-top))] text-white antialiased">
      <div aria-hidden className="pointer-events-none absolute -top-40 right-[-8rem] h-[28rem] w-[28rem] rounded-full bg-white/[0.07] blur-3xl" />
      <div className="relative w-full max-w-md">
        <header className="mb-7 flex items-start gap-4">
          <svg role="img" aria-label="Makdive" width="34" height="34" viewBox="0 0 64 64" fill="none" className="mt-1 text-white"><path d="M11 42V12L32 54 53 12v30" stroke="currentColor" strokeWidth="7" strokeLinejoin="miter" /></svg>
          <div>
            <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.03em]">Sign in first</h1>
            <p className="mt-1 text-[15px] text-neutral-400">{asking ? 'Then you can review what the app asks for and choose Allow or Deny.' : 'Then set up marking with your own AI.'}</p>
          </div>
        </header>
        <section aria-label="Sign in" className="rounded-3xl border border-white/10 bg-white/[0.055] p-5 backdrop-blur-xl [--accent:#fff] [--accent-text:#fff] [--border:#3a3a3d] [--field:#0b0b0c] [--muted:#a1a1aa] [--text:#fff] [--btn-bg:#fff] [--btn-text:#000] [--btn-hover:#e5e5e5] [--btn-border:transparent]">
          <AuthFlow t={t} locale={lang} destination={here} onLoginSuccess={onLoginSuccess} onTerms={() => { window.location.href = '/terms'; }} onPrivacy={() => { window.location.href = '/privacy'; }} />
        </section>
        <p className="mt-4 px-1 text-[13px] leading-5 text-neutral-500">Nothing is connected until you choose Allow.</p>
      </div>
    </main>
  );
}
