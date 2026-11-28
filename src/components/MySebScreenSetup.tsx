import { useLayoutEffect, useRef, useState } from 'react';

type Props = {
  checking: boolean;
  message: string;
  verified: boolean;
  capture: () => Promise<void>;
  resume: () => void;
  sharingCamera: boolean;
  sharingSound: boolean;
};

export default function MySebScreenSetup({ checking, message, verified, capture, resume, sharingCamera, sharingSound }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const fullscreen = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useLayoutEffect(() => {
    const el = dialog.current!;
    fullscreen.current = !!document.fullscreenElement ||
      (document.fullscreenEnabled && document.documentElement.dataset.myseb === '1');
    el.showModal();
    window.dispatchEvent(new Event('myseb-save-draft'));
    window.dispatchEvent(new Event('myseb-screen-setup'));
    return () => el.close();
  }, []);
  async function proceed() {
    setBusy(true);
    setError('');
    try {
      if (!verified) await capture();
      else {
        if (fullscreen.current && !document.fullscreenElement) await document.documentElement.requestFullscreen();
        if (document.hidden || !document.hasFocus()) setError('Return to the exam window and press Continue.');
        else resume();
      }
    } catch {
      setError('Return to the exam window and try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog ref={dialog} data-myseb-screen-setup aria-labelledby="myseb-screen-title"
      onCancel={(event) => event.preventDefault()}
      className="m-auto w-[min(92vw,28rem)] rounded-2xl bg-white p-6 text-slate-900 shadow-xl backdrop:bg-slate-950">
      <h2 id="myseb-screen-title" className="text-lg font-bold">{checking ? 'Checking exam settings…' : verified ? 'Entire screen verified' : 'Share your entire screen'}</h2>
      {!checking && <>
        <p role="status" className="mt-2 text-sm">{verified ? 'Return to this window to continue your exam.' : message}</p>
        {!verified && <p className="mt-2 text-sm">Your lecturer can see everything on the selected screen.{sharingCamera && ' You will also be asked to share your camera.'}{sharingSound && ' A notice appears when the lecturer listens to your microphone.'} Your questions stay locked during setup.</p>}
        {error && <p role="alert" className="mt-2 text-sm">{error}</p>}
        <button type="button" disabled={busy} onClick={proceed}
          className="mt-4 min-h-11 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white disabled:opacity-60">
          {busy ? 'Please wait…' : verified ? 'Continue to exam' : 'Share my screen'}
        </button>
      </>}
    </dialog>
  );
}
