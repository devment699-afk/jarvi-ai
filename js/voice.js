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
  constructor({
    onSpeakStart,
    onSpeakEnd,
    onListenStart,
    onListenInterim,
    onListenResult,
    onAudioResult,
    onListenEnd,
    onError,
    canUseAudioFallback
  }) {
    this.onSpeakStart = onSpeakStart || (() => {});
    this.onSpeakEnd = onSpeakEnd || (() => {});
    this.onListenStart = onListenStart || (() => {});
    this.onListenInterim = onListenInterim || (() => {});
    this.onListenResult = onListenResult || (() => {});
    this.onAudioResult = onAudioResult || (() => {});
    this.onListenEnd = onListenEnd || (() => {});
    this.onError = onError || (() => {});
    this.canUseAudioFallback = canUseAudioFallback || (() => false);

    this.synth = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
    this.voices = [];
    this.isSpeaking = false;
    this.isListening = false;
    this.isRecordingAudio = false;
    this.recognition = null;
    this.mediaRecorder = null;
    this.mediaStream = null;
    this._recordTimer = null;
    this._micPermissionState = 'unknown';
    this._utteranceToken = 0;

    this.initPermissionWatcher();

    if (this.synth) {
      this.loadVoices();
      if (typeof this.synth.onvoiceschanged !== 'undefined') {
        this.synth.onvoiceschanged = () => this.loadVoices();
      }
    }
  }

  async initPermissionWatcher() {
    try {
      if (navigator?.permissions?.query) {
        const status = await navigator.permissions.query({ name: 'microphone' });
        this._micPermissionState = status.state;
        status.onchange = () => {
          this._micPermissionState = status.state;
        };
      }
    } catch {
      // Some browsers/WebViews do not support querying 'microphone'
    }
  }

  isTtsSupported() {
    return Boolean(this.synth);
  }

  isSttSupported() {
    return typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  }

  isMediaRecorderSupported() {
    return typeof window !== 'undefined' && Boolean(navigator?.mediaDevices?.getUserMedia && window.MediaRecorder);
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
    if (this.isSpeaking) {
      this.stopSpeaking();
    }

    if (this.isListening || this.isRecordingAudio) {
      this.stopListening();
      return;
    }

    if (typeof window !== 'undefined' && !window.isSecureContext) {
      this.onError('Mic sirf HTTPS (Chrome) par chalta hai — live link ko Google Chrome mein open karo 💕');
      return;
    }

    if (this._micPermissionState === 'granted' && this.isSttSupported()) {
      this._startSpeechRecognition(lang);
      return;
    }

    this._unlockAndStart(lang);
  }

  async _unlockAndStart(lang) {
    if (navigator?.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((track) => track.stop());
        this._micPermissionState = 'granted';
        // Give Android audio hardware a brief moment to release the stream before STT grabs it
        await new Promise((r) => setTimeout(r, 90));
      } catch (err) {
        this._handleGetUserMediaError(err);
        return;
      }
    }

    if (this.isSttSupported()) {
      this._startSpeechRecognition(lang);
    } else if (this.canUseAudioFallback() && this.isMediaRecorderSupported()) {
      this._startAudioRecording();
    } else {
      this.onError('Is browser mein Voice Mic supported nahi hai — Google Chrome use karein ya type karke baat karein 💕');
    }
  }

  _handleGetUserMediaError(err) {
    const name = err?.name || '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      this._micPermissionState = 'denied';
      this.onError(
        'Mic permission blocked hai! Agar chat preview mein ho toh link ko Google Chrome mein kholo, aur Chrome App Permissions mein Microphone Allow karo 🥺'
      );
    } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      this.onError('Phone mein koi active microphone nahi mila 🥺');
    } else if (name === 'NotReadableError') {
      this.onError('Mic kisi aur app mein busy hai — usse band karke phir try karo 💕');
    } else {
      this.onError(`Mic open nahi ho paya (${name || 'error'}) — Chrome mein open karke try karo 💕`);
    }
  }

  _startSpeechRecognition(lang) {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) return;

    const rec = new SpeechRec();
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;

    let finalTranscript = '';
    let switchedToFallback = false;

    rec.onstart = () => {
      this.isListening = true;
      this.onListenStart('stt');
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
      if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'audio-capture') {
        if (this.canUseAudioFallback() && this.isMediaRecorderSupported()) {
          switchedToFallback = true;
          this.isListening = false;
          this.recognition = null;
          this._startAudioRecording();
          return;
        }
        this.onError(
          `Speech mic blocked (${code}) — Google Chrome app mein open karo, ya Settings (⚙️) mein Gemini API key daalo toh voice recorder chalega 💕`
        );
      } else if (code === 'no-speech') {
        this.onError('Kuch sunai nahi diya... phir se mic dabake bolo na 🌸');
      } else if (code !== 'aborted') {
        this.onError(`Mic issue (${code}) — dubara try karo ya type karo 💕`);
      }
    };

    rec.onend = () => {
      this.isListening = false;
      this.recognition = null;
      if (!switchedToFallback) {
        this.onListenEnd();
      }
    };

    this.recognition = rec;
    try {
      rec.start();
    } catch {
      this.isListening = false;
      this.recognition = null;
      if (this.canUseAudioFallback() && this.isMediaRecorderSupported()) {
        this._startAudioRecording();
      } else {
        this.onError('Mic start nahi ho paya, ek baar phir try karo 💕');
      }
    }
  }

  async _startAudioRecording() {
    if (!this.isMediaRecorderSupported()) {
      this.onError('Audio recording is browser mein supported nahi hai 🥺');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
      const mimeType = preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      const chunks = [];

      this.mediaStream = stream;
      this.mediaRecorder = recorder;
      this.isRecordingAudio = true;
      this.isListening = true;
      this.onListenStart('recorder');

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      recorder.onstop = () => {
        clearTimeout(this._recordTimer);
        this.isRecordingAudio = false;
        this.isListening = false;
        this._cleanupStream();
        this.onListenEnd();

        if (!chunks.length) return;
        const actualType = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunks, { type: actualType });
        const reader = new FileReader();
        reader.onloadend = () => {
          const result = String(reader.result || '');
          const base64 = result.includes(',') ? result.split(',')[1] : '';
          if (base64) {
            this.onAudioResult({ base64, mimeType: actualType.split(';')[0] });
          }
        };
        reader.readAsDataURL(blob);
      };

      recorder.start();
      this._recordTimer = setTimeout(() => {
        if (this.isRecordingAudio) this.stopListening();
      }, 15000);
    } catch (err) {
      this.isRecordingAudio = false;
      this.isListening = false;
      this._cleanupStream();
      this.onListenEnd();
      this._handleGetUserMediaError(err);
    }
  }

  _cleanupStream() {
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((t) => t.stop());
      this.mediaStream = null;
    }
    this.mediaRecorder = null;
  }

  stopListening() {
    clearTimeout(this._recordTimer);
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {
        // ignore stop errors
      }
    }
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      try {
        this.mediaRecorder.stop();
      } catch {
        this._cleanupStream();
      }
    }
    this.isListening = false;
  }
}
