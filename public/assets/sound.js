const SOUND_PREF_KEY = 'wg.sound.enabled.v1';

// Build a valid 50ms 8kHz 8-bit mono PCM silent WAV data URI used once on user gesture
// so iOS Safari / WeChat switches from the ringer-controlled Ambient session to Playback.
function buildSilentWavDataUri() {
  const sampleRate = 8000;
  const numSamples = 400; // 50ms
  const buffer = new ArrayBuffer(44 + numSamples);
  const view = new DataView(buffer);
  const writeString = (offset, text) => {
    for (let i = 0; i < text.length; i += 1) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };
  writeString(0, 'RIFF');
  view.setUint32(4, 36 + numSamples, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate, true); // byteRate
  view.setUint16(32, 1, true); // blockAlign
  view.setUint16(34, 8, true); // bitsPerSample
  writeString(36, 'data');
  view.setUint32(40, numSamples, true);
  new Uint8Array(buffer, 44).fill(128); // 8-bit PCM silence midpoint

  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `data:audio/wav;base64,${btoa(binary)}`;
}

let cachedSilentWavUri = null;

// Cheerful Chinese pentatonic scale (C5, D5, E5, G5, A5, C6, D6, E6)
const PENTATONIC = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];

const NOTE_FREQ = {
  G2: 98.0,
  A2: 110.0,
  C3: 130.81,
  D3: 146.83,
  E3: 164.81,
  F3: 174.61,
  G3: 196.0,
  A3: 220.0,
  C4: 261.63,
  D4: 293.66,
  E4: 329.63,
  G4: 392.0,
  A4: 440.0,
  C5: 523.25,
  D5: 587.33,
  E5: 659.25,
  G5: 783.99,
  A5: 880.0,
  C6: 1046.5,
  D6: 1174.66,
  E6: 1318.51,
};

// Five original Chinese festive pentatonic loops (32 eighth-note steps = 4 bars in 4/4)
export const BGM_TRACKS = {
  // 接元宝：《喜迎财神》— 欢快锣鼓迎财神调，节奏急促喜庆
  catch: {
    title: '喜迎财神',
    bpm: 144,
    leadType: 'triangle',
    leadFilterHz: 2800,
    leadVolume: 0.155,
    harmonyVolume: 0.065,
    bassType: 'triangle',
    bassVolume: 0.125,
    drumStyle: 'lion',
    melody: [
      'G5', 'G5', 'A5', 'G5', 'E5', 'G5', 'C6', null,
      'D6', 'C6', 'A5', 'G5', 'A5', 'G5', 'E5', null,
      'E5', 'G5', 'A5', 'C6', 'D6', 'E6', 'D6', 'C6',
      'A5', 'C6', 'G5', 'A5', 'G5', 'E5', 'C5', null,
    ],
    bass: [
      'C3', null, 'G3', null, 'C3', null, 'G3', null,
      'F3', null, 'C4', null, 'G3', null, 'D3', null,
      'A2', null, 'E3', null, 'F3', null, 'C4', null,
      'G3', null, 'D3', null, 'C3', 'G3', 'C3', null,
    ],
  },
  // 点钞大赛：《财源滚滚》— 超明快弹性节拍，越点越带劲
  cash: {
    title: '财源滚滚',
    bpm: 154,
    leadType: 'square',
    leadFilterHz: 2100,
    leadVolume: 0.1,
    harmonyVolume: 0.05,
    bassType: 'triangle',
    bassVolume: 0.135,
    drumStyle: 'disco',
    melody: [
      'C6', 'A5', 'G5', 'A5', 'C6', 'C6', 'D6', null,
      'E6', 'D6', 'C6', 'A5', 'G5', 'A5', 'C6', null,
      'A5', 'C6', 'A5', 'G5', 'E5', 'G5', 'A5', 'C6',
      'D6', 'E6', 'D6', 'C6', 'A5', 'G5', 'C6', null,
    ],
    bass: [
      'C3', 'C3', 'G3', null, 'A2', 'A2', 'E3', null,
      'F3', 'F3', 'C4', null, 'G3', 'G3', 'D3', null,
      'C3', 'G3', 'A2', 'E3', 'F3', 'C4', 'G3', 'D3',
      'G3', null, 'G3', 'A3', 'C3', 'G3', 'C3', null,
    ],
  },
  // 福鼠出洞：《福鼠贺岁》— 俏皮灵动跳音木琴民乐
  mole: {
    title: '福鼠贺岁',
    bpm: 138,
    leadType: 'sine',
    leadFilterHz: 3400,
    leadVolume: 0.175,
    harmonyVolume: 0.068,
    bassType: 'triangle',
    bassVolume: 0.12,
    drumStyle: 'bouncy',
    melody: [
      'E5', 'G5', 'C6', null, 'A5', 'G5', 'E5', null,
      'D5', 'E5', 'G5', 'A5', 'G5', null, 'E5', null,
      'C6', null, 'A5', 'C6', 'D6', 'C6', 'A5', 'G5',
      'E5', 'G5', 'A5', 'G5', 'E5', 'D5', 'C5', null,
    ],
    bass: [
      'C3', null, 'G3', null, 'A2', null, 'E3', null,
      'G2', null, 'D3', null, 'C3', null, 'G3', null,
      'F3', null, 'C4', null, 'C3', null, 'G3', null,
      'G3', null, 'D3', null, 'C3', null, 'G2', null,
    ],
  },
  // 切福果：《金玉满堂》— 飒爽古筝/快板喜庆节拍
  slice: {
    title: '金玉满堂',
    bpm: 148,
    leadType: 'sawtooth',
    leadFilterHz: 2300,
    leadVolume: 0.105,
    harmonyVolume: 0.055,
    bassType: 'triangle',
    bassVolume: 0.13,
    drumStyle: 'clapper',
    melody: [
      'A5', 'G5', 'E5', 'G5', 'A5', 'C6', 'D6', null,
      'E6', 'D6', 'C6', 'D6', 'E6', null, 'C6', null,
      'D6', 'C6', 'A5', 'G5', 'E5', 'G5', 'A5', null,
      'C6', 'A5', 'G5', 'E5', 'D5', 'E5', 'G5', null,
    ],
    bass: [
      'A2', null, 'E3', 'A3', 'C3', null, 'G3', null,
      'F3', null, 'C4', null, 'C3', 'G3', 'E3', null,
      'D3', null, 'A3', null, 'A2', null, 'E3', null,
      'G2', null, 'D3', null, 'G3', 'D3', 'C3', null,
    ],
  },
  // 福牌配对：《新春纳福》— 明朗愉悦的春节游园小调
  match: {
    title: '新春纳福',
    bpm: 126,
    leadType: 'triangle',
    leadFilterHz: 2500,
    leadVolume: 0.145,
    harmonyVolume: 0.06,
    bassType: 'sine',
    bassVolume: 0.125,
    drumStyle: 'gentle',
    melody: [
      'C5', 'E5', 'G5', 'A5', 'G5', null, 'E5', null,
      'D5', 'E5', 'G5', 'E5', 'D5', null, 'C5', null,
      'E5', 'G5', 'A5', 'C6', 'A5', 'G5', 'E5', null,
      'G5', 'A5', 'G5', 'E5', 'D5', 'E5', 'C5', null,
    ],
    bass: [
      'C3', null, 'G3', null, 'C3', null, 'G3', null,
      'G2', null, 'D3', null, 'C3', null, 'G3', null,
      'F3', null, 'C4', null, 'C3', null, 'G3', null,
      'G3', null, 'D3', null, 'C3', null, 'C3', null,
    ],
  },
};

let audioContext = null;
let noiseBuffer = null;
let masterCompressor = null;
let sfxBusGain = null;
let silentAudioElement = null;
let playbackSessionUnlocked = false;
let playbackUnlockPending = false;
let lastScoreToneAt = 0;

// Background music scheduler state
let bgmMasterGain = null;
let bgmTimer = null;
let bgmActive = false;
let bgmPausedForHidden = false;
let bgmGameId = null;
let bgmIntensity = 'player';
let bgmUrgent = false;
let bgmStep = 0;
let bgmNextNoteTime = 0;

export function isSoundEnabled() {
  if (typeof window === 'undefined') {
    return true;
  }
  try {
    const stored = window.localStorage.getItem(SOUND_PREF_KEY);
    return stored === null ? true : stored === '1';
  } catch {
    return true;
  }
}

export function setSoundEnabled(enabled) {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(SOUND_PREF_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage unavailability in private browsing mode.
  }
}

export function toggleSound() {
  const next = !isSoundEnabled();
  setSoundEnabled(next);
  if (next) {
    unlockSound();
    playTone({
      frequency: 659.25,
      endFrequency: 987.77,
      duration: 0.11,
      volume: 0.09,
      type: 'triangle',
    });
    if (bgmActive && bgmGameId && !bgmPausedForHidden && !bgmTimer) {
      beginBgmScheduler();
    }
  } else {
    suspendBgmPlayback();
  }
  return next;
}

function enablePlaybackAudioSession() {
  if (typeof navigator !== 'undefined' && navigator.audioSession) {
    try {
      if (navigator.audioSession.type !== 'playback') {
        navigator.audioSession.type = 'playback';
      }
    } catch {
      // Ignore browsers with read-only or unsupported audioSession.
    }
  }

  if (typeof document === 'undefined' || playbackSessionUnlocked || playbackUnlockPending) {
    return;
  }

  try {
    if (!silentAudioElement) {
      if (!cachedSilentWavUri) {
        cachedSilentWavUri = buildSilentWavDataUri();
      }
      silentAudioElement = document.createElement('audio');
      silentAudioElement.setAttribute('playsinline', '');
      silentAudioElement.setAttribute('webkit-playsinline', '');
      silentAudioElement.preload = 'auto';
      silentAudioElement.src = cachedSilentWavUri;
    }
    playbackUnlockPending = true;
    const playPromise = silentAudioElement.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          playbackSessionUnlocked = true;
          playbackUnlockPending = false;
        })
        .catch(() => {
          playbackUnlockPending = false;
          // Will retry on next direct user gesture.
        });
    } else {
      playbackSessionUnlocked = true;
      playbackUnlockPending = false;
    }
  } catch {
    playbackUnlockPending = false;
    // Ignore optional HTMLAudioElement fallback errors.
  }
}

function playSilentBufferPulse(context) {
  try {
    const buffer = context.createBuffer(1, 1, context.sampleRate || 22050);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.start(0);
  } catch {
    // Ignore unlock pulse failures.
  }
}

function onContextRunning() {
  if (!audioContext || audioContext.state !== 'running') {
    return;
  }
  if (bgmActive && bgmGameId && !bgmPausedForHidden && isSoundEnabled()) {
    const master = ensureBgmMaster(audioContext);
    const now = audioContext.currentTime;
    const target = getBgmGainLevel();
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), now);
    master.gain.linearRampToValueAtTime(target, now + 0.06);
    if (!bgmTimer) {
      beginBgmScheduler();
    } else {
      tickBgmScheduler();
    }
  }
}

function getContext() {
  if (typeof window === 'undefined' || !isSoundEnabled()) {
    return null;
  }

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) {
    return null;
  }

  if (!audioContext) {
    try {
      audioContext = new AudioCtx();
      audioContext.addEventListener?.('statechange', () => {
        if (audioContext?.state === 'running') {
          onContextRunning();
        }
      });
    } catch {
      return null;
    }
  }

  if (audioContext.state === 'suspended' || audioContext.state === 'interrupted') {
    audioContext
      .resume()
      .then(() => onContextRunning())
      .catch(() => {});
  }

  return audioContext;
}

function ensureOutputBuses(context) {
  if (masterCompressor && masterCompressor.context === context && sfxBusGain) {
    return { masterCompressor, sfxBusGain };
  }

  let outputNode = context.destination;
  if (typeof context.createDynamicsCompressor === 'function') {
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-14, context.currentTime);
    compressor.knee.setValueAtTime(18, context.currentTime);
    compressor.ratio.setValueAtTime(4, context.currentTime);
    compressor.attack.setValueAtTime(0.005, context.currentTime);
    compressor.release.setValueAtTime(0.12, context.currentTime);
    compressor.connect(context.destination);
    masterCompressor = compressor;
    outputNode = compressor;
  } else {
    masterCompressor = context.destination;
  }

  const sfxGain = context.createGain();
  sfxGain.gain.setValueAtTime(1.8, context.currentTime);
  sfxGain.connect(outputNode);
  sfxBusGain = sfxGain;
  return { masterCompressor, sfxBusGain };
}

function getNoiseBuffer(context) {
  if (noiseBuffer && noiseBuffer.sampleRate === context.sampleRate) {
    return noiseBuffer;
  }
  const length = Math.floor(context.sampleRate * 0.25);
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const channel = buffer.getChannelData(0);
  for (let index = 0; index < length; index += 1) {
    channel[index] = Math.random() * 2 - 1;
  }
  noiseBuffer = buffer;
  return buffer;
}

export function unlockSound() {
  if (!isSoundEnabled()) {
    return;
  }
  enablePlaybackAudioSession();
  const context = getContext();
  if (!context) {
    return;
  }
  playSilentBufferPulse(context);
  if (context.state === 'suspended' || context.state === 'interrupted') {
    context
      .resume()
      .then(() => onContextRunning())
      .catch(() => {});
  } else if (context.state === 'running') {
    onContextRunning();
  }
}

export function getAudioState() {
  return {
    enabled: isSoundEnabled(),
    contextState: audioContext?.state ?? 'uninitialized',
    bgmActive,
    bgmGameId,
    playbackSessionUnlocked,
  };
}

function getBgmGainLevel() {
  return bgmIntensity === 'host' ? 1.55 : 1.15;
}

function ensureBgmMaster(context) {
  const { masterCompressor: output } = ensureOutputBuses(context);
  if (bgmMasterGain && bgmMasterGain.context === context) {
    return bgmMasterGain;
  }
  const gain = context.createGain();
  gain.gain.setValueAtTime(getBgmGainLevel(), context.currentTime);
  gain.connect(output);
  bgmMasterGain = gain;
  return gain;
}

function scheduleBgmVoice(
  context,
  destination,
  {
    frequency,
    time,
    duration,
    volume,
    type = 'triangle',
    filterHz = 0,
    attack = 0.01,
  },
) {
  const osc = context.createOscillator();
  const gain = context.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, time);

  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.linearRampToValueAtTime(volume, time + Math.min(attack, duration * 0.35));
  gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);

  if (filterHz > 0) {
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(filterHz, time);
    osc.connect(filter);
    filter.connect(gain);
  } else {
    osc.connect(gain);
  }

  gain.connect(destination);
  osc.start(time);
  osc.stop(time + duration + 0.025);
}

function scheduleBgmDrum(context, destination, time, kind) {
  if (kind === 'kick') {
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160, time);
    osc.frequency.exponentialRampToValueAtTime(54, time + 0.11);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(0.2, time + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.13);
    osc.connect(gain);
    gain.connect(destination);
    osc.start(time);
    osc.stop(time + 0.15);
    return;
  }

  if (kind === 'wood' || kind === 'woodHigh') {
    const base = kind === 'woodHigh' ? 1240 : 880;
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(base, time);
    osc.frequency.exponentialRampToValueAtTime(base * 0.72, time + 0.045);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(0.11, time + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.055);
    osc.connect(gain);
    gain.connect(destination);
    osc.start(time);
    osc.stop(time + 0.07);
    return;
  }

  // Festive cymbal / shaker splash
  const source = context.createBufferSource();
  source.buffer = getNoiseBuffer(context);
  const filter = context.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.setValueAtTime(kind === 'cymbal' ? 4200 : 5600, time);
  const gain = context.createGain();
  const dur = kind === 'cymbal' ? 0.1 : 0.045;
  const vol = kind === 'cymbal' ? 0.068 : 0.04;
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.linearRampToValueAtTime(vol, time + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);
  source.connect(filter);
  filter.connect(gain);
  gain.connect(destination);
  source.start(time);
  source.stop(time + dur + 0.02);
}

function scheduleBgmStep(context, destination, track, step, time, stepDur) {
  const leadName = track.melody[step % track.melody.length];
  const bassName = track.bass[step % track.bass.length];
  const isStrongBeat = step % 4 === 0;
  const isBackBeat = step % 4 === 2;

  if (leadName && NOTE_FREQ[leadName]) {
    const freq = NOTE_FREQ[leadName];
    const nextIsRest = track.melody[(step + 1) % track.melody.length] === null;
    const noteDur = nextIsRest ? stepDur * 1.65 : stepDur * 0.88;
    scheduleBgmVoice(context, destination, {
      frequency: freq,
      time,
      duration: noteDur,
      volume: track.leadVolume * (isStrongBeat ? 1.12 : 1),
      type: track.leadType,
      filterHz: track.leadFilterHz,
      attack: 0.008,
    });
    // Light bell/octave sparkle on phrase accents for festive sheen
    if (isStrongBeat || nextIsRest) {
      scheduleBgmVoice(context, destination, {
        frequency: freq * 2,
        time,
        duration: Math.min(0.14, noteDur * 0.7),
        volume: track.harmonyVolume,
        type: 'sine',
        attack: 0.005,
      });
    }
  }

  if (bassName && NOTE_FREQ[bassName]) {
    scheduleBgmVoice(context, destination, {
      frequency: NOTE_FREQ[bassName],
      time,
      duration: stepDur * 1.45,
      volume: track.bassVolume,
      type: track.bassType,
      filterHz: 700,
      attack: 0.01,
    });
  }

  // Percussion pattern per game style
  if (track.drumStyle === 'lion') {
    if (isStrongBeat || (bgmUrgent && step % 8 === 6)) {
      scheduleBgmDrum(context, destination, time, 'kick');
    }
    if (isBackBeat || (step % 8 === 7)) {
      scheduleBgmDrum(context, destination, time, 'cymbal');
    }
    if (step % 2 === 1) {
      scheduleBgmDrum(context, destination, time, bgmUrgent ? 'woodHigh' : 'shaker');
    }
  } else if (track.drumStyle === 'disco') {
    if (step % 2 === 0) {
      scheduleBgmDrum(context, destination, time, 'kick');
    }
    if (step % 2 === 1) {
      scheduleBgmDrum(context, destination, time, 'shaker');
    }
    if (isBackBeat || (bgmUrgent && step % 4 === 3)) {
      scheduleBgmDrum(context, destination, time, 'woodHigh');
    }
  } else if (track.drumStyle === 'bouncy') {
    if (isStrongBeat) {
      scheduleBgmDrum(context, destination, time, 'kick');
    }
    if (isBackBeat || step % 8 === 5) {
      scheduleBgmDrum(context, destination, time, 'wood');
    }
    if (bgmUrgent && step % 2 === 1) {
      scheduleBgmDrum(context, destination, time, 'shaker');
    }
  } else if (track.drumStyle === 'clapper') {
    if (isStrongBeat || step % 8 === 3) {
      scheduleBgmDrum(context, destination, time, 'kick');
    }
    if (isBackBeat || step % 4 === 3) {
      scheduleBgmDrum(context, destination, time, 'woodHigh');
    }
    if (step % 8 === 0 || (bgmUrgent && isBackBeat)) {
      scheduleBgmDrum(context, destination, time, 'cymbal');
    }
  } else {
    // gentle festive stroll for card matching
    if (isStrongBeat) {
      scheduleBgmDrum(context, destination, time, 'kick');
    }
    if (isBackBeat) {
      scheduleBgmDrum(context, destination, time, 'wood');
    }
    if (bgmUrgent && step % 2 === 1) {
      scheduleBgmDrum(context, destination, time, 'shaker');
    }
  }
}

function tickBgmScheduler() {
  if (!bgmActive || !bgmGameId || bgmPausedForHidden || !isSoundEnabled()) {
    return;
  }

  const context = getContext();
  if (!context || context.state !== 'running') {
    return;
  }

  const track = BGM_TRACKS[bgmGameId] || BGM_TRACKS.catch;
  const destination = ensureBgmMaster(context);
  const targetGain = getBgmGainLevel();
  const now = context.currentTime;
  if (destination.gain.value < targetGain * 0.5) {
    destination.gain.cancelScheduledValues(now);
    destination.gain.setValueAtTime(Math.max(0.0001, destination.gain.value), now);
    destination.gain.linearRampToValueAtTime(targetGain, now + 0.06);
  }
  const effectiveBpm = track.bpm * (bgmUrgent ? 1.1 : 1);
  const stepDur = 60 / effectiveBpm / 2; // eighth note

  if (bgmNextNoteTime < now - 0.12) {
    bgmNextNoteTime = now + 0.04;
  }

  const lookahead = now + 0.18;
  while (bgmNextNoteTime < lookahead) {
    try {
      scheduleBgmStep(context, destination, track, bgmStep, bgmNextNoteTime, stepDur);
    } catch {
      // Never let optional audio scheduling interrupt gameplay.
    }
    bgmNextNoteTime += stepDur;
    bgmStep = (bgmStep + 1) % track.melody.length;
  }
}

function beginBgmScheduler() {
  clearInterval(bgmTimer);
  bgmTimer = null;
  if (!bgmActive || !bgmGameId || bgmPausedForHidden || !isSoundEnabled()) {
    return;
  }
  const context = getContext();
  if (!context) {
    return;
  }
  const master = ensureBgmMaster(context);
  const now = context.currentTime;
  const target = getBgmGainLevel();
  master.gain.cancelScheduledValues(now);
  if (context.state === 'running') {
    master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), now);
    master.gain.linearRampToValueAtTime(target, now + 0.08);
  } else {
    master.gain.setValueAtTime(target, now);
  }
  bgmNextNoteTime = now + 0.05;
  tickBgmScheduler();
  bgmTimer = setInterval(tickBgmScheduler, 55);
}

function suspendBgmPlayback() {
  clearInterval(bgmTimer);
  bgmTimer = null;
  if (bgmMasterGain && audioContext) {
    try {
      const now = audioContext.currentTime;
      bgmMasterGain.gain.cancelScheduledValues(now);
      bgmMasterGain.gain.setValueAtTime(Math.max(0.0001, bgmMasterGain.gain.value), now);
      bgmMasterGain.gain.linearRampToValueAtTime(0.0001, now + 0.07);
    } catch {
      // Ignore fade errors.
    }
  }
}

export function startGameBgm(gameId, { intensity = 'player' } = {}) {
  const nextId = BGM_TRACKS[gameId] ? gameId : 'catch';
  const sameTrackRunning =
    bgmActive &&
    bgmGameId === nextId &&
    bgmIntensity === intensity &&
    bgmTimer !== null &&
    !bgmPausedForHidden;
  if (sameTrackRunning) {
    return;
  }

  bgmGameId = nextId;
  bgmIntensity = intensity === 'host' ? 'host' : 'player';
  bgmActive = true;
  bgmUrgent = false;
  bgmStep = 0;
  bgmPausedForHidden =
    typeof document !== 'undefined' && document.visibilityState === 'hidden';

  if (!bgmPausedForHidden && isSoundEnabled()) {
    beginBgmScheduler();
  }
}

export function setBgmUrgent(urgent) {
  bgmUrgent = Boolean(urgent);
}

export function stopGameBgm() {
  bgmActive = false;
  bgmUrgent = false;
  bgmGameId = null;
  bgmPausedForHidden = false;
  suspendBgmPlayback();
}

export function isBgmActive() {
  return bgmActive;
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const handleGlobalGestureUnlock = () => {
    if (!isSoundEnabled()) {
      return;
    }
    if (!audioContext || audioContext.state !== 'running' || !playbackSessionUnlocked) {
      unlockSound();
    }
  };
  for (const eventName of ['touchstart', 'touchend', 'pointerdown', 'click', 'keydown']) {
    window.addEventListener(eventName, handleGlobalGestureUnlock, {
      capture: true,
      passive: true,
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (!bgmActive) {
      return;
    }
    if (document.visibilityState === 'hidden') {
      bgmPausedForHidden = true;
      suspendBgmPlayback();
    } else {
      bgmPausedForHidden = false;
      if (isSoundEnabled()) {
        unlockSound();
        beginBgmScheduler();
      }
    }
  });
}

function scheduleToneOnContext(
  context,
  { frequency, endFrequency, duration, delay, volume, attack, type },
) {
  try {
    const { sfxBusGain: destination } = ensureOutputBuses(context);
    const startAt = context.currentTime + delay;
    const oscillator = context.createOscillator();
    const gain = context.createGain();

    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, startAt);
    if (endFrequency && endFrequency > 0) {
      oscillator.frequency.exponentialRampToValueAtTime(
        endFrequency,
        startAt + duration,
      );
    }

    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.linearRampToValueAtTime(volume, startAt + Math.min(attack, duration * 0.4));
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);

    oscillator.connect(gain);
    gain.connect(destination);
    oscillator.start(startAt);
    oscillator.stop(startAt + duration + 0.025);
  } catch {
    // Audio playback is best-effort and must never interrupt gameplay.
  }
}

function playTone(options = {}) {
  const normalized = {
    frequency: 660,
    endFrequency: null,
    duration: 0.1,
    delay: 0,
    volume: 0.09,
    attack: 0.008,
    type: 'sine',
    ...options,
  };
  const context = getContext();
  if (!context) {
    return;
  }
  if (context.state !== 'running') {
    context
      .resume()
      .then(() => {
        if (context.state === 'running' && isSoundEnabled()) {
          scheduleToneOnContext(context, normalized);
        }
      })
      .catch(() => {});
    return;
  }
  scheduleToneOnContext(context, normalized);
}

function scheduleNoiseOnContext(
  context,
  { duration, delay, volume, filterType, frequency, endFrequency, q },
) {
  try {
    const { sfxBusGain: destination } = ensureOutputBuses(context);
    const startAt = context.currentTime + delay;
    const source = context.createBufferSource();
    source.buffer = getNoiseBuffer(context);

    const filter = context.createBiquadFilter();
    filter.type = filterType;
    filter.Q.setValueAtTime(q, startAt);
    filter.frequency.setValueAtTime(frequency, startAt);
    if (endFrequency && endFrequency > 0) {
      filter.frequency.exponentialRampToValueAtTime(
        endFrequency,
        startAt + duration,
      );
    }

    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.linearRampToValueAtTime(volume, startAt + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(destination);
    source.start(startAt);
    source.stop(startAt + duration + 0.02);
  } catch {
    // Ignore optional noise failures.
  }
}

function playFilteredNoise(options = {}) {
  const normalized = {
    duration: 0.05,
    delay: 0,
    volume: 0.08,
    filterType: 'bandpass',
    frequency: 2400,
    endFrequency: null,
    q: 2.0,
    ...options,
  };
  const context = getContext();
  if (!context) {
    return;
  }
  if (context.state !== 'running') {
    context
      .resume()
      .then(() => {
        if (context.state === 'running' && isSoundEnabled()) {
          scheduleNoiseOnContext(context, normalized);
        }
      })
      .catch(() => {});
    return;
  }
  scheduleNoiseOnContext(context, normalized);
}

export function playUiPop() {
  playTone({
    frequency: 520,
    endFrequency: 720,
    duration: 0.06,
    volume: 0.055,
    type: 'sine',
  });
}

export function playCountdownBeep(isGo = false, step = 3) {
  if (isGo) {
    // Bright festive launch fanfare
    playTone({ frequency: 523.25, duration: 0.12, volume: 0.11, type: 'triangle' });
    playTone({ frequency: 659.25, duration: 0.14, delay: 0.05, volume: 0.11, type: 'triangle' });
    playTone({ frequency: 783.99, duration: 0.18, delay: 0.1, volume: 0.12, type: 'triangle' });
    playTone({ frequency: 1046.5, duration: 0.28, delay: 0.14, volume: 0.13, type: 'sine' });
    playFilteredNoise({
      duration: 0.08,
      delay: 0.04,
      volume: 0.04,
      filterType: 'highpass',
      frequency: 3600,
      q: 0.8,
    });
    return;
  }

  // Drum + bell chime rising slightly from 3 -> 2 -> 1
  const bellFreq = step <= 1 ? 783.99 : step === 2 ? 659.25 : 587.33;
  playTone({
    frequency: 170,
    endFrequency: 82,
    duration: 0.12,
    volume: 0.11,
    type: 'sine',
  });
  playTone({
    frequency: bellFreq,
    duration: 0.14,
    volume: 0.1,
    type: 'triangle',
  });
  playTone({
    frequency: bellFreq * 2,
    duration: 0.09,
    volume: 0.035,
    type: 'sine',
  });
}

export function playUrgentTick(secondsLeft = 5) {
  const accent = secondsLeft <= 3;
  const freq = accent ? 987.77 : 783.99;
  playTone({
    frequency: freq,
    duration: 0.065,
    volume: accent ? 0.085 : 0.06,
    type: 'triangle',
  });
  playTone({
    frequency: 190,
    endFrequency: 110,
    duration: 0.06,
    volume: accent ? 0.07 : 0.045,
    type: 'sine',
  });
}

export function playCardFlip() {
  playFilteredNoise({
    duration: 0.038,
    volume: 0.055,
    filterType: 'bandpass',
    frequency: 1700,
    endFrequency: 950,
    q: 1.4,
  });
  playTone({
    frequency: 420,
    endFrequency: 560,
    duration: 0.045,
    volume: 0.05,
    type: 'triangle',
  });
}

export function playMatchMiss() {
  playTone({
    frequency: 340,
    endFrequency: 260,
    duration: 0.11,
    volume: 0.065,
    type: 'sine',
  });
  playTone({
    frequency: 255,
    endFrequency: 210,
    duration: 0.12,
    delay: 0.08,
    volume: 0.055,
    type: 'sine',
  });
}

export function playGameScore(gameId, value = 1, combo = 1, totalScore = 0) {
  const now = performance.now();
  if (now - lastScoreToneAt < 58) {
    return;
  }
  lastScoreToneAt = now;

  const scaleIndex = Math.min(PENTATONIC.length - 1, Math.max(0, (combo - 1) % PENTATONIC.length));
  const note = PENTATONIC[scaleIndex];

  if (gameId === 'catch') {
    if (value >= 2) {
      // Gold ingot: rich shimmering double chime
      playTone({ frequency: 880, duration: 0.1, volume: 0.1, type: 'triangle' });
      playTone({ frequency: 1318.51, duration: 0.18, delay: 0.045, volume: 0.11, type: 'sine' });
      playTone({ frequency: 1760, duration: 0.16, delay: 0.075, volume: 0.06, type: 'sine' });
      return;
    }
    // Crisp metallic coin clink rising with combo
    playTone({ frequency: note * 1.5, duration: 0.095, volume: 0.085, type: 'sine' });
    playTone({ frequency: note * 2.5, duration: 0.08, delay: 0.02, volume: 0.045, type: 'triangle' });
    return;
  }

  if (gameId === 'cash') {
    // Crisp banknote flick noise + light rhythmic wood-click
    const flickFreq = 2500 + (combo % 5) * 260;
    playFilteredNoise({
      duration: 0.036,
      volume: 0.085,
      filterType: 'bandpass',
      frequency: flickFreq,
      endFrequency: flickFreq * 1.35,
      q: 2.2,
    });
    playTone({
      frequency: 520 + (combo % 6) * 55,
      endFrequency: 740 + (combo % 6) * 55,
      duration: 0.04,
      volume: 0.05,
      type: 'triangle',
    });
    // Every 10 bills: cheerful bundle chime!
    if (totalScore > 0 && totalScore % 10 === 0) {
      playTone({ frequency: 1046.5, duration: 0.11, delay: 0.02, volume: 0.09, type: 'triangle' });
      playTone({ frequency: 1318.51, duration: 0.15, delay: 0.06, volume: 0.085, type: 'sine' });
    }
    return;
  }

  if (gameId === 'mole') {
    // Bouncy cartoon "boop-ding!" pop
    playTone({
      frequency: 270,
      endFrequency: 620,
      duration: 0.075,
      volume: 0.1,
      type: 'sine',
    });
    playTone({
      frequency: note * 1.25,
      duration: 0.12,
      delay: 0.045,
      volume: 0.085,
      type: 'triangle',
    });
    return;
  }

  if (gameId === 'slice') {
    // Crisp blade swoosh + juicy fruit pop
    playFilteredNoise({
      duration: 0.075,
      volume: 0.08,
      filterType: 'bandpass',
      frequency: 4400,
      endFrequency: 1350,
      q: 1.6,
    });
    playTone({
      frequency: value >= 2 ? 783.99 : note,
      endFrequency: value >= 2 ? 1567.98 : note * 1.35,
      duration: value >= 2 ? 0.14 : 0.085,
      delay: 0.015,
      volume: value >= 2 ? 0.1 : 0.08,
      type: 'triangle',
    });
    if (value >= 2) {
      playTone({
        frequency: 1318.51,
        duration: 0.16,
        delay: 0.06,
        volume: 0.075,
        type: 'sine',
      });
    }
    return;
  }

  if (gameId === 'match') {
    // Warm Chinese harp/bell pair-up chord ascending with matches
    playTone({ frequency: note, duration: 0.12, volume: 0.1, type: 'triangle' });
    playTone({ frequency: note * 1.25, duration: 0.14, delay: 0.055, volume: 0.1, type: 'triangle' });
    playTone({ frequency: note * 1.5, duration: 0.18, delay: 0.1, volume: 0.08, type: 'sine' });
    return;
  }

  playScoreTick(value);
}

export function playScoreTick(value = 1) {
  playGameScore('catch', value, 1);
}

export function playDeckClear() {
  // Festive pentatonic arpeggio celebration when a full 6-pair deck is cleared
  const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
  notes.forEach((freq, index) => {
    playTone({
      frequency: freq,
      duration: index === notes.length - 1 ? 0.28 : 0.12,
      delay: index * 0.055,
      volume: 0.11,
      type: index === notes.length - 1 ? 'sine' : 'triangle',
    });
  });
}

export function playRoundEnd() {
  // Joyful victory chord flourish + gentle celebratory sparkle
  const melody = [
    { frequency: 523.25, delay: 0, duration: 0.14, volume: 0.11, type: 'triangle' },
    { frequency: 659.25, delay: 0.09, duration: 0.14, volume: 0.11, type: 'triangle' },
    { frequency: 783.99, delay: 0.18, duration: 0.16, volume: 0.12, type: 'triangle' },
    { frequency: 1046.5, delay: 0.28, duration: 0.36, volume: 0.13, type: 'triangle' },
    { frequency: 1318.51, delay: 0.28, duration: 0.34, volume: 0.085, type: 'sine' },
    { frequency: 1567.98, delay: 0.34, duration: 0.32, volume: 0.06, type: 'sine' },
  ];
  for (const step of melody) {
    playTone(step);
  }
  playFilteredNoise({
    duration: 0.14,
    delay: 0.28,
    volume: 0.04,
    filterType: 'highpass',
    frequency: 4200,
    q: 0.9,
  });
}
