// Toolbar feedback is shared across tabs. Audio exists only around the countdown.
export class RecordingFeedback {
  constructor() { this.previous = ''; this.phase = 'idle'; this.audio = null; }
  arm(sound) {
    this.closeAudio();
    if (!sound) return;
    try {
      const audio = this.audio = new AudioContext();
      void audio.resume().catch(() => { if (this.audio === audio) this.closeAudio(); });
    } catch { this.closeAudio(); }
  }
  closeAudio() {
    clearTimeout(this.timer);
    if (this.audio) void this.audio.close().catch(() => {});
    this.audio = null;
  }
  tone(start) {
    const audio = this.audio;
    if (!audio || audio.state !== 'running') return;
    try {
      const oscillator = audio.createOscillator(), gain = audio.createGain(), now = audio.currentTime;
      oscillator.frequency.setValueAtTime(start ? 880 : 440, now);
      if (start) oscillator.frequency.setValueAtTime(1320, now + 0.12);
      gain.gain.setValueAtTime(0, now); gain.gain.linearRampToValueAtTime(0.12, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + (start ? 0.3 : 0.08));
      oscillator.connect(gain); gain.connect(audio.destination);
      oscillator.start(); oscillator.stop(now + (start ? 0.32 : 0.1));
    } catch { /* Toolbar and visual feedback remain available if sound is blocked. */ }
  }
  update(state) {
    const key = `${state.phase}:${state.phase === 'countdown' ? state.countdown : ''}`;
    if (key === this.previous) return;
    this.previous = key;
    void chrome.runtime.sendMessage({ target: 'background', type: 'recorder-status', phase: state.phase, countdown: state.countdown, tabToken: this.tabToken }).catch(() => {});
    if (state.phase === 'countdown' && state.countdown > 0) this.tone(false);
    if (state.phase === 'recording' && this.phase !== 'paused') {
      this.tone(true); this.timer = setTimeout(() => this.closeAudio(), 500);
    }
    if (['idle', 'preview', 'stopping'].includes(state.phase)) this.closeAudio();
    this.phase = state.phase;
  }
  dispose() { this.closeAudio(); this.update({ phase: 'idle' }); }
}
