/**
 * Jarvi Web Speech API Voice Engine (Sweet TTS + Hinglish Mic STT)
 */

import { MOODS } from './persona.js';

const FEMALE_HINTS = [
  'swara', 'neerja', 'heera', 'lekha', 'kalpana', 'aditi', 'raveena',
  'ishita', 'priya', 'simran', 'kavya', 'shreya', 'neha', 'ritu', 'suhani',
  'samantha', 'karen', 'victoria', 'zira', 'susan', 'aria', 'jenny',
  'female', 'woman', 'girl', 'google हिन्दी', 'google hindi',
  'hi-in', 'en-in', 'india'
];

export const SARVAM_FEMALE_SPEAKERS = [
  { id: 'ishita', label: 'Ishita — Sweet & Expressive (Recommended)' },
  { id: 'priya', label: 'Priya — Soft & Caring' },
  { id: 'simran', label: 'Simran — Playful & Naughty' },
  { id: 'kavya', label: 'Kavya — Warm & Romantic' },
  { id: 'shreya', label: 'Shreya — Clear & Confident' },
  { id: 'neha', label: 'Neha — Friendly & Bubbly' },
  { id: 'suhani', label: 'Suhani — Cute & Youthful' },
  { id: 'ritu', label: 'Ritu — Gentle & Calm' },
  { id: 'pooja', label: 'Pooja — Natural Conversational' },
  { id: 'tanya', label: 'Tanya — Modern Hinglish' }
];

export const GEMINI_FEMALE_VOICES = [
  { id: 'Leda', label: 'Leda — Youthful & Sweet (Recommended)' },
  { id: 'Aoede', label: 'Aoede — Warm & Expressive' },
  { id: 'Zephyr', label: 'Zephyr — Bright & Playful' },
  { id: 'Kore', label: 'Kore — Soft & Caring' }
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
    this.currentAudio = null;
    this.currentAudioUrl = null;
    this._ttsAbort = null;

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
    const lang = (voice.lang || '').toLowerCase().replace(/_/g, '-');
    let score = 0;

    // Prefer Hindi-India first so Hinglish sounds genuinely Indian rather than Western English
    if (lang.startsWith('hi-in') || lang === 'hi' || lang.startsWith('hin')) score += 65;
    else if (lang.startsWith('en-in')) score += 50;
    else if (lang.startsWith('en-gb') || lang.startsWith('en-us')) score += 16;
    else if (lang.startsWith('en')) score += 10;

    if (name.includes('natural') || name.includes('neural') || name.includes('online')) score += 25;
    if (name.includes('google')) score += 15;

    for (const hint of FEMALE_HINTS) {
      if (name.includes(hint)) score += 22;
    }
    if (
      name.includes('male') ||
      name.includes('david') ||
      name.includes('mark') ||
      name.includes('ravi') ||
      name.includes('prabhat') ||
      name.includes('madhur') ||
      name.includes('hemant')
    ) {
      score -= 45;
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
   * Remove emojis, markdown symbols, and replace fenced code blocks so voice sounds natural.
   */
  sanitizeForSpeech(text) {
    return (text || '')
      .replace(/```[\s\S]*?```/g, ' Maine code screen par likh diya hai Baby. ')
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
    if (this._ttsAbort) {
      this._ttsAbort.abort();
      this._ttsAbort = null;
    }
    if (this.currentAudio) {
      try {
        this.currentAudio.pause();
        this.currentAudio.src = '';
      } catch {
        // ignore audio cleanup errors
      }
      this.currentAudio = null;
    }
    if (this.currentAudioUrl) {
      URL.revokeObjectURL(this.currentAudioUrl);
      this.currentAudioUrl = null;
    }
    if (this.synth) {
      this.synth.cancel();
    }
    if (this.isSpeaking) {
      this.isSpeaking = false;
      this.onSpeakEnd();
    }
  }

  speak(
    text,
    {
      voiceURI = '',
      pitch = 1.2,
      rate = 0.98,
      mood = 'sweet',
      sarvamApiKey = '',
      sarvamSpeaker = 'ishita',
      geminiApiKey = '',
      geminiVoice = 'Leda'
    } = {}
  ) {
    const cleanSarvamKey = (sarvamApiKey || '').trim();
    const cleanGeminiKey = (geminiApiKey || '').trim();
    const fallbackOpts = { voiceURI, pitch, rate, mood };

    if (cleanSarvamKey) {
      this._speakWithCloudBlob(text, {
        providerLabel: 'Sarvam',
        mood,
        fallbackOpts,
        fetchBlob: (cleanText, signal) => this._fetchSarvamWav(cleanText, {
          apiKey: cleanSarvamKey,
          speaker: sarvamSpeaker || 'ishita',
          rate,
          mood,
          signal
        })
      });
      return;
    }

    if (cleanGeminiKey) {
      this._speakWithCloudBlob(text, {
        providerLabel: 'Gemini',
        mood,
        fallbackOpts,
        fetchBlob: (cleanText, signal) => this._fetchGeminiWav(cleanText, {
          apiKey: cleanGeminiKey,
          voiceName: geminiVoice || 'Leda',
          signal
        })
      });
      return;
    }

    this._speakWithBrowser(text, fallbackOpts);
  }

  _base64ToBytes(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  _pcmToWavBlob(pcmBytes, sampleRate = 24000) {
    const numChannels = 1;
    const bitsPerSample = 16;
    const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
    const blockAlign = (numChannels * bitsPerSample) / 8;
    const dataSize = pcmBytes.byteLength;
    const header = new ArrayBuffer(44);
    const view = new DataView(header);

    view.setUint32(0, 0x52494646, false);
    view.setUint32(4, 36 + dataSize, true);
    view.setUint32(8, 0x57415645, false);
    view.setUint32(12, 0x666d7420, false);
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, byteRate, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, bitsPerSample, true);
    view.setUint32(36, 0x64617461, false);
    view.setUint32(40, dataSize, true);

    return new Blob([header, pcmBytes], { type: 'audio/wav' });
  }

  async _fetchSarvamWav(cleanText, { apiKey, speaker, rate, mood, signal }) {
    const moodCfg = MOODS[mood] || MOODS.sweet;
    const pace = Math.min(1.6, Math.max(0.6, Number(rate) + moodCfg.rateBoost));

    const res = await fetch('https://api.sarvam.ai/text-to-speech', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'api-subscription-key': apiKey
      },
      body: JSON.stringify({
        text: cleanText,
        language_code: 'hi-IN',
        model: 'bulbul:v3',
        speaker,
        pace,
        speech_sample_rate: 22050
      }),
      signal
    });

    if (!res.ok) {
      let errMsg = `HTTP ${res.status}`;
      try {
        const errJson = await res.json();
        if (errJson?.error?.message) errMsg = errJson.error.message;
      } catch {
        // ignore parse error
      }
      throw new Error(errMsg);
    }

    const data = await res.json();
    const base64Audio = data?.audios?.[0];
    if (!base64Audio) throw new Error('Audio response empty');
    return new Blob([this._base64ToBytes(base64Audio)], { type: 'audio/wav' });
  }

  async _fetchGeminiWav(cleanText, { apiKey, voiceName, signal }) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: cleanText }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName }
            }
          }
        }
      }),
      signal
    });

    if (!res.ok) {
      let errMsg = `HTTP ${res.status}`;
      try {
        const errJson = await res.json();
        if (errJson?.error?.message) errMsg = errJson.error.message;
      } catch {
        // ignore parse error
      }
      throw new Error(errMsg);
    }

    const data = await res.json();
    const inline = data?.candidates?.[0]?.content?.parts?.[0]?.inlineData;
    if (!inline?.data) throw new Error('Gemini audio empty');
    const pcmBytes = this._base64ToBytes(inline.data);
    const rateMatch = (inline.mimeType || '').match(/rate=(\d+)/);
    const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
    return this._pcmToWavBlob(pcmBytes, sampleRate);
  }

  async _speakWithCloudBlob(text, { providerLabel, mood, fallbackOpts, fetchBlob }) {
    const cleanText = this.sanitizeForSpeech(text).slice(0, 2400);
    if (!cleanText) return;

    this.stopSpeaking();
    const token = ++this._utteranceToken;
    const controller = new AbortController();
    this._ttsAbort = controller;

    this.isSpeaking = true;
    this.onSpeakStart(mood);

    try {
      const blob = await fetchBlob(cleanText, controller.signal);
      if (token !== this._utteranceToken) return;

      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      this.currentAudio = audio;
      this.currentAudioUrl = url;
      this._ttsAbort = null;

      audio.onended = () => {
        if (token === this._utteranceToken) {
          this.stopSpeaking();
        }
      };
      audio.onerror = () => {
        if (token === this._utteranceToken) {
          this.stopSpeaking();
          this._speakWithBrowser(text, fallbackOpts);
        }
      };

      await audio.play();
    } catch (err) {
      if (err?.name === 'AbortError' || token !== this._utteranceToken) return;
      this._ttsAbort = null;
      this.isSpeaking = false;
      this.onSpeakEnd();
      this.onError(`${providerLabel} voice error (${err.message}) — phone voice use kar rahi hoon 💕`);
      this._speakWithBrowser(text, fallbackOpts);
    }
  }

  _speakWithBrowser(text, { voiceURI = '', pitch = 1.2, rate = 0.98, mood = 'sweet' } = {}) {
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
        utter.lang = voice.lang || 'hi-IN';
      } else {
        utter.lang = 'hi-IN';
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
