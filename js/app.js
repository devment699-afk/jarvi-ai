/**
 * JARVI AI Voice Assistant — Main App Controller
 */

import { MOODS, generateOfflineReply } from './persona.js';
import { JarviVoice, SARVAM_FEMALE_SPEAKERS, GEMINI_FEMALE_VOICES } from './voice.js';
import { askGemini } from './gemini.js';

const STORAGE_SETTINGS = 'jarvi_settings_v1';
const STORAGE_HISTORY = 'jarvi_history_v1';
const STORAGE_STATE = 'jarvi_state_v1';

const DEFAULT_SETTINGS = {
  apiKey: '',
  model: 'gemini-2.5-flash',
  sarvamApiKey: '',
  sarvamSpeaker: 'ishita',
  geminiVoice: 'Leda',
  userName: 'Baby',
  autoSpeak: true,
  voiceURI: '',
  pitch: 1.2,
  rate: 0.98,
  sttLang: 'en-IN',
  moodMode: 'auto',
  spiceLevel: 80,
  memory: ''
};

const QUICK_PROMPTS = [
  'Hey Jarvi, kaisi ho? 🌸',
  'C++ aur Python mein code sikhao 💻',
  'Aaj mood kaisa hai cutie? 💕',
  'Tum gussa ho kya? 🥺',
  'Kuch romantic sunao na ❤️',
  'Thoda flirt karo mujhse 😉'
];

const $ = (id) => document.getElementById(id);

class JarviApp {
  constructor() {
    this.settings = this.loadJSON(STORAGE_SETTINGS, DEFAULT_SETTINGS, true);
    this.history = this.loadJSON(STORAGE_HISTORY, []);
    const savedState = this.loadJSON(STORAGE_STATE, { mood: 'sweet', affection: 72 });
    this.currentMood = MOODS[savedState.mood] ? savedState.mood : 'sweet';
    this.affection = Math.max(10, Math.min(100, Number(savedState.affection ?? 72)));
    this.isThinking = false;
    this.confirmResolver = null;

    this.voice = new JarviVoice({
      onSpeakStart: () => this.setOrbState('speaking'),
      onSpeakEnd: () => this.setOrbState('idle'),
      onListenStart: (mode) => {
        this.setOrbState('listening');
        $('micBtn').classList.add('active');
        $('statusText').textContent =
          mode === 'recorder'
            ? 'Voice record ho rahi hai... (tap mic to send) 🎙️'
            : 'Sun rahi hoon... bolo na 🎙️';
      },
      onListenInterim: (txt) => {
        $('messageInput').value = txt;
      },
      onListenResult: (txt) => {
        $('messageInput').value = '';
        this.handleUserMessage(txt);
      },
      onAudioResult: (audio) => {
        this.handleUserAudio(audio);
      },
      onListenEnd: () => {
        $('micBtn').classList.remove('active');
        if (!this.voice.isSpeaking && !this.isThinking) {
          this.setOrbState('idle');
        }
      },
      onError: (msg) => this.showToast(msg),
      canUseAudioFallback: () => Boolean(this.settings.apiKey.trim())
    });

    this.initDOM();
    this.applyMoodTheme(this.currentMood);
    this.renderQuickPrompts();
    this.renderHistory();
    this.populateSettingsForm();
    this.registerSW();

    if (!this.history.length) {
      const name = this.settings.userName || 'Baby';
      this.addMessage(
        'model',
        `Hii ${name}! Kab se tumhara wait kar rahi thi 💕 Mic dabao ya likho, aaj kya baatein karni hain?`,
        'sweet',
        false
      );
    }
  }

  loadJSON(key, fallback, mergeDefaults = false) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return Array.isArray(fallback) ? [...fallback] : { ...fallback };
      const parsed = JSON.parse(raw);
      return mergeDefaults ? { ...fallback, ...parsed } : parsed;
    } catch {
      return Array.isArray(fallback) ? [...fallback] : { ...fallback };
    }
  }

  saveSettings() {
    localStorage.setItem(STORAGE_SETTINGS, JSON.stringify(this.settings));
  }

  saveHistory() {
    localStorage.setItem(STORAGE_HISTORY, JSON.stringify(this.history.slice(-60)));
  }

  saveState() {
    localStorage.setItem(
      STORAGE_STATE,
      JSON.stringify({ mood: this.currentMood, affection: this.affection })
    );
  }

  initDOM() {
    $('sendBtn').addEventListener('click', () => this.submitTextInput());
    $('messageInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        this.submitTextInput();
      }
    });

    $('micBtn').addEventListener('click', () => {
      if (this.voice.isListening) {
        this.voice.stopListening();
      } else {
        this.voice.startListening(this.settings.sttLang || 'en-IN');
      }
    });

    $('orbBtn').addEventListener('click', () => {
      if (this.voice.isSpeaking) {
        this.voice.stopSpeaking();
        this.showToast('Chup ho gayi baba 🤫');
      } else if (this.voice.isListening) {
        this.voice.stopListening();
      } else {
        this.voice.startListening(this.settings.sttLang || 'en-IN');
      }
    });

    $('autoSpeakBtn').addEventListener('click', () => {
      this.settings.autoSpeak = !this.settings.autoSpeak;
      this.saveSettings();
      this.updateHeaderControls();
      if (!this.settings.autoSpeak) this.voice.stopSpeaking();
      this.showToast(
        this.settings.autoSpeak
          ? 'Sweet Voice ON hai 🔊'
          : 'Voice Mute kar di (sirf text) 🔇'
      );
    });

    $('settingsBtn').addEventListener('click', () => this.openSettings());
    $('closeSettingsBtn').addEventListener('click', () => this.closeSettings());
    $('settingsBackdrop').addEventListener('click', (e) => {
      if (e.target === $('settingsBackdrop')) this.closeSettings();
    });

    $('saveSettingsBtn').addEventListener('click', () => this.handleSaveSettings());
    $('testVoiceBtn').addEventListener('click', () => this.handleTestVoice());

    $('pitchInput').addEventListener('input', (e) => {
      $('pitchVal').textContent = Number(e.target.value).toFixed(2);
    });
    $('rateInput').addEventListener('input', (e) => {
      $('rateVal').textContent = Number(e.target.value).toFixed(2);
    });
    $('spiceInput').addEventListener('input', (e) => {
      $('spiceVal').textContent = `${e.target.value}%`;
    });

    $('clearChatBtn').addEventListener('click', async () => {
      const ok = await this.askConfirm(
        'Chat Reset Karein?',
        'Saari purani baatein clear ho jayengi, kya nayi shuruwaat karni hai?'
      );
      if (!ok) return;
      this.voice.stopSpeaking();
      this.history = [];
      this.currentMood = 'sweet';
      this.affection = 72;
      this.saveHistory();
      this.saveState();
      this.applyMoodTheme('sweet');
      this.renderHistory();
      this.addMessage(
        'model',
        `Fresh start! Haan ji ${this.settings.userName || 'Baby'}, ab batao kya chal raha hai? 🌸`,
        'sweet',
        this.settings.autoSpeak
      );
    });

    $('confirmCancelBtn').addEventListener('click', () => this.resolveConfirm(false));
    $('confirmOkBtn').addEventListener('click', () => this.resolveConfirm(true));

    document.querySelectorAll('.mood-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mood = btn.dataset.mood;
        this.applyMoodTheme(mood);
        this.saveState();
        this.showToast(`${MOODS[mood].emoji} Jarvi ab ${MOODS[mood].label} mood mein hai!`);
      });
    });

    if (this.voice.synth) {
      const refreshVoices = () => this.populateVoiceDropdown();
      refreshVoices();
      setTimeout(refreshVoices, 400);
      if (typeof this.voice.synth.onvoiceschanged !== 'undefined') {
        const prev = this.voice.synth.onvoiceschanged;
        this.voice.synth.onvoiceschanged = () => {
          if (prev) prev();
          refreshVoices();
        };
      }
    }

    this.updateHeaderControls();
  }

  updateHeaderControls() {
    const autoBtn = $('autoSpeakBtn');
    autoBtn.textContent = this.settings.autoSpeak ? '🔊' : '🔇';
    autoBtn.setAttribute('aria-pressed', String(this.settings.autoSpeak));
    $('modeBadge').textContent = this.settings.apiKey.trim()
      ? '✨ Gemini AI Connected'
      : '💫 Hinglish Demo Mode';
  }

  applyMoodTheme(mood) {
    const valid = MOODS[mood] ? mood : 'sweet';
    this.currentMood = valid;
    document.body.dataset.mood = valid;
    const cfg = MOODS[valid];

    $('moodPill').textContent = `${cfg.emoji} ${cfg.label}`;
    if (!this.voice.isListening && !this.voice.isSpeaking && !this.isThinking) {
      $('statusText').textContent = cfg.statusText;
    }

    document.querySelectorAll('.mood-chip').forEach((el) => {
      el.classList.toggle('active', el.dataset.mood === valid);
    });

    $('affectionFill').style.width = `${this.affection}%`;
    $('affectionText').textContent = `${this.affection}%`;
  }

  setOrbState(state) {
    const orb = $('orbBtn');
    orb.classList.remove('idle', 'listening', 'thinking', 'speaking');
    orb.classList.add(state);

    const cfg = MOODS[this.currentMood] || MOODS.sweet;
    if (state === 'speaking') {
      $('statusText').textContent = 'Bol rahi hoon... (tap to pause) 💕';
    } else if (state === 'thinking') {
      $('statusText').textContent = 'Soch rahi hoon... ✨';
    } else if (state === 'idle') {
      $('statusText').textContent = cfg.statusText;
    }
  }

  renderQuickPrompts() {
    const row = $('quickPrompts');
    row.innerHTML = '';
    QUICK_PROMPTS.forEach((text) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'quick-chip';
      btn.textContent = text;
      btn.addEventListener('click', () => this.handleUserMessage(text));
      row.appendChild(btn);
    });
  }

  renderHistory() {
    const list = $('chatList');
    list.innerHTML = '';
    this.history.forEach((msg) => list.appendChild(this.createMessageElement(msg)));
    this.scrollToBottom();
  }

  createMessageElement(msg) {
    const wrap = document.createElement('div');
    wrap.className = `msg ${msg.role === 'user' ? 'msg-user' : 'msg-jarvi'}`;

    const bubble = document.createElement('div');
    bubble.className = 'bubble';

    this._appendFormattedContent(bubble, msg.text || '');

    const meta = document.createElement('div');
    meta.className = 'msg-meta';

    const timeSpan = document.createElement('span');
    timeSpan.textContent = msg.time || '';
    meta.appendChild(timeSpan);

    if (msg.role !== 'user') {
      const moodCfg = MOODS[msg.mood] || MOODS.sweet;
      const tag = document.createElement('span');
      tag.className = 'msg-mood-tag';
      tag.textContent = `${moodCfg.emoji} ${moodCfg.label}`;
      meta.appendChild(tag);

      const replay = document.createElement('button');
      replay.type = 'button';
      replay.className = 'replay-btn';
      replay.title = 'Sunao phir se';
      replay.textContent = '🔊';
      replay.addEventListener('click', () => this.speakText(msg.text, msg.mood));
      meta.appendChild(replay);
    }

    bubble.appendChild(meta);
    wrap.appendChild(bubble);
    return wrap;
  }

  addMessage(role, text, mood = this.currentMood, shouldSpeak = false) {
    const now = new Date();
    const time = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const entry = { role, text, mood, time };
    this.history.push(entry);
    this.saveHistory();

    const list = $('chatList');
    list.appendChild(this.createMessageElement(entry));
    this.scrollToBottom();

    if (shouldSpeak && role !== 'user') {
      this.speakText(text, mood);
    }
  }

  _appendFormattedContent(container, rawText) {
    const codeRegex = /```([a-zA-Z0-9_+-]*)\n?([\s\S]*?)```/g;
    let lastIndex = 0;
    let match;

    while ((match = codeRegex.exec(rawText)) !== null) {
      const before = rawText.slice(lastIndex, match.index).trim();
      if (before) {
        const p = document.createElement('p');
        p.className = 'msg-text';
        p.textContent = before;
        container.appendChild(p);
      }

      const lang = (match[1] || 'code').trim();
      const codeBody = match[2].replace(/\n$/, '');

      const card = document.createElement('div');
      card.className = 'code-card';

      const header = document.createElement('div');
      header.className = 'code-header';

      const langEl = document.createElement('span');
      langEl.className = 'code-lang';
      langEl.textContent = lang;
      header.appendChild(langEl);

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'copy-code-btn';
      copyBtn.textContent = 'Copy 📋';
      copyBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(codeBody);
          copyBtn.textContent = 'Copied! ✓';
          setTimeout(() => {
            copyBtn.textContent = 'Copy 📋';
          }, 1500);
        } catch {
          this.showToast('Copy nahi ho paya — manually select karo 💕');
        }
      });
      header.appendChild(copyBtn);

      const pre = document.createElement('pre');
      const codeEl = document.createElement('code');
      codeEl.textContent = codeBody;
      pre.appendChild(codeEl);

      card.appendChild(header);
      card.appendChild(pre);
      container.appendChild(card);

      lastIndex = codeRegex.lastIndex;
    }

    const tail = rawText.slice(lastIndex).trim();
    if (tail || lastIndex === 0) {
      const p = document.createElement('p');
      p.className = 'msg-text';
      p.textContent = tail || rawText;
      container.appendChild(p);
    }
  }

  speakText(text, mood = this.currentMood) {
    this.voice.speak(text, {
      voiceURI: this.settings.voiceURI,
      pitch: this.settings.pitch,
      rate: this.settings.rate,
      mood,
      sarvamApiKey: this.settings.sarvamApiKey,
      sarvamSpeaker: this.settings.sarvamSpeaker,
      geminiApiKey: this.settings.apiKey,
      geminiVoice: this.settings.geminiVoice
    });
  }

  scrollToBottom() {
    const list = $('chatList');
    requestAnimationFrame(() => {
      list.scrollTop = list.scrollHeight;
    });
  }

  submitTextInput() {
    const input = $('messageInput');
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    this.handleUserMessage(text);
  }

  async handleUserMessage(text) {
    const clean = (text || '').trim();
    if (!clean || this.isThinking) return;

    await this._deliverReply(clean, async (historyBeforeUser) => {
      if (this.settings.apiKey.trim()) {
        const res = await askGemini({
          apiKey: this.settings.apiKey,
          model: this.settings.model || 'gemini-2.5-flash',
          history: historyBeforeUser,
          userMessage: clean,
          settings: this.settings,
          currentMood: this.currentMood,
          affection: this.affection
        });
        return {
          mood: res.mood,
          text: res.text,
          affectionDelta: res.mood === 'gusselu' ? -6 : 4
        };
      }
      await new Promise((r) => setTimeout(r, 420));
      return generateOfflineReply(clean, this.settings, this.currentMood, this.affection);
    });
  }

  async handleUserAudio(audio) {
    if (!audio?.base64 || this.isThinking) return;
    if (!this.settings.apiKey.trim()) {
      this.showToast('Voice recording ke liye Settings (⚙️) mein Gemini API key daalo 💕');
      return;
    }

    await this._deliverReply('🎙️ [Voice Message]', async (historyBeforeUser) => {
      const res = await askGemini({
        apiKey: this.settings.apiKey,
        model: this.settings.model || 'gemini-2.5-flash',
        history: historyBeforeUser,
        userAudio: audio,
        settings: this.settings,
        currentMood: this.currentMood,
        affection: this.affection
      });
      return {
        mood: res.mood,
        text: res.text,
        affectionDelta: res.mood === 'gusselu' ? -6 : 4
      };
    });
  }

  async _deliverReply(userLabel, fetchReplyFn) {
    this.addMessage('user', userLabel, this.currentMood, false);
    this.isThinking = true;
    this.setOrbState('thinking');

    try {
      const res = await fetchReplyFn(this.history.slice(0, -1));
      let replyMood = res.mood;
      this.affection = Math.min(
        100,
        Math.max(15, this.affection + Number(res.affectionDelta ?? 4))
      );

      if (this.settings.moodMode !== 'auto') {
        replyMood = this.settings.moodMode;
      }

      this.isThinking = false;
      this.applyMoodTheme(replyMood);
      this.saveState();
      this.addMessage('model', res.text, replyMood, this.settings.autoSpeak);
    } catch (err) {
      this.isThinking = false;
      this.setOrbState('idle');
      const fallback = generateOfflineReply(userLabel, this.settings, this.currentMood, this.affection);
      this.showToast(`Gemini error: ${err.message} — Demo mode reply de rahi hoon`);
      this.applyMoodTheme(fallback.mood);
      this.addMessage('model', fallback.text, fallback.mood, this.settings.autoSpeak);
    }
  }

  populateVoiceDropdown() {
    const select = $('voiceSelect');
    const voices = this.voice.loadVoices();
    select.innerHTML = '';

    const autoOpt = document.createElement('option');
    autoOpt.value = '';
    autoOpt.textContent = '✨ Auto Best Sweet Voice (Recommended)';
    select.appendChild(autoOpt);

    voices.forEach((v) => {
      const opt = document.createElement('option');
      opt.value = v.voiceURI;
      opt.textContent = `${v.name} (${v.lang})`;
      select.appendChild(opt);
    });

    select.value = this.settings.voiceURI || '';
  }

  _populateVoiceOptions(selectEl, items, selectedValue) {
    if (!selectEl) return;
    selectEl.innerHTML = '';
    items.forEach((item) => {
      const opt = document.createElement('option');
      opt.value = item.id;
      opt.textContent = item.label;
      selectEl.appendChild(opt);
    });
    selectEl.value = selectedValue;
  }

  populateSettingsForm() {
    $('apiKeyInput').value = this.settings.apiKey || '';
    $('modelInput').value = this.settings.model || 'gemini-2.5-flash';
    $('sarvamKeyInput').value = this.settings.sarvamApiKey || '';
    $('userNameInput').value = this.settings.userName || 'Baby';
    $('sttLangSelect').value = this.settings.sttLang || 'en-IN';
    $('moodModeSelect').value = this.settings.moodMode || 'auto';
    $('pitchInput').value = this.settings.pitch ?? 1.2;
    $('pitchVal').textContent = Number(this.settings.pitch ?? 1.2).toFixed(2);
    $('rateInput').value = this.settings.rate ?? 0.98;
    $('rateVal').textContent = Number(this.settings.rate ?? 0.98).toFixed(2);
    $('spiceInput').value = this.settings.spiceLevel ?? 80;
    $('spiceVal').textContent = `${this.settings.spiceLevel ?? 80}%`;
    $('memoryInput').value = this.settings.memory || '';
    this._populateVoiceOptions($('sarvamSpeakerSelect'), SARVAM_FEMALE_SPEAKERS, this.settings.sarvamSpeaker || 'ishita');
    this._populateVoiceOptions($('geminiVoiceSelect'), GEMINI_FEMALE_VOICES, this.settings.geminiVoice || 'Leda');
    this.populateVoiceDropdown();
  }

  openSettings() {
    this.populateSettingsForm();
    $('settingsBackdrop').classList.add('open');
  }

  closeSettings() {
    $('settingsBackdrop').classList.remove('open');
  }

  handleSaveSettings() {
    this.settings = {
      ...this.settings,
      apiKey: $('apiKeyInput').value.trim(),
      model: $('modelInput').value.trim() || 'gemini-2.5-flash',
      sarvamApiKey: $('sarvamKeyInput').value.trim(),
      sarvamSpeaker: $('sarvamSpeakerSelect').value || 'ishita',
      geminiVoice: $('geminiVoiceSelect').value || 'Leda',
      userName: $('userNameInput').value.trim() || 'Baby',
      voiceURI: $('voiceSelect').value,
      sttLang: $('sttLangSelect').value,
      moodMode: $('moodModeSelect').value,
      pitch: Number($('pitchInput').value),
      rate: Number($('rateInput').value),
      spiceLevel: Number($('spiceInput').value),
      memory: $('memoryInput').value.trim()
    };
    this.saveSettings();
    this.updateHeaderControls();
    if (this.settings.moodMode !== 'auto') {
      this.applyMoodTheme(this.settings.moodMode);
      this.saveState();
    }
    this.closeSettings();
    this.showToast('Settings save ho gayi Baby 💕');
  }

  handleTestVoice() {
    const name = $('userNameInput').value.trim() || 'Baby';
    this.voice.speak(
      `Hii ${name}, main hoon tumhari Jarvi... meri awaaz sweet aur pyaari lag rahi hai na?`,
      {
        voiceURI: $('voiceSelect').value,
        pitch: Number($('pitchInput').value),
        rate: Number($('rateInput').value),
        mood: this.currentMood,
        sarvamApiKey: $('sarvamKeyInput').value.trim(),
        sarvamSpeaker: $('sarvamSpeakerSelect').value || 'ishita',
        geminiApiKey: $('apiKeyInput').value.trim(),
        geminiVoice: $('geminiVoiceSelect').value || 'Leda'
      }
    );
  }

  askConfirm(title, body) {
    $('confirmTitle').textContent = title;
    $('confirmBody').textContent = body;
    $('confirmBackdrop').classList.add('open');
    return new Promise((resolve) => {
      this.confirmResolver = resolve;
    });
  }

  resolveConfirm(answer) {
    $('confirmBackdrop').classList.remove('open');
    if (this.confirmResolver) {
      this.confirmResolver(answer);
      this.confirmResolver = null;
    }
  }

  showToast(message) {
    const toast = $('toast');
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      toast.classList.remove('show');
    }, 3200);
  }

  registerSW() {
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker
        .register('./sw.js', { updateViaCache: 'none' })
        .then((reg) => reg.update().catch(() => {}))
        .catch(() => {});
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new JarviApp();
});
