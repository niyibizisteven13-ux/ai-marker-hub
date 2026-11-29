// Check recent actual picture reports, not just a student's "ready" checkbox.
export function preparationMissing(exam, live, now = Date.now()) {
  const missing = [];
  if (exam.id_check && exam.id_status !== 'approved') missing.push('identity approval');
  if (exam.live_mode !== 'off') {
    const fresh = (at) => Number.isFinite(at) && now - at >= 0 && now - at < 20000;
    if (exam.live_source !== 'screen' && (live?.camera !== 'on' || !fresh(live.frameAt))) missing.push('camera');
    if (exam.live_source !== 'camera' && (live?.screenState !== 'on' || !fresh(live.screenAt))) missing.push('screen sharing');
    if (exam.live_mode === 'live' && exam.live_sound && exam.live_source !== 'screen' && !live?.audioReady) missing.push('microphone');
  }
  return missing;
}
