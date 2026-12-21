// Keep the menu theme independent of the gameplay audio context, which is
// suspended when the player returns home.
export class GameScore {
  constructor(onBlocked, createAudio = url => new Audio(url)) {
    this.onBlocked = onBlocked;
    this.createAudio = createAudio;
    this.track = this.cue = null;
    this.volume = 0;
    this.hidden = false;
  }

  show(screen) {
    const cue = screen === 'menu' ? 'last-light' : screen === 'credits' ? 'relic' : null;
    if (cue === this.cue) return;
    this.track?.pause();
    this.track = null;
    this.cue = cue;
    this.onBlocked(false);
    if (cue && this.volume && !this.hidden) this.play();
  }

  setVolume(master, music) {
    this.volume = Math.min(1, Math.max(0, master * music));
    if (this.track) this.track.volume = this.volume;
    if (!this.volume) {
      this.track?.pause();
      this.onBlocked(false);
    } else if (!this.track || this.track.paused) this.play();
  }

  setHidden(hidden) {
    this.hidden = hidden;
    if (hidden) this.track?.pause();
    else this.play();
  }

  async play() {
    if (!this.cue || !this.volume || this.hidden || this.track?.ended) return;
    const track = this.track ??= this.createAudio(new URL('../lib/ost/' + this.cue + '.mp3', import.meta.url).href);
    track.loop = this.cue === 'last-light';
    track.volume = this.volume;
    try {
      await track.play();
      if (track === this.track) this.onBlocked(false);
    } catch (error) {
      // A delayed autoplay rejection can arrive after the player left the menu.
      if (track === this.track && track.loop && this.volume && error.name === 'NotAllowedError') this.onBlocked(true);
    }
  }
}
