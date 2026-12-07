/**
 * Jarvi Web Speech API Voice Engine (Sweet TTS + Hinglish Mic STT)
 */

import { MOODS } from './persona.js';

const FEMALE_HINTS = [
  'neerja', 'heera', 'lekha', 'kalpana', 'swara', 'aditi', 'raveena',
  'samantha', 'karen', 'victoria', 'zira', 'susan', 'aria', 'jenny',
  'female', 'woman', 'girl', 'google हिन्दी', 'google hindi',
  'india', 'en-in', 'hi-in'
];

export class JarviVoice {
  constructor({ onSpeakStart, onSpeakEnd, onListenStart, onListenInterim, onListenResult, onListenEnd, onError }) {
    this.onSpeakStart = onSpeakStart || (() => {});
    this.onSpeakEnd = onSpeakEnd || (() => {});
    this.onListenStart = onListenStart || (() => {});
    this.onListenInterim = onListenInterim || (() => {});
    this.onListenResult = onListenResult || (() => {});
    this.onListenEnd = onListenEnd || (() => {});
    this.onError = onError || (() => {});

    this.synth = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
    this.voices = [];
    this.isSpeaking = false;
    this.isListening = false;
    this.recognition = null;
    this._utteranceToken = 0;

    if (this.synth) {
      this.loadVoices();
      if (typeof this.synth.onvoiceschanged !== 'undefined') {
        this.synth.onvoiceschanged = () => this.loadVoices();
      }
    }
  }

  isTtsSupported() {
    return Boolean(this.synth);
  }

  isSttSupported() {
    return typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  }

  scoreVoice(voice) {
    const name = (voice.name || '').toLowerCase();
    const lang = (voice.lang || '').toLowerCase();
    let score = 0;

    if (lang.startsWith('en-in')) score += 45;
    else if (lang.startsWith('hi-in') || lang === 'hi') score += 40;
    else if (lang.startsWith('en-gb') || lang.startsWith('en-us')) score += 20;
    else if (lang.startsWith('en')) score += 12;

    if (name.includes('natural') || name.includes('neural') || name.includes('online')) score += 25;
    if (name.includes('google')) score += 15;

    for (const hint of FEMALE_HINTS) {
      if (name.includes(hint)) score += 20;
    }
    if (name.includes('male') || name.includes('david') || name.includes('mark') || name.includes('ravi') || name.includes('prabhat')) {
      score -= 35;
    }
    return score;
  }

  loadVoices() {
    if (!this.synth) return [];
    const raw = this.synth.getVoices() || [];
    this.voices = [...raw].sort((a, b) => this.scoreVoice(b) - this.scoreVoice(a));
    return this.voices;
  }

  getBestVoice(preferredUri) {
    if (!this.voices.length) this.loadVoices();
    if (preferredUri) {
      const found = this.voices.find((v) => v.voiceURI === preferredUri);
      if (found) return found;
    }
    return this.voices[0] || null;
  }

  /**
   * Remove emojis, markdown symbols, and clean Hinglish punctuation for natural speech.
   */
  sanitizeForSpeech(text) {
    return (text || '')
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}]/gu, '')
      .replace(/[*_`~#>]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  splitIntoChunks(text) {
    const clean = this.sanitizeForSpeech(text);
    if (!clean) return [];
    const parts = clean.match(/[^.!?।]+[.!?।]*/g) || [clean];
    return parts.map((p) => p.trim()).filter(Boolean);
  }

  stopSpeaking() {
    this._utteranceToken += 1;
    if (this.synth) {
      this.synth.cancel();
    }
    if (this.isSpeaking) {
      this.isSpeaking = false;
      this.onSpeakEnd();
    }
  }

  speak(text, { voiceURI = '', pitch = 1.2, rate = 0.98, mood = 'sweet' } = {}) {
    if (!this.synth) return;
    const chunks = this.splitIntoChunks(text);
    if (!chunks.length) return;

    this.stopSpeaking();
    const token = ++this._utteranceToken;
    const voice = this.getBestVoice(voiceURI);
    const moodCfg = MOODS[mood] || MOODS.sweet;

    const finalPitch = Math.min(2.0, Math.max(0.6, Number(pitch) + moodCfg.pitchBoost));
    const finalRate = Math.min(1.6, Math.max(0.6, Number(rate) + moodCfg.rateBoost));

    this.isSpeaking = true;
    this.onSpeakStart(mood);

    let index = 0;
    const speakNext = () => {
      if (token !== this._utteranceToken) return;
      if (index >= chunks.length) {
        this.isSpeaking = false;
        this.onSpeakEnd();
        return;
      }

      const utter = new SpeechSynthesisUtterance(chunks[index]);
      if (voice) {
        utter.voice = voice;
        utter.lang = voice.lang || 'en-IN';
      } else {
        utter.lang = 'en-IN';
      }
      utter.pitch = finalPitch;
      utter.rate = finalRate;
      utter.volume = 1.0;

      utter.onend = () => {
        index += 1;
        speakNext();
      };
      utter.onerror = () => {
        if (token === this._utteranceToken) {
          this.isSpeaking = false;
          this.onSpeakEnd();
        }
      };

      this.synth.speak(utter);
    };

    speakNext();
  }

  startListening(lang = 'en-IN') {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      this.onError('Is browser mein Voice Mic supported nahi hai — Chrome/Android use karein ya type karke baat karein 💕');
      return;
    }

    if (this.isSpeaking) {
      this.stopSpeaking();
    }

    if (this.isListening && this.recognition) {
      this.stopListening();
      return;
    }

    const rec = new SpeechRec();
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;

    let finalTranscript = '';

    rec.onstart = () => {
      this.isListening = true;
      this.onListenStart();
    };

    rec.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          finalTranscript += transcript;
        } else {
          interim += transcript;
        }
      }
      if (interim) this.onListenInterim(interim.trim());
      if (finalTranscript.trim()) {
        const text = finalTranscript.trim();
        finalTranscript = '';
        this.onListenResult(text);
      }
    };

    rec.onerror = (event) => {
      const code = event.error || '';
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        this.onError('Mic permission denied hai — browser settings mein mic allow karo na 🥺');
      } else if (code === 'no-speech') {
        this.onError('Kuch sunai nahi diya... phir se mic dabake bolo na 🌸');
      } else if (code !== 'aborted') {
        this.onError(`Mic issue (${code}) — dubara try karo ya type karo 💕`);
      }
    };

    rec.onend = () => {
      this.isListening = false;
      this.recognition = null;
      this.onListenEnd();
    };

    this.recognition = rec;
    try {
      rec.start();
    } catch {
      this.isListening = false;
      this.onError('Mic start nahi ho paya, ek baar phir try karo 💕');
    }
  }

  stopListening() {
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {
        // ignore stop errors
      }
    }
    this.isListening = false;
  }
}
