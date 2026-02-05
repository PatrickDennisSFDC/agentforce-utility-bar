import { LightningElement, track, api, wire } from 'lwc';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import getAvailableAgents from '@salesforce/apex/AFCustomUtilityController.getAvailableAgents';
import startAgentSession from '@salesforce/apex/AFCustomUtilityController.startAgentSession';
import sendAgentMessage from '@salesforce/apex/AFCustomUtilityController.sendAgentMessage';
import endAgentSession from '@salesforce/apex/AFCustomUtilityController.endAgentSession';
import getContextForAgent from '@salesforce/apex/AFCustomUtilityRecordContextService.getContextForAgent';
import getSpeechSynthesisAudio from '@salesforce/apex/AFCustomUtilityElevenLabsService.getSpeechSynthesisAudio';
import getAvailableVoices from '@salesforce/apex/AFCustomUtilityElevenLabsService.getAvailableVoices';
import getBrowserAuthConfig from '@salesforce/apex/AFCustomUtilityElevenLabsService.getBrowserAuthConfig';
import getElevenLabsSTTConfig from '@salesforce/apex/AFCustomUtilityElevenLabsService.getElevenLabsSTTConfig';
import isElevenLabsConfigured from '@salesforce/apex/AFCustomUtilityElevenLabsService.isElevenLabsConfigured';
import optimizeForVoice from '@salesforce/apex/AFCustomUtilityVoiceOptimizationService.optimizeForVoice';
import shouldSkipOptimization from '@salesforce/apex/AFCustomUtilityVoiceOptimizationService.shouldSkipOptimization';
import isVoiceOptimizationEnabled from '@salesforce/apex/AFCustomUtilityVoiceOptimizationService.isVoiceOptimizationEnabled';
import getUserSettings from '@salesforce/apex/AFCustomUtilityUserSettingsService.getUserSettings';
import saveSingleSetting from '@salesforce/apex/AFCustomUtilityUserSettingsService.saveSingleSetting';
import { getRecord } from 'lightning/uiRecordApi';
import { NavigationMixin } from 'lightning/navigation';
import { CurrentPageReference } from 'lightning/navigation';
import { UtilityBarAPI } from 'lightning/platformUtilityBarApi';
import USER_ID from '@salesforce/user/Id';
import SMALL_PHOTO_URL from '@salesforce/schema/User.SmallPhotoUrl';
import FULL_PHOTO_URL from '@salesforce/schema/User.FullPhotoUrl';
import MEDIUM_PHOTO_URL from '@salesforce/schema/User.MediumPhotoUrl';

export default class AFCustomUtility extends NavigationMixin(LightningElement) {
    @track isModalOpen = false;
    @track selectedAgentId = '';
    @track agentOptions = [];
    @track conversationMessages = [];
    @track isRecording = false;
    @track isAgentResponding = false;
    @track sessionId = null;
    @track sequenceId = 0;
    @track ttsEnabled = true; // Default to enabled (only for voice mode)
    @track errorMessage = '';
    @track interactionMode = 'text'; // 'text', 'whisper', or 'voice'
    @track selectedAgentName = ''; // Store agent name for display
    @track textInputValue = ''; // Text input value when in text mode
    @track userPhotoUrl = null; // Current user's Chatter photo URL
    @track isMuted = false; // Microphone mute state (for voice mode)
    @track currentSessionId = null; // ID of current active session
    
    // User Settings (loaded from hierarchical custom setting)
    @track isSettingsOpen = false;
    @track selectedVoiceId = 'EXAVITQu4vr4xnSDxMaL'; // Default: Bella
    @track voiceStability = 50; // 0-100, default 50%
    @track voiceSimilarity = 80; // 0-100, default 80%
    @track voiceSpeedUI = 50; // 0-100 UI value, maps to ElevenLabs 0.7-1.2 range
    @track voiceStyle = 20; // 0-100, default 20% (style/expression)
    @track voiceVerbosity = 'balanced'; // 'brief', 'balanced', or 'detailed'
    @track voiceTone = 'friendly'; // 'professional', 'friendly', or 'casual'
    @track availableVoices = [];
    @track isTestingVoice = false;
    @track settingsLoaded = false; // Track if settings have been loaded from server
    
    // Transcription Settings
    @track useElevenLabsSTT = true; // Default to ElevenLabs if configured
    @track elevenLabsConfigured = false;
    @track currentTranscriptDisplay = ''; // Real-time transcript display
    @track isTranscribing = false;
    accumulatedTranscript = ''; // Accumulated transcript for silence detection
    
    // Summarization Settings (for long TTS responses)
    @track summarizationEnabled = true;
    @track summarizationThreshold = 500; // Characters
    @track isSummarizing = false;
    
    // Auto-navigation Settings
    @track autoNavigateToRecords = false; // Default off - user must opt-in
    processedMessageIds = new Set(); // Track which messages we've already auto-navigated for
    
    // ElevenLabs WebSocket STT
    elevenLabsSTTSocket = null;
    elevenLabsSTTConfig = null;
    mediaRecorderForSTT = null;
    audioChunksForSTT = [];
    
    recognition = null;
    speechSynthesis = null;
    currentTranscript = '';
    lastUsedAgentId = null; // Session-only memory
    pressHoldActive = false;
    lastSentMessage = ''; // Track last sent message to prevent duplicates
    lastUserMessage = ''; // Track user message for voice optimization context
    isProcessingMessage = false;
    isAudioPlaying = false; // Track if agent audio is currently playing
    currentAudioElement = null; // Track current audio element to prevent multiple simultaneous playbacks; // Flag to prevent concurrent message processing
    cachedAgentApiName = null; // Cache agent API name during session
    agentMap = {}; // Store agent metadata for quick lookup (id -> agent object)
    
    // Speech Foundations WebSocket connection
    websocketConnection = null;
    speechFoundationsToken = null;
    
    // Audio Visualization
    audioContext = null;
    analyserNode = null;
    microphoneStream = null;
    visualizationAnimationId = null;
    
    // Utility Bar API
    utilityBarApi = null;
    voiceModeIndicatorInterval = null; // Interval for continuous highlighting when voice mode is active
    
    // Current page context
    currentRecordId = null;
    currentObjectApiName = null;
    currentPageType = 'home';

    async connectedCallback() {
        this.loadAvailableAgents();
        this.loadAvailableVoices();
        this.loadUserSettings(); // Load all user settings from Salesforce
        this.checkElevenLabsConfiguration();
        this.initializeSpeechRecognition();
        this.initializeSpeechSynthesis();
        
        // Get utility bar API (optional)
        if (UtilityBarAPI) {
            try {
                this.utilityBarApi = await UtilityBarAPI.getInstance();
            } catch (error) {
                // Utility bar API may not be available in all contexts (e.g., outside utility bar)
                // This is not critical, so we'll just log and continue
                console.warn('[AF Custom Utility] Could not get UtilityBarAPI (this is OK if not in utility bar context):', 
                    error?.message || JSON.stringify(error));
            }
        }
        
        // Fallback to URL parsing for initial context
        this.detectPageContextFromURL();
        
    }
    
    // Wire adapter to get current page reference for context detection
    @wire(CurrentPageReference)
    handlePageReference(pageRef) {
        if (pageRef) {
            // Primary: Try to get from pageRef attributes
            if (pageRef.attributes?.recordId) {
                this.currentRecordId = pageRef.attributes.recordId;
                this.currentObjectApiName = pageRef.attributes.objectApiName || null;
                this.currentPageType = 'record';
                return;
            }
            
            // Fallback: Check state (some navigation uses state)
            if (pageRef.state?.recordId) {
                this.currentRecordId = pageRef.state.recordId;
                this.currentObjectApiName = pageRef.state.objectApiName || null;
                this.currentPageType = 'record';
                return;
            }
            
            // If no record context in pageRef, fall back to URL parsing
            this.detectPageContextFromURL();
        }
    }
    
    // Wire adapter to load current user's Chatter photo
    @wire(getRecord, {
        recordId: USER_ID,
        fields: [SMALL_PHOTO_URL, MEDIUM_PHOTO_URL, FULL_PHOTO_URL]
    })
    wiredUserRecord({ error, data }) {
        if (data) {
            // Prefer MediumPhotoUrl for avatar, fallback to SmallPhotoUrl or FullPhotoUrl
            this.userPhotoUrl = data.fields.MediumPhotoUrl?.value || 
                               data.fields.SmallPhotoUrl?.value || 
                               data.fields.FullPhotoUrl?.value || 
                               null;
        } else if (error) {
            console.warn('[AF Custom Utility] Failed to load user photo:', error);
            // Fallback to initials if photo can't be loaded
            this.userPhotoUrl = null;
        }
    }
    
    renderedCallback() {
        // Render markdown content for messages
        this.renderMessageContent();
        
        // Auto-scroll when conversation messages change
        // This ensures newest messages scroll into view after DOM updates
        if (this.conversationMessages && this.conversationMessages.length > 0) {
            // Use a small delay to ensure DOM has fully rendered
            setTimeout(() => {
                this.scrollToBottom();
            }, 50);
        }
    }
    
    // Render markdown content for all messages
    renderMessageContent() {
        try {
            const messageElements = this.template.querySelectorAll('.message-content');
            if (!messageElements || messageElements.length === 0) return;
            
            messageElements.forEach((element) => {
                // Get message ID from data attribute
                const msgId = element.getAttribute('data-msg-id');
                if (!msgId) return;
                
                // Find message object
                const message = this.conversationMessages.find(msg => String(msg.id) === msgId);
                if (!message) return;
                
                // Render formatted content
                const formattedContent = this.formatMessageText(message);
                if (element.innerHTML !== formattedContent) {
                    element.innerHTML = formattedContent;
                }
            });
        } catch (error) {
            console.warn('[AF Custom Utility] Error rendering message content:', error);
        }
    }

    disconnectedCallback() {
        // Cleanup silence timer
        if (this.silenceTimer) {
            clearTimeout(this.silenceTimer);
            this.silenceTimer = null;
        }
        // Cleanup ElevenLabs STT
        if (this.elevenLabsSTTSocket) {
            this.stopElevenLabsSTT();
        }
        if (this.recognition) {
            this.recognition.stop();
        }
        if (this.websocketConnection) {
            this.websocketConnection.close();
        }
        if (this.sessionId) {
            this.endSession();
        }
        // Cleanup audio visualization resources
        this.cleanupAudioVisualization();
    }

    // Load available agents
    async loadAvailableAgents() {
        try {
            const agents = await getAvailableAgents();
            this.agentOptions = agents.map(agent => ({
                label: agent.name,
                value: agent.id,
                description: agent.description,
                apiName: agent.apiName,
                version: agent.version || '1.0.0' // Store version
            }));
            
            // Store agent map for quick lookup
            this.agentMap = {};
            agents.forEach(agent => {
                this.agentMap[agent.id] = agent;
            });
            
            // Auto-select last used agent if available
            if (this.lastUsedAgentId && this.agentOptions.find(opt => opt.value === this.lastUsedAgentId)) {
                this.selectedAgentId = this.lastUsedAgentId;
                const agent = this.agentMap[this.selectedAgentId];
                this.selectedAgentName = agent ? agent.name : 'Agent';
                // Start fresh session (no auto-restore)
                this.startNewSession();
                await this.startSession(this.lastUsedAgentId);
            }
        } catch (error) {
            this.showError('Failed to load agents', error.body?.message || error.message);
        }
    }
    
    // Load available ElevenLabs voices
    async loadAvailableVoices() {
        try {
            const voices = await getAvailableVoices();
            this.availableVoices = voices;
            console.log('[AF Custom Utility] Loaded', voices.length, 'available voices');
        } catch (error) {
            console.warn('[AF Custom Utility] Failed to load voices:', error);
            // Use default voices if API call fails
            this.availableVoices = [
                { id: 'EXAVITQu4vr4xnSDxMaL', name: 'Bella', description: 'Female, Clear, Friendly' },
                { id: '21m00Tcm4TlvDq8ikWAM', name: 'Rachel', description: 'Female, Calm, Professional' },
                { id: 'TxGEqnHWrfWFTfGW9XjX', name: 'Josh', description: 'Male, Deep, Narrator' },
                { id: 'pNInz6obpgDQGcFmaJgB', name: 'Adam', description: 'Male, Deep, Professional' }
            ];
        }
    }
    
    // Load all user settings from hierarchical custom setting
    async loadUserSettings() {
        try {
            const settings = await getUserSettings();
            if (settings) {
                this.selectedVoiceId = settings.selectedVoiceId || this.selectedVoiceId;
                this.voiceStability = settings.voiceStability !== undefined ? settings.voiceStability : this.voiceStability;
                this.voiceSimilarity = settings.voiceSimilarity !== undefined ? settings.voiceSimilarity : this.voiceSimilarity;
                this.voiceSpeedUI = settings.voiceSpeedUI !== undefined ? settings.voiceSpeedUI : this.voiceSpeedUI;
                this.voiceStyle = settings.voiceStyle !== undefined ? settings.voiceStyle : this.voiceStyle;
                this.voiceVerbosity = settings.voiceVerbosity || this.voiceVerbosity;
                this.voiceTone = settings.voiceTone || this.voiceTone;
                this.useElevenLabsSTT = settings.useElevenLabsSTT !== undefined ? settings.useElevenLabsSTT : this.useElevenLabsSTT;
                this.summarizationEnabled = settings.enableSummarization !== undefined ? settings.enableSummarization : this.summarizationEnabled;
                this.autoNavigateToRecords = settings.autoNavigateRecords !== undefined ? settings.autoNavigateRecords : this.autoNavigateToRecords;
                
                // Set default interaction mode if configured
                if (settings.defaultInteractionMode && ['text', 'whisper', 'voice'].includes(settings.defaultInteractionMode)) {
                    this.interactionMode = settings.defaultInteractionMode;
                }
                
                this.settingsLoaded = true;
                console.log('[AF Custom Utility] Loaded user settings from server:', settings);
            }
        } catch (error) {
            console.warn('[AF Custom Utility] Failed to load user settings, using defaults:', error);
            this.settingsLoaded = true; // Mark as loaded even on error to prevent repeated attempts
        }
    }
    
    // Save a single setting to Salesforce (debounced for sliders)
    async saveSetting(settingName, value) {
        try {
            await saveSingleSetting({ 
                settingName: settingName, 
                settingValue: String(value) 
            });
            console.log('[AF Custom Utility] Saved setting:', settingName, '=', value);
        } catch (error) {
            console.warn('[AF Custom Utility] Failed to save setting:', settingName, error);
        }
    }
    
    // Debounce helper for slider changes
    _saveSettingDebounced(settingName, value) {
        // Clear any existing timeout for this setting
        if (this._settingTimeouts && this._settingTimeouts[settingName]) {
            clearTimeout(this._settingTimeouts[settingName]);
        }
        if (!this._settingTimeouts) {
            this._settingTimeouts = {};
        }
        // Debounce by 500ms to avoid saving on every slider drag
        this._settingTimeouts[settingName] = setTimeout(() => {
            this.saveSetting(settingName, value);
        }, 500);
    }
    
    // Get voice options for combobox
    get voiceOptions() {
        return this.availableVoices.map(voice => ({
            label: voice.name,
            value: voice.id,
            description: voice.description
        }));
    }
    
    // Get description of selected voice
    get selectedVoiceDescription() {
        const voice = this.availableVoices.find(v => v.id === this.selectedVoiceId);
        return voice ? voice.description : '';
    }
    
    // Display values for sliders
    get stabilityDisplayValue() {
        return `${this.voiceStability}%`;
    }
    
    get similarityDisplayValue() {
        return `${this.voiceSimilarity}%`;
    }
    
    // Toggle settings panel
    handleToggleSettings() {
        this.isSettingsOpen = !this.isSettingsOpen;
    }
    
    // Close settings panel
    handleCloseSettings() {
        this.isSettingsOpen = false;
    }
    
    // Handle voice selection change
    handleVoiceChange(event) {
        this.selectedVoiceId = event.detail.value;
        this.saveSetting('selectedVoiceId', this.selectedVoiceId);
    }
    
    // Handle stability slider change
    handleStabilityChange(event) {
        this.voiceStability = event.detail.value;
        this._saveSettingDebounced('voiceStability', this.voiceStability);
    }
    
    // Handle similarity slider change
    handleSimilarityChange(event) {
        this.voiceSimilarity = event.detail.value;
        this._saveSettingDebounced('voiceSimilarity', this.voiceSimilarity);
    }
    
    // Handle speed slider change (maps 0-100 UI to 0.7-1.2 ElevenLabs range)
    handleSpeedChange(event) {
        this.voiceSpeedUI = parseInt(event.detail.value, 10);
        this._saveSettingDebounced('voiceSpeedUI', this.voiceSpeedUI);
    }
    
    // Map UI value (0-100) to ElevenLabs speed (0.7-1.2)
    get voiceSpeedElevenLabs() {
        // 0 -> 0.7, 50 -> 0.95, 100 -> 1.2
        return 0.7 + (this.voiceSpeedUI / 100) * 0.5;
    }
    
    // Display value for speed slider
    get speedDisplayValue() {
        return `${this.voiceSpeedElevenLabs.toFixed(2)}x`;
    }
    
    // Handle style/expression slider change
    handleStyleChange(event) {
        this.voiceStyle = parseInt(event.detail.value, 10);
        this._saveSettingDebounced('voiceStyle', this.voiceStyle);
    }
    
    // Map UI value (0-100) to ElevenLabs style (0.0-1.0)
    get voiceStyleElevenLabs() {
        return this.voiceStyle / 100;
    }
    
    // Display value for style slider
    get styleDisplayValue() {
        return `${this.voiceStyle}%`;
    }
    
    // Test the selected voice with all current settings
    async handleTestVoice() {
        if (this.isTestingVoice) return;
        
        this.isTestingVoice = true;
        try {
            const testText = "Hello! This is a test of the selected voice with your current settings. How does it sound?";
            
            // Build voice settings map with current values
            const voiceSettings = {
                stability: this.voiceStability / 100,
                similarity: this.voiceSimilarity / 100,
                speed: this.voiceSpeedElevenLabs,
                style: this.voiceStyleElevenLabs
            };
            
            console.log('[AF Custom Utility] Testing voice:', this.selectedVoiceId, 'with settings:', voiceSettings);
            
            const audioData = await getSpeechSynthesisAudio({ 
                text: testText, 
                voiceId: this.selectedVoiceId,
                language: 'en',
                voiceSettings: voiceSettings
            });
            
            if (audioData) {
                await this.playAudioFromData(audioData);
            }
        } catch (error) {
            console.error('[AF Custom Utility] Voice test failed:', error);
            this.showError('Voice test failed', error.body?.message || error.message);
        } finally {
            this.isTestingVoice = false;
        }
    }
    
    // Check if ElevenLabs is configured
    async checkElevenLabsConfiguration() {
        try {
            this.elevenLabsConfigured = await isElevenLabsConfigured();
            console.log('[AF Custom Utility] ElevenLabs configured:', this.elevenLabsConfigured);
            
            // Load saved transcription preference
            const savedPref = localStorage.getItem('af_utility_use_elevenlabs_stt');
            if (savedPref !== null) {
                this.useElevenLabsSTT = savedPref === 'true' && this.elevenLabsConfigured;
            } else {
                this.useElevenLabsSTT = this.elevenLabsConfigured;
            }
        } catch (error) {
            console.warn('[AF Custom Utility] Error checking ElevenLabs config:', error);
            this.elevenLabsConfigured = false;
            this.useElevenLabsSTT = false;
        }
    }
    
    // Toggle transcription engine
    handleTranscriptionEngineChange(event) {
        this.useElevenLabsSTT = event.target.checked;
        this.saveSetting('useElevenLabsSTT', this.useElevenLabsSTT);
        console.log('[AF Custom Utility] Transcription engine:', this.useElevenLabsSTT ? 'ElevenLabs' : 'Browser');
    }
    
    // Get transcription engine label
    get transcriptionEngineLabel() {
        return this.useElevenLabsSTT ? 'ElevenLabs (Premium)' : 'Browser (Free)';
    }
    
    // Load summarization threshold from org settings (user preference is in loadUserSettings)
    async loadSummarizationThreshold() {
        try {
            const threshold = await getSummarizationThreshold();
            this.summarizationThreshold = threshold || 500;
            console.log('[AF Custom Utility] Summarization threshold:', this.summarizationThreshold);
        } catch (error) {
            console.warn('[AF Custom Utility] Error loading summarization threshold:', error);
            this.summarizationThreshold = 500;
            this.summarizationThreshold = 500;
        }
    }
    
    // Toggle voice optimization (summarization)
    handleSummarizationChange(event) {
        this.summarizationEnabled = event.target.checked;
        this.saveSetting('enableSummarization', this.summarizationEnabled);
        console.log('[AF Custom Utility] Voice Optimization:', this.summarizationEnabled ? 'Enabled' : 'Disabled');
    }
    
    // Get voice optimization status label
    get summarizationStatusLabel() {
        if (!this.summarizationEnabled) return 'Disabled';
        const verbosityLabel = this.voiceVerbosity.charAt(0).toUpperCase() + this.voiceVerbosity.slice(1);
        const toneLabel = this.voiceTone.charAt(0).toUpperCase() + this.voiceTone.slice(1);
        return `Enabled • ${verbosityLabel} • ${toneLabel}`;
    }
    
    // Verbosity button variants
    get briefButtonVariant() {
        return this.voiceVerbosity === 'brief' ? 'brand' : 'neutral';
    }
    
    get balancedButtonVariant() {
        return this.voiceVerbosity === 'balanced' ? 'brand' : 'neutral';
    }
    
    get detailedButtonVariant() {
        return this.voiceVerbosity === 'detailed' ? 'brand' : 'neutral';
    }
    
    // Verbosity handlers
    handleVerbosityBrief() {
        this.voiceVerbosity = 'brief';
        this.saveSetting('voiceVerbosity', 'brief');
        console.log('[AF Custom Utility] Voice verbosity set to: brief');
    }
    
    handleVerbosityBalanced() {
        this.voiceVerbosity = 'balanced';
        this.saveSetting('voiceVerbosity', 'balanced');
        console.log('[AF Custom Utility] Voice verbosity set to: balanced');
    }
    
    handleVerbosityDetailed() {
        this.voiceVerbosity = 'detailed';
        this.saveSetting('voiceVerbosity', 'detailed');
        console.log('[AF Custom Utility] Voice verbosity set to: detailed');
    }
    
    // Tone button variants
    get professionalToneVariant() {
        return this.voiceTone === 'professional' ? 'brand' : 'neutral';
    }
    
    get friendlyToneVariant() {
        return this.voiceTone === 'friendly' ? 'brand' : 'neutral';
    }
    
    get casualToneVariant() {
        return this.voiceTone === 'casual' ? 'brand' : 'neutral';
    }
    
    // Tone handlers
    handleToneProfessional() {
        this.voiceTone = 'professional';
        this.saveSetting('voiceTone', 'professional');
        console.log('[AF Custom Utility] Voice tone set to: professional');
    }
    
    handleToneFriendly() {
        this.voiceTone = 'friendly';
        this.saveSetting('voiceTone', 'friendly');
        console.log('[AF Custom Utility] Voice tone set to: friendly');
    }
    
    handleToneCasual() {
        this.voiceTone = 'casual';
        this.saveSetting('voiceTone', 'casual');
        console.log('[AF Custom Utility] Voice tone set to: casual');
    }
    
    // Check if text needs voice optimization (called from Apex now)
    shouldSummarizeText(text) {
        if (!this.summarizationEnabled) return false;
        if (!text) return false;
        return text.length > this.summarizationThreshold;
    }
    
    // Toggle auto-navigate
    handleAutoNavigateChange(event) {
        this.autoNavigateToRecords = event.target.checked;
        this.saveSetting('autoNavigateRecords', this.autoNavigateToRecords);
        console.log('[AF Custom Utility] Auto-navigate to records:', this.autoNavigateToRecords ? 'Enabled' : 'Disabled');
    }
    
    // Get auto-navigate status label
    get autoNavigateStatusLabel() {
        return this.autoNavigateToRecords ? 'Enabled' : 'Disabled';
    }
    
    // Extract record IDs from text
    extractRecordIds(text) {
        if (!text) return [];
        
        const idPattern = /\b([a-zA-Z0-9]{18}|[a-zA-Z0-9]{15})\b/g;
        const matches = [];
        let match;
        
        while ((match = idPattern.exec(text)) !== null) {
            if (this.isValidSalesforceId(match[1])) {
                matches.push(match[1]);
            }
        }
        
        return [...new Set(matches)]; // Remove duplicates
    }
    
    // Auto-navigate to the first record ID in a message (if enabled)
    autoNavigateIfEnabled(messageId, text) {
        if (!this.autoNavigateToRecords) return;
        if (!messageId || !text) return;
        
        // Don't process the same message twice
        if (this.processedMessageIds.has(messageId)) return;
        this.processedMessageIds.add(messageId);
        
        // Extract record IDs
        const recordIds = this.extractRecordIds(text);
        
        if (recordIds.length > 0) {
            const recordId = recordIds[0]; // Navigate to first record
            console.log('[AF Custom Utility] Auto-navigating to record:', recordId);
            
            // Small delay to let the UI update first
            setTimeout(() => {
                this.navigateToRecord(recordId);
            }, 500);
        }
    }
    
    // Initialize ElevenLabs WebSocket STT
    async initializeElevenLabsSTT() {
        if (!this.elevenLabsConfigured) {
            console.log('[AF Custom Utility] ElevenLabs not configured, using browser STT');
            return false;
        }
        
        try {
            // Get config from Apex
            this.elevenLabsSTTConfig = await getElevenLabsSTTConfig();
            console.log('[AF Custom Utility] ElevenLabs STT config loaded');
            return true;
        } catch (error) {
            console.error('[AF Custom Utility] Failed to get ElevenLabs STT config:', error);
            return false;
        }
    }
    
    // Connect to ElevenLabs WebSocket for STT
    async connectElevenLabsSTTWebSocket() {
        if (!this.elevenLabsSTTConfig) {
            const initialized = await this.initializeElevenLabsSTT();
            if (!initialized) return false;
        }
        
        try {
            const { apiKey, wsEndpoint, model } = this.elevenLabsSTTConfig;
            
            // Construct WebSocket URL with auth
            const wsUrl = `${wsEndpoint}?model_id=${model}&xi-api-key=${apiKey}`;
            
            console.log('[AF Custom Utility] Connecting to ElevenLabs STT WebSocket...');
            
            // Return a promise that resolves when connected or rejects on error
            return new Promise((resolve) => {
                try {
                    this.elevenLabsSTTSocket = new WebSocket(wsUrl);
                } catch (e) {
                    console.error('[AF Custom Utility] WebSocket creation failed (likely CSP block):', e);
                    resolve(false);
                    return;
                }
                
                // Set a connection timeout
                const connectionTimeout = setTimeout(() => {
                    console.warn('[AF Custom Utility] ElevenLabs STT connection timeout');
                    if (this.elevenLabsSTTSocket) {
                        this.elevenLabsSTTSocket.close();
                        this.elevenLabsSTTSocket = null;
                    }
                    resolve(false);
                }, 5000);
                
                this.elevenLabsSTTSocket.onopen = () => {
                    clearTimeout(connectionTimeout);
                    console.log('[AF Custom Utility] ElevenLabs STT WebSocket connected');
                    this.isTranscribing = true;
                    
                    // Send initial configuration
                    const config = {
                        type: 'config',
                        transcription_config: {
                            language: 'en',
                            punctuate: true,
                            format_text: true
                        }
                    };
                    this.elevenLabsSTTSocket.send(JSON.stringify(config));
                    
                    // Start sending audio
                    this.startAudioCapture();
                    resolve(true);
                };
                
                this.elevenLabsSTTSocket.onmessage = (event) => {
                    try {
                        const data = JSON.parse(event.data);
                        this.handleElevenLabsSTTMessage(data);
                        
                        // Reset silence timer on any message (audio activity detected)
                        this.resetSilenceTimer();
                    } catch (error) {
                        console.error('[AF Custom Utility] Error parsing STT message:', error);
                    }
                };
                
                this.elevenLabsSTTSocket.onerror = (error) => {
                    clearTimeout(connectionTimeout);
                    console.error('[AF Custom Utility] ElevenLabs STT WebSocket error (likely CSP block):', error);
                    this.isTranscribing = false;
                    this.elevenLabsSTTSocket = null;
                    resolve(false); // Return false so caller falls back to browser STT
                };
                
                this.elevenLabsSTTSocket.onclose = (event) => {
                    clearTimeout(connectionTimeout);
                    console.log('[AF Custom Utility] ElevenLabs STT WebSocket closed:', event.code, event.reason);
                    this.isTranscribing = false;
                    this.elevenLabsSTTSocket = null;
                };
            });
        } catch (error) {
            console.error('[AF Custom Utility] Failed to connect ElevenLabs STT:', error);
            return false;
        }
    }
    
    // Handle messages from ElevenLabs STT WebSocket
    handleElevenLabsSTTMessage(data) {
        // Log ALL messages for debugging
        console.log('[AF Custom Utility] ElevenLabs STT message:', JSON.stringify(data));
        
        // ElevenLabs Scribe API can send different message formats
        // Handle various possible structures
        
        // Check for transcript in different possible locations
        let transcript = '';
        let isFinal = false;
        
        // Format 1: { type: 'transcript', text: '...', is_final: true }
        if (data.type === 'transcript') {
            transcript = data.text || data.transcript || '';
            isFinal = data.is_final || data.isFinal || data.final || false;
        }
        // Format 2: { text: '...', is_final: true } (no type field)
        else if (data.text || data.transcript) {
            transcript = data.text || data.transcript || '';
            isFinal = data.is_final || data.isFinal || data.final || false;
        }
        // Format 3: { channel: { alternatives: [{ transcript: '...' }] } } (Google-style)
        else if (data.channel && data.channel.alternatives) {
            transcript = data.channel.alternatives[0]?.transcript || '';
            isFinal = data.is_final || data.speech_final || false;
        }
        // Format 4: { results: [{ alternatives: [{ transcript: '...' }], isFinal: true }] }
        else if (data.results && data.results.length > 0) {
            const result = data.results[0];
            transcript = result.alternatives?.[0]?.transcript || '';
            isFinal = result.isFinal || result.is_final || false;
        }
        
        // Update real-time display if we have any transcript
        if (transcript) {
            this.currentTranscriptDisplay = transcript;
            this.accumulatedTranscript = transcript; // Store for silence detection
            console.log('[AF Custom Utility] Transcript update:', transcript, 'isFinal:', isFinal);
        }
        
        // Handle final transcript - send immediately
        if (isFinal && transcript.trim()) {
            console.log('[AF Custom Utility] FINAL transcript detected:', transcript);
            
            if (!this.isProcessingMessage && transcript !== this.lastSentMessage) {
                this.currentTranscript = transcript;
                this.handleUserMessage(transcript);
                this.currentTranscriptDisplay = '';
                this.accumulatedTranscript = '';
            }
        }
        
        // Handle utterance_end or speech_final events
        if (data.type === 'utterance_end' || data.speech_final || data.type === 'final') {
            console.log('[AF Custom Utility] Utterance end detected');
            const textToSend = this.accumulatedTranscript || this.currentTranscript;
            if (textToSend && textToSend.trim() && !this.isProcessingMessage) {
                this.handleUserMessage(textToSend.trim());
                this.currentTranscript = '';
                this.currentTranscriptDisplay = '';
                this.accumulatedTranscript = '';
            }
        }
        
        // Handle errors
        if (data.type === 'error' || data.error) {
            console.error('[AF Custom Utility] ElevenLabs STT error:', data.message || data.error);
        }
    }
    
    // Start audio capture for WebSocket streaming
    async startAudioCapture() {
        try {
            // Get microphone stream (reuse existing if available)
            if (!this.microphoneStream) {
                this.microphoneStream = await navigator.mediaDevices.getUserMedia({
                    audio: {
                        sampleRate: 16000,
                        channelCount: 1,
                        echoCancellation: true,
                        noiseSuppression: true
                    }
                });
            }
            
            // Create AudioContext for processing
            const audioContext = new (window.AudioContext || window.webkitAudioContext)({
                sampleRate: 16000
            });
            
            const source = audioContext.createMediaStreamSource(this.microphoneStream);
            const processor = audioContext.createScriptProcessor(4096, 1, 1);
            
            processor.onaudioprocess = (event) => {
                if (this.elevenLabsSTTSocket && this.elevenLabsSTTSocket.readyState === WebSocket.OPEN) {
                    const inputData = event.inputBuffer.getChannelData(0);
                    
                    // Convert Float32 to Int16 PCM
                    const pcmData = new Int16Array(inputData.length);
                    for (let i = 0; i < inputData.length; i++) {
                        const s = Math.max(-1, Math.min(1, inputData[i]));
                        pcmData[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
                    }
                    
                    // Send as binary
                    this.elevenLabsSTTSocket.send(pcmData.buffer);
                }
            };
            
            source.connect(processor);
            processor.connect(audioContext.destination);
            
            // Store for cleanup
            this.sttAudioContext = audioContext;
            this.sttAudioProcessor = processor;
            this.sttAudioSource = source;
            
            console.log('[AF Custom Utility] Audio capture started for STT');
        } catch (error) {
            console.error('[AF Custom Utility] Failed to start audio capture:', error);
        }
    }
    
    // Reset silence detection timer (called when speech is detected)
    resetSilenceTimer() {
        // Clear existing timer
        if (this.silenceTimer) {
            clearTimeout(this.silenceTimer);
            this.silenceTimer = null;
        }
        
        // Only set timer in Voice mode (continuous listening)
        // Whisper mode is press-and-hold, so no silence detection needed
        if (this.interactionMode === 'voice' && this.isRecording) {
            // Start new silence timer - if no NEW speech for 1.5 seconds, process transcript
            this.silenceTimer = setTimeout(() => {
                const transcript = this.accumulatedTranscript || this.currentTranscriptDisplay || this.currentTranscript;
                console.log('[AF Custom Utility] Silence timer fired - checking transcript:', transcript);
                
                if (transcript && transcript.trim() && !this.isProcessingMessage) {
                    const textToSend = transcript.trim();
                    if (textToSend !== this.lastSentMessage) {
                        console.log('[AF Custom Utility] Silence detected - SENDING transcript:', textToSend);
                        this.handleUserMessage(textToSend);
                        this.currentTranscript = '';
                        this.currentTranscriptDisplay = '';
                        this.accumulatedTranscript = '';
                    }
                }
            }, 1500); // 1.5 second silence threshold (reduced for faster response)
        }
    }
    
    // Start silence detection when recording begins
    startSilenceDetection() {
        // Clear any existing timer
        if (this.silenceTimer) {
            clearTimeout(this.silenceTimer);
        }
        
        // Initialize accumulated transcript
        this.accumulatedTranscript = '';
        
        console.log('[AF Custom Utility] Silence detection started');
    }
    
    // Stop ElevenLabs STT
    stopElevenLabsSTT() {
        // Clear silence timer
        if (this.silenceTimer) {
            clearTimeout(this.silenceTimer);
            this.silenceTimer = null;
        }
        
        // Close WebSocket
        if (this.elevenLabsSTTSocket) {
            // Send end-of-stream message
            if (this.elevenLabsSTTSocket.readyState === WebSocket.OPEN) {
                try {
                    this.elevenLabsSTTSocket.send(JSON.stringify({ type: 'end' }));
                } catch (e) {
                    // Ignore errors on close
                }
            }
            this.elevenLabsSTTSocket.close();
            this.elevenLabsSTTSocket = null;
        }
        
        // Cleanup audio processing
        if (this.sttAudioProcessor) {
            this.sttAudioProcessor.disconnect();
            this.sttAudioProcessor = null;
        }
        if (this.sttAudioSource) {
            this.sttAudioSource.disconnect();
            this.sttAudioSource = null;
        }
        if (this.sttAudioContext && this.sttAudioContext.state !== 'closed') {
            this.sttAudioContext.close();
            this.sttAudioContext = null;
        }
        
        this.isTranscribing = false;
        
        // Process final transcript only if not already sent
        // (The new handleElevenLabsSTTMessage now sends on is_final, so this is a fallback)
        const pendingTranscript = this.accumulatedTranscript || this.currentTranscript || this.currentTranscriptDisplay;
        if (pendingTranscript && pendingTranscript.trim() && !this.isProcessingMessage) {
            const transcript = pendingTranscript.trim();
            if (transcript !== this.lastSentMessage) {
                console.log('[AF Custom Utility] Processing final transcript on stop:', transcript);
                this.handleUserMessage(transcript);
            }
        }
        
        this.currentTranscript = '';
        this.currentTranscriptDisplay = '';
        this.accumulatedTranscript = '';
    }
    
    // Save current session to history if it has messages
    saveCurrentSessionToHistory() {
        try {
            if (!this.selectedAgentId || !this.currentSessionId) return;
            if (!this.conversationMessages || this.conversationMessages.length === 0) return;
            
            // Get existing sessions
            const sessions = this.loadSessionHistory();
            
            // Find first user message for preview
            const firstUserMessage = this.conversationMessages.find(msg => msg.isUser);
            const preview = firstUserMessage ? (firstUserMessage.text.substring(0, 100) + (firstUserMessage.text.length > 100 ? '...' : '')) : 'No messages';
            
            // Create session object
            const session = {
                id: this.currentSessionId,
                timestamp: this.currentSessionId, // Use sessionId as timestamp (it's generated with Date.now())
                messages: [...this.conversationMessages],
                sessionId: this.sessionId,
                agentName: this.selectedAgentName,
                messageCount: this.conversationMessages.length,
                preview: preview,
                formattedDate: this.formatSessionDate(this.currentSessionId)
            };
            
            // Add to beginning of array (most recent first)
            sessions.unshift(session);
            
            // Keep only last 50 sessions
            if (sessions.length > 50) {
                sessions.splice(50);
            }
            
            // Save to sessionStorage
            sessionStorage.setItem(`af_utility_sessions_${this.selectedAgentId}`, JSON.stringify(sessions));
            this.sessionHistory = sessions;
            
            console.log('[AF Custom Utility] Saved session to history:', this.currentSessionId);
        } catch (error) {
            console.warn('[AF Custom Utility] Failed to save session to history:', error);
        }
    }
    
    // Load session history from sessionStorage
    loadSessionHistory() {
        try {
            if (!this.selectedAgentId) return [];
            const stored = sessionStorage.getItem(`af_utility_sessions_${this.selectedAgentId}`);
            if (stored) {
                const sessions = JSON.parse(stored);
                // Format dates for display
                sessions.forEach(session => {
                    if (!session.formattedDate) {
                        session.formattedDate = this.formatSessionDate(session.timestamp || session.id);
                    }
                });
                this.sessionHistory = sessions;
                return sessions;
            }
        } catch (error) {
            console.warn('[AF Custom Utility] Failed to load session history:', error);
        }
        return [];
    }
    
    // Format session date for display
    formatSessionDate(timestamp) {
        if (!timestamp) return 'Unknown date';
        const date = new Date(parseInt(timestamp));
        const now = new Date();
        const diffMs = now - date;
        const diffMins = Math.floor(diffMs / 60000);
        const diffHours = Math.floor(diffMs / 3600000);
        const diffDays = Math.floor(diffMs / 86400000);
        
        if (diffMins < 1) return 'Just now';
        if (diffMins < 60) return `${diffMins} minute${diffMins > 1 ? 's' : ''} ago`;
        if (diffHours < 24) return `${diffHours} hour${diffHours > 1 ? 's' : ''} ago`;
        if (diffDays < 7) return `${diffDays} day${diffDays > 1 ? 's' : ''} ago`;
        
        return date.toLocaleDateString() + ' ' + date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    
    // Start a new session (reset current conversation)
    startNewSession() {
        
        // Reset current session
        this.conversationMessages = [];
        this.sessionId = null;
        this.sequenceId = 0;
        this.currentSessionId = null;
        
        console.log('[AF Custom Utility] Started new session');
    }

    // Detect current page context from URL (fallback method)
    async detectPageContextFromURL() {
        try {
            const url = window.location.href;
            const pathname = window.location.pathname;
            
            // Method 1: Try to detect record page from URL patterns
            // Pattern 1: /lightning/r/{object}/{id}/view
            let recordPageMatch = url.match(/\/lightning\/r\/([^\/]+)\/([a-zA-Z0-9]{15,18})\//);
            if (recordPageMatch) {
                this.currentObjectApiName = recordPageMatch[1];
                this.currentRecordId = recordPageMatch[2];
                this.currentPageType = 'record';
                return;
            }
            
            // Pattern 2: /lightning/r/{object}/{id}
            recordPageMatch = url.match(/\/lightning\/r\/([^\/]+)\/([a-zA-Z0-9]{15,18})$/);
            if (recordPageMatch) {
                this.currentObjectApiName = recordPageMatch[1];
                this.currentRecordId = recordPageMatch[2];
                this.currentPageType = 'record';
                return;
            }
            
            // Method 2: Try to detect list view page
            if (pathname.includes('/lightning/o/') && pathname.includes('/list')) {
                const listViewMatch = url.match(/\/lightning\/o\/([^\/]+)\/list/);
                if (listViewMatch) {
                    this.currentObjectApiName = listViewMatch[1];
                    this.currentPageType = 'listView';
                    return;
                }
            }
            
            // Method 3: Try to get record info from Lightning runtime if available
            try {
                // Check if we're in a Lightning context with record info
                if (window.Lightning && window.Lightning.Experience && window.Lightning.Experience.RecordId) {
                    this.currentRecordId = window.Lightning.Experience.RecordId;
                    if (window.Lightning.Experience.ObjectApiName) {
                        this.currentObjectApiName = window.Lightning.Experience.ObjectApiName;
                    }
                    this.currentPageType = 'record';
                    return;
                }
            } catch (e) {
                // Lightning runtime not available, continue with URL parsing
            }
            
            // Method 4: Check for app/home pages
            if (pathname.includes('/lightning/page/home') || pathname === '/lightning/page/home' || 
                pathname.includes('/lightning/app/') && !pathname.includes('/r/') && !pathname.includes('/o/')) {
                this.currentPageType = 'home';
                return;
            }
            
            // Default fallback
            this.currentPageType = 'home';
            
        } catch (error) {
            console.error('Error detecting page context:', error);
            // Default to home on any error
            this.currentPageType = 'home';
            this.currentRecordId = null;
            this.currentObjectApiName = null;
        }
    }

    // Initialize Web Speech API (fallback)
    initializeSpeechRecognition() {
        if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
            const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
            this.recognition = new SpeechRecognition();
            this.recognition.continuous = true;
            this.recognition.interimResults = true;
            this.recognition.lang = 'en-US';
            
            this.recognition.onresult = (event) => {
                let interimTranscript = '';
                let finalTranscript = '';
                
                for (let i = event.resultIndex; i < event.results.length; i++) {
                    const transcript = event.results[i][0].transcript;
                    if (event.results[i].isFinal) {
                        finalTranscript += transcript + ' ';
                    } else {
                        interimTranscript += transcript;
                    }
                }
                
                // Only process final transcript if it's new and not already being processed
                if (finalTranscript && !this.isProcessingMessage) {
                    const finalText = finalTranscript.trim();
                    // Only send if it's different from the last sent message
                    if (finalText && finalText !== this.lastSentMessage) {
                        this.currentTranscript = finalText;
                        this.handleUserMessage(this.currentTranscript);
                    }
                }
            };
            
            this.recognition.onerror = (event) => {
                console.error('Speech recognition error:', event.error);
                if (event.error === 'no-speech') {
                    // Not an error, just no speech detected
                    return;
                }
                this.showError('Speech recognition error', event.error);
                this.isRecording = false;
            };
            
            this.recognition.onend = () => {
                // Only restart if still supposed to be recording and not press-and-hold
                if (this.isRecording && !this.pressHoldActive) {
                    try {
                        this.recognition.start();
                    } catch (e) {
                        console.error('Error restarting recognition:', e);
                        this.isRecording = false;
                    }
                }
            };
        } else {
            console.warn('Speech Recognition API not supported');
        }
    }

    // Initialize Speech Synthesis
    initializeSpeechSynthesis() {
        if ('speechSynthesis' in window) {
            this.speechSynthesis = window.speechSynthesis;
            
            // Per MDN: Voices are loaded asynchronously, so set up listener early
            // https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesis/getVoices
            if ('onvoiceschanged' in this.speechSynthesis) {
                // Pre-load voices when they become available
                this.speechSynthesis.onvoiceschanged = () => {
                    const voices = this.speechSynthesis.getVoices();
                    if (voices && voices.length > 0) {
                        console.log('[AF Custom Utility] Voices loaded:', voices.length, 'available');
                    }
                };
            }
        }
    }

    // Initialize Audio Visualization (connects microphone to analyser for waveform)
    async initializeAudioVisualization() {
        try {
            // Create AudioContext if not exists
            if (!this.audioContext) {
                this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
            }
            
            // Resume context if suspended (browsers require user interaction)
            if (this.audioContext.state === 'suspended') {
                await this.audioContext.resume();
            }
            
            // Get microphone stream
            this.microphoneStream = await navigator.mediaDevices.getUserMedia({ 
                audio: {
                    echoCancellation: true,
                    noiseSuppression: true,
                    autoGainControl: true
                }
            });
            
            // Create analyser node
            this.analyserNode = this.audioContext.createAnalyser();
            this.analyserNode.fftSize = 256; // Gives us 128 frequency bins
            this.analyserNode.smoothingTimeConstant = 0.7; // Smooth out the visualization
            
            // Connect microphone to analyser
            const source = this.audioContext.createMediaStreamSource(this.microphoneStream);
            source.connect(this.analyserNode);
            
            // Start visualization loop
            this.startVisualizationLoop();
            
            console.log('[AF Custom Utility] Audio visualization initialized');
            return true;
        } catch (error) {
            console.warn('[AF Custom Utility] Could not initialize audio visualization:', error);
            return false;
        }
    }
    
    // Start the visualization animation loop
    startVisualizationLoop() {
        if (!this.analyserNode) return;
        
        const dataArray = new Uint8Array(this.analyserNode.frequencyBinCount);
        
        // Mark waveform containers as active
        const waveformContainers = this.template.querySelectorAll('.waveform-container');
        waveformContainers.forEach(container => container.classList.add('audio-active'));
        
        const updateVisualization = () => {
            if (!this.isRecording || !this.analyserNode) {
                this.stopVisualizationLoop();
                return;
            }
            
            // Get frequency data
            this.analyserNode.getByteFrequencyData(dataArray);
            
            // Get all waveform bars
            const bars = this.template.querySelectorAll('.waveform-bar');
            if (bars.length === 0) {
                this.visualizationAnimationId = requestAnimationFrame(updateVisualization);
                return;
            }
            
            // Map frequency bands to 8 bars
            // Use lower frequencies (more responsive to voice)
            const barCount = 8;
            const binWidth = Math.floor(dataArray.length / barCount / 2); // Focus on lower half of spectrum
            
            bars.forEach((bar, index) => {
                // Calculate average of frequency bins for this bar
                let sum = 0;
                const startBin = index * binWidth;
                for (let i = 0; i < binWidth; i++) {
                    sum += dataArray[startBin + i];
                }
                const average = sum / binWidth;
                
                // Convert to height (4px min, 32px max)
                const minHeight = 4;
                const maxHeight = 32;
                const normalizedValue = average / 255;
                const height = minHeight + (normalizedValue * (maxHeight - minHeight));
                
                // Apply height
                bar.style.setProperty('--bar-height', `${height}px`);
                bar.style.height = `${height}px`;
            });
            
            this.visualizationAnimationId = requestAnimationFrame(updateVisualization);
        };
        
        this.visualizationAnimationId = requestAnimationFrame(updateVisualization);
    }
    
    // Stop the visualization loop
    stopVisualizationLoop() {
        if (this.visualizationAnimationId) {
            cancelAnimationFrame(this.visualizationAnimationId);
            this.visualizationAnimationId = null;
        }
        
        // Remove active class from waveform containers
        const waveformContainers = this.template.querySelectorAll('.waveform-container');
        waveformContainers.forEach(container => container.classList.remove('audio-active'));
        
        // Reset bar heights
        const bars = this.template.querySelectorAll('.waveform-bar');
        bars.forEach(bar => {
            bar.style.removeProperty('--bar-height');
            bar.style.removeProperty('height');
        });
    }
    
    // Cleanup audio visualization resources
    cleanupAudioVisualization() {
        this.stopVisualizationLoop();
        
        if (this.microphoneStream) {
            this.microphoneStream.getTracks().forEach(track => track.stop());
            this.microphoneStream = null;
        }
        
        if (this.audioContext && this.audioContext.state !== 'closed') {
            // Don't close the context - just disconnect
            // Closing can cause issues if we need to restart
        }
        
        this.analyserNode = null;
    }

    // Handle Open/Close
    async handleOpenModal() {
        this.isModalOpen = true;
        this.errorMessage = '';
        
        // Start fresh session (no auto-restore)
        this.startNewSession();
        
        
        // Update utility bar indicator (will remove highlight when modal opens)
        this.updateVoiceModeIndicator();
    }

    async handleCloseModal() {
        if (this.isRecording) {
            this.stopRecording();
        }
        if (this.sessionId) {
            await this.endSession();
        }
        this.isModalOpen = false;
        
        // Update utility bar indicator (will show highlight if voice mode is still active)
        this.updateVoiceModeIndicator();
    }
    
    // Highlight utility when response arrives (if minimized)
    async highlightUtility() {
        if (this.utilityBarApi && !this.isModalOpen) {
            try {
                await this.utilityBarApi.setHighlighted({ highlighted: true });
            } catch (error) {
                console.warn('[AF Custom Utility] Could not highlight utility:', error);
            }
        }
    }
    
    // Update utility bar visual indicator for voice mode
    // Shows highlighted state when voice mode is active and panel is minimized/closed
    updateVoiceModeIndicator() {
        const shouldHighlight = (this.interactionMode === 'voice' || this.interactionMode === 'whisper') && 
                                (this.isRecording || this.sessionId) && 
                                !this.isModalOpen;
        
        if (shouldHighlight) {
            // Start continuous highlighting to show voice mode is active
            if (!this.voiceModeIndicatorInterval && this.utilityBarApi) {
                // Highlight immediately
                this.highlightUtility();
                
                // Keep highlighting every 2 seconds to maintain visibility
                this.voiceModeIndicatorInterval = setInterval(() => {
                    if (this.utilityBarApi && !this.isModalOpen) {
                        this.highlightUtility();
                    }
                }, 2000);
                
                console.log('[AF Custom Utility] Voice mode indicator activated - utility will stay highlighted');
            }
        } else {
            // Stop highlighting when voice mode is inactive or modal is open
            if (this.voiceModeIndicatorInterval) {
                clearInterval(this.voiceModeIndicatorInterval);
                this.voiceModeIndicatorInterval = null;
                
                // Remove highlight
                if (this.utilityBarApi) {
                    try {
                        this.utilityBarApi.setHighlighted({ highlighted: false });
                    } catch (error) {
                        console.warn('[AF Custom Utility] Could not remove highlight:', error);
                    }
                }
                
                console.log('[AF Custom Utility] Voice mode indicator deactivated');
            }
        }
    }
    
    // Open utility programmatically
    async openUtility() {
        if (this.utilityBarApi && !this.isModalOpen) {
            try {
                await this.utilityBarApi.openUtility();
            } catch (error) {
                console.warn('[AF Custom Utility] Could not open utility:', error);
            }
        }
    }

    // Handle Agent Selection from Card Click
    async handleAgentCardClick(event) {
        const agentId = event.currentTarget.dataset.agentId;
        if (!agentId) return;
        
        await this.selectAgent(agentId);
    }
    
    // Handle Agent Selection (from combobox - kept for backward compatibility)
    async handleAgentChange(event) {
        const agentId = event.detail.value;
        if (!agentId) {
            await this.deselectAgent();
            return;
        }
        
        await this.selectAgent(agentId);
    }
    
    // Select Agent (common method for both card and combobox selection)
    async selectAgent(agentId) {
        // Store agent name for display
        const agent = this.agentMap[agentId];
        this.selectedAgentName = agent ? agent.name : 'Agent';
        
        // Clear old conversation history from sessionStorage
        if (this.selectedAgentId && this.selectedAgentId !== agentId) {
            sessionStorage.removeItem(`af_utility_conversation_${this.selectedAgentId}`);
        }
        
        this.selectedAgentId = agentId;
        this.lastUsedAgentId = agentId; // Store for session
        
        // End previous session if exists
        if (this.sessionId) {
            await this.endSession();
        }
        
        // Start fresh session when selecting agent
        this.startNewSession();
        
        if (agentId) {
            // Build agent API name directly from agentMap (no Apex call needed)
            const agentData = this.agentMap[agentId];
            const agentVersion = agentData?.version || '1.0.0';
            // Build agent API name in format: AgentName@version
            // The agentId is the DeveloperName from BotDefinition
            this.cachedAgentApiName = `${agentId}@${agentVersion}`;
            console.log('[AF Custom Utility] Agent selected - ready for conversation:', this.cachedAgentApiName);
            
            // Reset sequence for new session
            this.sequenceId = 0;
            
            // PRE-WARM SESSION: Start session creation in background for faster first message
            // This is inspired by the iOS app which creates session on "Begin" button tap
            // We do it automatically on agent selection so the session is ready when user speaks
            this._preWarmSession(agentId);
        }
    }
    
    // Pre-warm session in background (non-blocking)
    // This makes the first message faster by having the session ready
    _preWarmSession(agentId) {
        if (this._sessionPreWarming) {
            console.log('[AF Custom Utility] Session pre-warm already in progress');
            return;
        }
        
        this._sessionPreWarming = true;
        console.log('[AF Custom Utility] Pre-warming session for agent:', agentId);
        
        // Start session creation in background - don't await, don't block UI
        this.startSession(agentId)
            .then(() => {
                console.log('[AF Custom Utility] Session pre-warmed successfully');
            })
            .catch(err => {
                console.warn('[AF Custom Utility] Session pre-warm failed (will retry on first message):', err);
            })
            .finally(() => {
                this._sessionPreWarming = false;
            });
    }
    
    // Deselect Agent
    async deselectAgent() {
        this.selectedAgentId = '';
        this.selectedAgentName = '';
        if (this.sessionId) {
            await this.endSession();
        }
        this.conversationMessages = [];
    }
    
    // Handle Change Agent (show agent selector)
    handleChangeAgent() {
        // Clear current selection to show agent picker
        this.deselectAgent();
    }

    // Start Agent Session
    async startSession(agentId) {
        if (!agentId) return;
        
        try {
            this.isAgentResponding = true;
            this.errorMessage = '';
            
            // Reset message tracking for new session
            this.lastSentMessage = '';
            this.isProcessingMessage = false;
            
            // Get agent metadata for version
            const agent = this.agentMap[agentId];
            this.selectedAgentName = agent ? agent.name : 'Agent';
            const agentVersion = agent?.version || '1.0.0';
            
            // Get page context (fail silently if it fails)
            let context = null;
            try {
                context = await getContextForAgent({
                    recordId: this.currentRecordId,
                    objectApiName: this.currentObjectApiName,
                    pageType: this.currentPageType
                });
            } catch (contextError) {
                console.warn('[AF Custom Utility] Context fetch failed, continuing without context:', contextError);
            }
            
            const session = await startAgentSession({ 
                agentId: agentId,
                bypassUser: false,
                recordId: this.currentRecordId,
                objectApiName: this.currentObjectApiName,
                pageType: this.currentPageType,
                agentVersion: agentVersion  // Pass version
            });
            
            // For Invocable Actions, we don't actually start a session server-side
            // Instead, the session will be created by the Invocable Action on the first message
            // Just mark that we're ready to start a conversation
            this.sequenceId = 0;
            // Cache agent API name for subsequent calls
            if (session && session.agentApiName) {
                this.cachedAgentApiName = session.agentApiName;
            }
            // Don't set sessionId here - it will be created by the Invocable Action on first message
            // this.sessionId will be null initially, which tells the action to create a new session
            // Removed "Ready to chat" message - not needed, user can start typing immediately
        } catch (error) {
            console.error('[AF Custom Utility] Error starting session:', error);
            this.showError('Failed to start session', error.body?.message || error.message);
        } finally {
            this.isAgentResponding = false;
        }
    }

    // Toggle Recording (combined mute/record functionality)
    async handleToggleRecording() {
        if (!this.selectedAgentId) {
            this.showError('Please select an agent first');
            return;
        }

        if (!this.sessionId) {
            await this.startSession(this.selectedAgentId);
        }

        if (this.isRecording) {
            this.stopRecording();
        } else {
            // Unmute if muted, then start recording
            // Mode handles recording state
            await this.startRecording();
        }
    }

    // Press and Hold - Start (Whisper Mode)
    async handlePressHoldStart(event) {
        event.preventDefault();
        event.stopPropagation();
        
        if (!this.selectedAgentId) {
            this.showError('Please select an agent first');
            return;
        }
        
        // Start recording IMMEDIATELY for instant feedback
        this.pressHoldActive = true;
        
        // Start recording and session in parallel for responsiveness
        const recordingPromise = this.startRecording();
        
        // Start session in background if needed (don't block recording)
        // Skip if session exists, or if already starting/pre-warming
        if (!this.sessionId && !this._sessionStarting && !this._sessionPreWarming) {
            this._sessionStarting = true;
            this.startSession(this.selectedAgentId)
                .catch(err => console.error('[AF Custom Utility] Session start error:', err))
                .finally(() => { this._sessionStarting = false; });
        }
        
        await recordingPromise;
    }

    // Press and Hold - Stop (Whisper Mode)
    handlePressHoldStop(event) {
        if (event) {
            event.preventDefault();
            event.stopPropagation();
        }
        this.pressHoldActive = false;
        this.stopRecording();
    }

    // Start Recording
    async startRecording() {
        // Don't start if not in a voice mode
        if (this.interactionMode !== 'voice' && this.interactionMode !== 'whisper') {
            return;
        }
        
        // Need an agent selected (session will be created on first message)
        if (!this.selectedAgentId) {
            console.log('[AF Custom Utility] Cannot start recording - no agent selected');
            return;
        }
        
        // CRITICAL: Don't start recording if audio is currently playing (prevents feedback loop)
        if (this.isAudioPlaying) {
            console.log('[AF Custom Utility] Cannot start recording - agent audio is playing');
            return;
        }
        
        // Don't start if muted (voice mode only)
        if (this.interactionMode === 'voice' && this.isMuted) {
            return;
        }
        
        try {
            // Request microphone permission
            if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
                try {
                    await navigator.mediaDevices.getUserMedia({ audio: true });
                } catch (err) {
                    this.showError('Microphone permission denied', 'Please allow microphone access to use voice features');
                    return;
                }
            }

            // Try ElevenLabs WebSocket STT first (if enabled and configured)
            if (this.useElevenLabsSTT && this.elevenLabsConfigured) {
                console.log('[AF Custom Utility] Using ElevenLabs WebSocket STT');
                const connected = await this.connectElevenLabsSTTWebSocket();
                if (connected) {
                    this.isRecording = true;
                    this.errorMessage = '';
                    
                    // Start silence detection for Voice Mode
                    this.startSilenceDetection();
                    
                    // Initialize audio visualization for waveform
                    await this.initializeAudioVisualization();
                    
                    // Update utility bar indicator when recording starts
                    this.updateVoiceModeIndicator();
                    return;
                }
                // Fall through to browser STT if ElevenLabs fails
                console.warn('[AF Custom Utility] ElevenLabs STT failed, falling back to browser');
            }
            
            // Use browser Web Speech API
            if (this.recognition) {
                console.log('[AF Custom Utility] Using browser Web Speech API');
                this.recognition.start();
                this.isRecording = true;
                this.errorMessage = '';
                
                // Initialize audio visualization for waveform
                await this.initializeAudioVisualization();
                
                // Update utility bar indicator when recording starts
                this.updateVoiceModeIndicator();
            } else {
                this.showError('Speech recognition not available');
            }
        } catch (error) {
            console.error('Error starting recording:', error);
            // Fallback to Web Speech API
            if (this.recognition) {
                try {
                    this.recognition.start();
                    this.isRecording = true;
                    
                    // Initialize audio visualization for waveform
                    await this.initializeAudioVisualization();
                    
                    // Update utility bar indicator when recording starts
                    this.updateVoiceModeIndicator();
                } catch (e) {
                    this.showError('Failed to start recording', e.message);
                }
            }
        }
    }

    // Connect to Speech Foundations WebSocket
    async connectSpeechFoundationsWebSocket() {
        // TODO: Implement WebSocket connection to Speech Foundations
        // For now, fallback to Web Speech API
        if (this.recognition) {
            try {
                this.recognition.start();
                this.isRecording = true;
            } catch (e) {
                this.showError('Failed to start recording', e.message);
            }
        }
    }

    // Stop Recording
    stopRecording() {
        // Stop ElevenLabs STT if active
        if (this.elevenLabsSTTSocket) {
            this.stopElevenLabsSTT();
        }
        
        // Stop browser speech recognition
        if (this.recognition) {
            this.recognition.stop();
        }
        if (this.websocketConnection) {
            this.websocketConnection.close();
            this.websocketConnection = null;
        }
        this.isRecording = false;
        
        // Stop audio visualization
        this.cleanupAudioVisualization();
        
        // Update utility bar indicator when recording stops
        this.updateVoiceModeIndicator();
        
        // Process any pending transcript (for browser STT)
        if (this.currentTranscript && !this.pressHoldActive && !this.elevenLabsSTTSocket) {
            this.handleUserMessage(this.currentTranscript);
            this.currentTranscript = '';
        }
        
        // Clear transcript display
        this.currentTranscriptDisplay = '';
    }

    // Trigger initial agent greeting by sending an initial message
    async triggerInitialAgentGreeting() {
        if (!this.selectedAgentId) {
            console.warn('[AF Custom Utility] Cannot trigger greeting - no agent selected');
            return;
        }
        
        try {
            console.log('[AF Custom Utility] Triggering initial agent greeting...');
            
            // Send a minimal greeting message that will trigger the agent's initial response
            // Using "Hello" as a simple greeting that most agents will respond to with their intro
            // This creates the session and gets the agent's initial greeting message
            const greetingTrigger = 'Hello';
            
            // Use handleUserMessage but mark it as a system-initiated greeting
            // This ensures session is created and agent responds, but won't show user message bubble
            await this.handleUserMessage(greetingTrigger, true);
            
            console.log('[AF Custom Utility] Initial greeting trigger sent successfully');
            
        } catch (error) {
            console.error('[AF Custom Utility] Error triggering initial greeting:', error);
            // Don't show error to user - this is automatic and should fail silently
            // If it fails, user can still start typing
        }
    }
    
    // Handle User Message
    async handleUserMessage(text, isSystemInitiated = false) {
        // Allow empty text only for system-initiated greeting triggers
        if (!isSystemInitiated && (!text || !text.trim())) return;
        
        
        // Create new session on first message if not already created
        if (!this.currentSessionId) {
            this.currentSessionId = Date.now().toString();
            console.log('[AF Custom Utility] Created new session:', this.currentSessionId);
        }
        
        // Prevent duplicate processing
        if (this.isProcessingMessage || text === this.lastSentMessage) {
            console.log('[AF Custom Utility] Skipping duplicate message:', text);
            return;
        }
        
        // Mark as processing
        this.isProcessingMessage = true;
        this.lastSentMessage = text;
        this.lastUserMessage = text; // Track for voice optimization context

        console.log('[AF Custom Utility] Starting message handling:', 
            'text=' + (text ? text.substring(0, 50) : 'null') +
            ', sessionId=' + this.sessionId +
            ', agentId=' + this.selectedAgentId +
            ', cachedAgentApiName=' + this.cachedAgentApiName +
            ', sequenceId=' + this.sequenceId
        );

        // Add user message to conversation IMMEDIATELY (skip for system greeting triggers)
        // For greeting triggers, we don't want to show an empty user message bubble
        if (!isSystemInitiated) {
            this.addUserMessage(text);
        } else {
            console.log('[AF Custom Utility] System-initiated greeting trigger - skipping user message display');
        }
        this.stopRecording();
        
        // Show "thinking" indicator IMMEDIATELY (optimistic UI)
        this.isAgentResponding = true;
        this.errorMessage = '';
        if (!isSystemInitiated) {
            this.sequenceId++;
        }
        
        // Add typing indicator immediately
        this.addTypingIndicator();
        console.log('[AF Custom Utility] Typing indicator added' + (isSystemInitiated ? ' (greeting trigger)' : ''));

        // Set a timeout to detect hanging calls
        const timeoutId = setTimeout(() => {
            console.error('[AF Custom Utility] TIMEOUT: Agent call took longer than 60 seconds' + (isSystemInitiated ? ' (greeting trigger)' : ''));
            this.removeTypingIndicator();
            this.showError('Request timeout', 'The agent response is taking too long. Please check Debug Logs for details.');
            this.isAgentResponding = false;
            this.isProcessingMessage = false;
        }, 60000); // 60 second timeout

        // Validate selectedAgentId (required)
        // Note: sessionId is allowed to be null on first message - the action will create it
        if (!this.selectedAgentId) {
            console.error('[AF Custom Utility] ERROR: No selectedAgentId - cannot send message');
            clearTimeout(timeoutId);
            this.removeTypingIndicator();
            this.showError('No agent selected', 'Please select an agent first');
            this.isAgentResponding = false;
            this.isProcessingMessage = false;
            return;
        }
        
        // Fetch context and send message in parallel for speed
        try {
            console.log('[AF Custom Utility] Starting parallel operations (context + agent call)');
            console.log('[AF Custom Utility] Call parameters:', {
                sessionId: this.sessionId,
                message: text.substring(0, 50),
                sequenceId: this.sequenceId,
                agentId: this.selectedAgentId,
                agentApiName: this.cachedAgentApiName,
                recordId: this.currentRecordId,
                objectApiName: this.currentObjectApiName,
                pageType: this.currentPageType
            });
            
            // OPTIMIZATION: Skip context fetch for now to improve performance
            // Context can be added back if needed, but it adds latency
            const contextPromise = Promise.resolve(null);
            
            // If we need context, we can fetch it in parallel (but it won't block the agent call)
            // const contextPromise = getContextForAgent({
            //     recordId: this.currentRecordId,
            //     objectApiName: this.currentObjectApiName,
            //     pageType: this.currentPageType
            // }).catch((error) => {
            //     console.warn('[AF Custom Utility] Context fetch failed, continuing without context:', error);
            //     return null;
            // });
            
            console.log('[AF Custom Utility] About to call sendAgentMessage Apex method...');
            const startTime = performance.now();
            
            // Construct payload object - ensure all properties exist and are properly structured
            // Note: Apex expects the exact structure matching MessagePayload and ContextPayload classes
            const payload = {
                userMessage: String(text || ''),
                sessionId: this.sessionId ? String(this.sessionId) : null,
                sequenceId: this.sequenceId != null ? Number(this.sequenceId) : 0,
                agentId: String(this.selectedAgentId || ''),
                agentApiName: this.cachedAgentApiName ? String(this.cachedAgentApiName) : null,
                context: {
                    recordId: this.currentRecordId ? String(this.currentRecordId) : null,
                    objectApiName: this.currentObjectApiName ? String(this.currentObjectApiName) : null,
                    pageType: String(this.currentPageType || 'home')
                }
            };
            
            console.log('[AF Custom Utility] Payload constructed:', JSON.stringify(payload, null, 2));
            console.log('[AF Custom Utility] Payload type check:', typeof payload, 'has userMessage:', !!payload.userMessage, 'has context:', !!payload.context);
            
            // Serialize to JSON string for reliable deserialization in Apex
            const payloadJson = JSON.stringify(payload);
            console.log('[AF Custom Utility] Sending payload as JSON string, length:', payloadJson.length);
            
            const agentCallPromise = sendAgentMessage({ payloadJson }).catch((error) => {
                // Properly serialize error for logging
                const errorDetails = {
                    message: error?.message || 'Unknown error',
                    body: error?.body ? (typeof error.body === 'object' ? JSON.stringify(error.body) : error.body) : null,
                    stack: error?.stack || 'No stack trace',
                    statusCode: error?.statusCode || error?.status || 'N/A',
                    statusText: error?.statusText || 'N/A',
                    name: error?.name || 'Error'
                };
                
                console.error('[AF Custom Utility] Agent call failed:', errorDetails);
                console.error('[AF Custom Utility] Full error object:', JSON.stringify(errorDetails, null, 2));
                
                // Also try to extract Apex error details
                if (error?.body?.message) {
                    console.error('[AF Custom Utility] Apex error message:', error.body.message);
                }
                if (error?.body?.exceptionType) {
                    console.error('[AF Custom Utility] Exception type:', error.body.exceptionType);
                }
                
                throw error;
            });
            
            console.log('[AF Custom Utility] sendAgentMessage promise created, waiting for response...');
            
            console.log('[AF Custom Utility] Waiting for Promise.all to resolve...');
            const [context, response] = await Promise.all([contextPromise, agentCallPromise]);
            const endTime = performance.now();
            console.log('[AF Custom Utility] Promise.all resolved in', (endTime - startTime).toFixed(0), 'ms');
            console.log('[AF Custom Utility] Context result:', context ? 'received' : 'null');
            if (response) {
                console.log('[AF Custom Utility] Response result: hasMessages=' + !!response.messages +
                    ', messageCount=' + (response.messages?.length || 0) +
                    ', firstMessageType=' + (response.messages?.[0]?.type || 'none') +
                    ', firstMessageText=' + (response.messages?.[0]?.text?.substring(0, 100) || 'none'));
            } else {
                console.log('[AF Custom Utility] Response result: null');
            }

            // Clear timeout since we got a response
            clearTimeout(timeoutId);

            // Remove typing indicator
            this.removeTypingIndicator();
            console.log('[AF Custom Utility] Typing indicator removed');

                // Update sessionId if the action returned a new one (for first message)
                if (response && response.sessionId && response.sessionId !== this.sessionId) {
                    console.log('[AF Custom Utility] Updating sessionId from action response: ' + response.sessionId);
                    this.sessionId = response.sessionId;
                    
                    // Update utility bar indicator now that session is established
                    this.updateVoiceModeIndicator();
                }
                
                if (response && response.messages) {
                    let fullResponseText = '';
                    response.messages.forEach(msg => {
                        if (msg.type === 'TextChunk' || msg.type === 'Inform') {
                            let text = msg.content || msg.text || '';
                            
                            // Try to parse JSON if the text looks like JSON
                            if (text && text.trim().startsWith('{') && text.trim().endsWith('}')) {
                                try {
                                    const parsed = JSON.parse(text);
                                    // Extract value from structured response like {"type":"Text","value":"..."}
                                    if (parsed && parsed.value) {
                                        text = parsed.value;
                                    } else if (parsed && parsed.text) {
                                        text = parsed.text;
                                    } else if (parsed && parsed.message) {
                                        text = parsed.message;
                                    }
                                    // If parsing succeeded but no value found, use original text
                                } catch (e) {
                                    // Not valid JSON, use text as-is
                                    console.log('[AF Custom Utility] Response text is not JSON, using as-is');
                                }
                            }
                            
                            if (text) {
                                fullResponseText += text;
                            }
                        }
                    });
                
                console.log('[AF Custom Utility] Extracted response text length:', fullResponseText.length);
                
                // Add response with typing animation effect (faster for better UX)
                if (fullResponseText) {
                    console.log('[AF Custom Utility] Starting text animation');
                    // Generate message ID for tracking
                    const messageId = 'agent-' + Date.now();
                    
                    // Skip animation for very short messages, faster animation for longer ones
                    // Show text immediately - no slow animation
                    // This ensures the user can read along as the agent speaks
                    this.addAgentMessage(fullResponseText);
                    console.log('[AF Custom Utility] Agent message added to conversation');
                    
                    // Speak agent response if in voice mode and TTS enabled
                    // Start speaking immediately after text is shown
                    if (this.interactionMode === 'voice' && this.ttsEnabled) {
                        this.speakText(fullResponseText);
                    }
                    
                    // Highlight utility if minimized when agent responds
                    await this.highlightUtility();
                    
                    // Auto-navigate to detected record if enabled
                    this.autoNavigateIfEnabled(messageId, fullResponseText);
                } else {
                    console.warn('[AF Custom Utility] No response text extracted from messages');
                    this.showError('Empty response', 'Agent returned no text response. Check Debug Logs for details.');
                }
            } else {
                console.warn('[AF Custom Utility] No messages in response:', response);
                this.showError('Invalid response', 'Agent returned an invalid response format. Check Debug Logs for details.');
            }
            
            // Note: Recording will be restarted by speakText() after audio completes
            // Don't restart here to prevent interference with audio playback
        } catch (error) {
            clearTimeout(timeoutId);
            
            // Properly serialize error for logging
            const errorDetails = {
                message: error?.message || 'Unknown error',
                body: error?.body ? (typeof error.body === 'object' ? JSON.stringify(error.body) : error.body) : null,
                stack: error?.stack || 'No stack trace',
                statusCode: error?.statusCode || error?.status || 'N/A',
                statusText: error?.statusText || 'N/A',
                name: error?.name || 'Error'
            };
            
            console.error('[AF Custom Utility] Error in handleUserMessage:', JSON.stringify(errorDetails, null, 2));
            
            // Extract meaningful error message
            let errorMsg = 'Unknown error occurred';
            if (error?.body?.message) {
                errorMsg = error.body.message;
            } else if (error?.body?.exceptionMessage) {
                errorMsg = error.body.exceptionMessage;
            } else if (error?.message) {
                errorMsg = error.message;
            } else if (typeof error === 'string') {
                errorMsg = error;
            }
            
            console.error('[AF Custom Utility] Displayed error message:', errorMsg);
            
            this.removeTypingIndicator();
            this.showError('Failed to send message', errorMsg);
        } finally {
            this.isAgentResponding = false;
            this.isProcessingMessage = false; // Reset processing flag
            console.log('[AF Custom Utility] Message handling complete');
        }
    }

    // Add message to conversation
    addUserMessage(text) {
        this.conversationMessages.push({
            id: Date.now() + Math.random(),
            text: text,
            isUser: true,
            cssClass: 'slds-m-bottom_small user-message'
        });
        this.scrollToBottom();
    }

    addAgentMessage(text) {
        // Check if last message is from agent and append to it
        if (this.conversationMessages.length > 0 && 
            !this.conversationMessages[this.conversationMessages.length - 1].isUser) {
            // Append to existing agent message
            this.conversationMessages[this.conversationMessages.length - 1].text += text;
        } else {
            // Create new agent message
            this.conversationMessages.push({
                id: Date.now() + Math.random(),
                text: text,
                isUser: false,
                cssClass: 'slds-m-bottom_small agent-message'
            });
        }
        this.scrollToBottom();
    }

    addSystemMessage(text) {
        this.conversationMessages.push({
            id: Date.now() + Math.random(),
            text: text,
            isUser: false,
            cssClass: 'slds-m-bottom_x-small system-message slds-text-color_weak'
        });
        this.scrollToBottom();
    }

    // Add typing indicator
    addTypingIndicator() {
        // Remove any existing typing indicator first
        this.removeTypingIndicator();
        
        this.conversationMessages.push({
            id: 'typing-indicator-' + Date.now(),
            isTyping: true,
            isUser: false,
            cssClass: 'slds-m-bottom_small agent-message'
        });
        this.scrollToBottom();
    }

    // Remove typing indicator
    removeTypingIndicator() {
        this.conversationMessages = this.conversationMessages.filter(
            msg => !msg.isTyping
        );
    }

    // Add agent message with animation (word-by-word reveal)
    async addAgentMessageWithAnimation(text) {
        // Remove typing indicator first
        this.removeTypingIndicator();
        
        // Create message object
        const messageId = Date.now() + Math.random();
        const words = text.split(' ');
        let currentText = '';
        
        // Add message with empty text initially
        this.conversationMessages.push({
            id: messageId,
            text: '',
            isUser: false,
            cssClass: 'slds-m-bottom_small agent-message'
        });
        
        // Faster animation: chunk words together for better performance
        const chunkSize = Math.max(1, Math.floor(words.length / 20)); // Show ~20 chunks for smooth animation
        let wordIndex = 0;
        
        while (wordIndex < words.length) {
            // Add a chunk of words at once
            const chunk = words.slice(wordIndex, wordIndex + chunkSize);
            currentText += (wordIndex > 0 ? ' ' : '') + chunk.join(' ');
            
            // Update the message text
            const messageIndex = this.conversationMessages.findIndex(msg => msg.id === messageId);
            if (messageIndex !== -1) {
                this.conversationMessages[messageIndex].text = currentText;
            }
            
            // Scroll to bottom during animation (less frequently for performance)
            if (wordIndex % (chunkSize * 3) === 0) {
                this.scrollToBottom();
            }
            
            wordIndex += chunkSize;
            
            // Faster delay: 15ms instead of 30ms per chunk
            await new Promise(resolve => setTimeout(resolve, 15));
        }
        
        // Final scroll - ensure newest message is at top after animation completes
        await new Promise(resolve => setTimeout(resolve, 50)); // Wait for final DOM update
        this.scrollToBottom();
    }

    // Scroll conversation to show newest message at the top of the viewing panel
    scrollToBottom() {
        // Use setTimeout to ensure DOM has updated
        setTimeout(() => {
            const conversationEl = this.template.querySelector('.af-utility-conversation');
            if (conversationEl && this.conversationMessages.length > 0) {
                // Find the last message element (most recent)
                const messageElements = conversationEl.querySelectorAll('article[role="article"]');
                if (messageElements.length > 0) {
                    const lastMessage = messageElements[messageElements.length - 1];
                    // Scroll the last message to the top of the conversation view
                    lastMessage.scrollIntoView({
                        behavior: 'smooth',
                        block: 'start',
                        inline: 'nearest'
                    });
                } else {
                    // Fallback: scroll to bottom if message elements not found yet
                    conversationEl.scrollTo({
                        top: conversationEl.scrollHeight,
                        behavior: 'smooth'
                    });
                }
            }
        }, 50); // Small delay to ensure DOM updates
    }

    // Build conversation context string for voice optimization
    buildConversationContext() {
        // Get the last 10 messages (5 exchanges)
        const recentMessages = this.conversationMessages.slice(-10);
        if (recentMessages.length === 0) return null;
        
        const contextLines = recentMessages.map(msg => {
            const sender = msg.isUser ? 'User' : 'Agent';
            const content = msg.content || '';
            // Truncate very long messages in context
            const truncatedContent = content.length > 200 ? content.substring(0, 200) + '...' : content;
            return `${sender}: ${truncatedContent}`;
        }).join('\n');
        
        return contextLines;
    }
    
    // Speak text using Speech Foundations API (ElevenLabs) or fallback to Web Speech API
    async speakText(text, userMessage = null) {
        if (!this.ttsEnabled || !text) return;
        
        // CRITICAL: Stop recording BEFORE starting audio playback to prevent echo/feedback loop
        if (this.isRecording) {
            console.log('[AF Custom Utility] Stopping recording before agent speaks');
            this.stopRecording();
            // Give it a moment to fully stop
            await new Promise(resolve => setTimeout(resolve, 100));
        }
        
        // Mark that audio is playing - this prevents recording from restarting
        this.isAudioPlaying = true;
        
        // Check if text needs voice optimization
        let textToSpeak = text;
        console.log('[AF Custom Utility] Voice Optimization check - enabled:', this.summarizationEnabled, 'text length:', text.length);
        
        if (this.summarizationEnabled) {
            try {
                // First check if we should skip optimization (simple/short responses)
                console.log('[AF Custom Utility] Calling shouldSkipOptimization...');
                const skipOptimization = await shouldSkipOptimization({ text: text });
                console.log('[AF Custom Utility] shouldSkipOptimization result:', skipOptimization);
                
                if (!skipOptimization) {
                    console.log('[AF Custom Utility] Text needs voice optimization (' + text.length + ' chars)');
                    this.isSummarizing = true;
                    
                    // Build conversation context for better optimization
                    const conversationContext = this.buildConversationContext();
                    console.log('[AF Custom Utility] Calling optimizeForVoice with verbosity:', this.voiceVerbosity, 'tone:', this.voiceTone);
                    
                    const optimizedText = await optimizeForVoice({ 
                        agentResponse: text,
                        conversationContext: conversationContext,
                        userMessage: userMessage || this.lastUserMessage || '',
                        verbosity: this.voiceVerbosity,
                        tone: this.voiceTone
                    });
                    
                    console.log('[AF Custom Utility] optimizeForVoice returned:', optimizedText ? optimizedText.length + ' chars' : 'null/empty');
                    
                    if (optimizedText && optimizedText.length > 0) {
                        textToSpeak = optimizedText;
                        console.log('[AF Custom Utility] ✓ Using OPTIMIZED text for TTS (' + optimizedText.length + ' chars)');
                        console.log('[AF Custom Utility] OPTIMIZED TEXT CONTENT:', textToSpeak);
                    } else {
                        console.warn('[AF Custom Utility] ✗ Optimization returned empty - using original text');
                        console.log('[AF Custom Utility] ORIGINAL TEXT CONTENT:', text);
                    }
                } else {
                    console.log('[AF Custom Utility] Skipping voice optimization - simple response');
                }
            } catch (error) {
                console.error('[AF Custom Utility] ✗ Voice optimization FAILED:', error);
                console.error('[AF Custom Utility] Error details:', JSON.stringify(error, null, 2));
                // Fall through to use original text
            } finally {
                this.isSummarizing = false;
            }
        } else {
            console.log('[AF Custom Utility] Voice Optimization is DISABLED - speaking original text');
        }
        
        try {
            // Build voice settings map
            const voiceSettings = {
                stability: this.voiceStability / 100,  // Convert 0-100 to 0-1
                similarity: this.voiceSimilarity / 100, // Convert 0-100 to 0-1
                speed: this.voiceSpeedElevenLabs,       // Already mapped to 0.7-1.2
                style: this.voiceStyleElevenLabs        // Already mapped to 0-1
            };
            
            console.log('[AF Custom Utility] Using ElevenLabs TTS with voice:', this.selectedVoiceId, 'settings:', voiceSettings);
            const audioData = await getSpeechSynthesisAudio({ 
                text: textToSpeak, 
                voiceId: this.selectedVoiceId,
                language: 'en',
                voiceSettings: voiceSettings
            });
            
            if (audioData) {
                // Audio data returned - play it
                await this.playAudioFromData(audioData);
                return;
            }
        } catch (error) {
            // Log detailed error information
            console.error('[AF Custom Utility] Speech Foundations API failed:', error);
            
            // Extract detailed error info
            const errorDetails = {
                message: error?.body?.message || error?.message || 'Unknown error',
                statusCode: error?.body?.statusCode || error?.statusCode || error?.body?.statusCode || 'N/A',
                statusText: error?.body?.statusText || error?.statusText || 'N/A',
                body: error?.body || 'No body',
                exceptionMessage: error?.body?.exceptionMessage || 'No exception message',
                exceptionType: error?.body?.exceptionType || 'No exception type'
            };
            
            console.error('[AF Custom Utility] Error details:', JSON.stringify(errorDetails, null, 2));
            
            // Try to extract Apex error message
            if (error?.body?.message) {
                console.error('[AF Custom Utility] Apex error message:', error.body.message);
            }
            if (error?.body?.exceptionMessage) {
                console.error('[AF Custom Utility] Apex exception:', error.body.exceptionMessage);
            }
            if (error?.body?.exceptionType) {
                console.error('[AF Custom Utility] Apex exception type:', error.body.exceptionType);
            }
            
            // Provide helpful error messages based on error type
            if (error?.body?.message && error.body.message.includes('JWT')) {
                console.error('[AF Custom Utility] JWT token generation failed. Please configure Connected App with certificate in Agentforce Custom Utility Settings.');
            } else if (error?.statusCode === 401 || error?.statusCode === 403) {
                console.error('[AF Custom Utility] Authentication failed. Verify JWT token is valid and Connected App has sfap_api scope.');
            } else if (error?.statusCode === 404) {
                console.error('[AF Custom Utility] Endpoint not found. Verify Speech Foundations API endpoint is correct.');
            } else if (error?.statusCode === 500) {
                console.error('[AF Custom Utility] Server error. Check multipart form data format matches documentation.');
            }
            
            console.warn('[AF Custom Utility] Falling back to Web Speech API');
        }
        
        // Fallback to Web Speech API with better voice selection
        // Use textToSpeak (which may be optimized) instead of original text
        console.log('[AF Custom Utility] Web Speech API fallback with text length:', textToSpeak.length);
        this.speakTextWithWebSpeechAPI(textToSpeak);
    }
    
    // Play audio from Speech Foundations API response (base64 encoded)
    async playAudioFromData(audioData) {
        return new Promise((resolve, reject) => {
            try {
                // Stop any currently playing audio
                if (this.currentAudioElement) {
                    this.currentAudioElement.pause();
                    this.currentAudioElement = null;
                }
                
                // Audio data is returned as base64 encoded string from Apex
                let audioBlob;
                if (typeof audioData === 'string') {
                    // Decode base64 to binary
                    const binaryString = atob(audioData);
                    const bytes = new Uint8Array(binaryString.length);
                    for (let i = 0; i < binaryString.length; i++) {
                        bytes[i] = binaryString.charCodeAt(i);
                    }
                    // Speech Foundations returns MP3 audio
                    audioBlob = new Blob([bytes], { type: 'audio/mpeg' });
                } else {
                    // Fallback: assume binary data
                    audioBlob = new Blob([audioData], { type: 'audio/mpeg' });
                }
                
                const audioUrl = URL.createObjectURL(audioBlob);
                const audio = new Audio(audioUrl);
                this.currentAudioElement = audio;
                
                audio.onplay = () => {
                    console.log('[AF Custom Utility] Agent audio playback started');
                    // Ensure recording is stopped during playback
                    if (this.isRecording) {
                        console.log('[AF Custom Utility] Force stopping recording (audio playing)');
                        this.stopRecording();
                    }
                    this.isAudioPlaying = true;
                };
                
                audio.onended = () => {
                    URL.revokeObjectURL(audioUrl);
                    this.currentAudioElement = null;
                    this.isAudioPlaying = false;
                    console.log('[AF Custom Utility] Agent audio playback finished');
                    
                    // Auto-restart recording after speech completes (only in voice mode, not whisper)
                    // Add delay to ensure audio is fully finished
                    setTimeout(() => {
                        if (this.selectedAgentId && !this.isRecording && !this.pressHoldActive && 
                            this.interactionMode === 'voice' && !this.isMuted && !this.isAudioPlaying) {
                            console.log('[AF Custom Utility] Restarting recording after agent finished speaking');
                            this.startRecording();
                        }
                    }, 500);
                    resolve();
                };
                
                audio.onerror = (error) => {
                    URL.revokeObjectURL(audioUrl);
                    this.currentAudioElement = null;
                    this.isAudioPlaying = false;
                    console.error('[AF Custom Utility] Audio playback error:', error);
                    reject(error);
                };
                
                audio.onpause = () => {
                    this.isAudioPlaying = false;
                };
                
                audio.play();
            } catch (error) {
                this.isAudioPlaying = false;
                this.currentAudioElement = null;
                console.error('[AF Custom Utility] Error playing audio:', error);
                reject(error);
            }
        });
    }
    
    // Convert data URL to Blob
    dataURLtoBlob(dataURL) {
        const arr = dataURL.split(',');
        const mime = arr[0].match(/:(.*?);/)[1];
        const bstr = atob(arr[1]);
        let n = bstr.length;
        const u8arr = new Uint8Array(n);
        while (n--) {
            u8arr[n] = bstr.charCodeAt(n);
        }
        return new Blob([u8arr], { type: mime });
    }
    
    // Fallback: Speak text using Web Speech API with better voice selection
    speakTextWithWebSpeechAPI(text) {
        if (!this.speechSynthesis || !text) return;
        
        // Cancel any ongoing speech
        this.speechSynthesis.cancel();
        
        // Get available voices - prioritize high-quality Neural/Natural voices
        // Per MDN: In Google Chrome, voices are not ready on page load
        // https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesis/getVoices
        let voices = this.speechSynthesis.getVoices();
        
        if (!voices || voices.length === 0) {
            // Voices not loaded yet - wait for onvoiceschanged event
            // Per MDN pattern: Check if onvoiceschanged exists before using it
            if ('onvoiceschanged' in this.speechSynthesis) {
                // Create a one-time listener for this specific text
                const handleVoicesChanged = () => {
                    voices = this.speechSynthesis.getVoices();
                    if (voices && voices.length > 0) {
                        // Remove listener after voices are loaded
                        this.speechSynthesis.onvoiceschanged = null;
                        // Retry with the loaded voices
                        this.speakTextWithWebSpeechAPI(text);
                    }
                };
                this.speechSynthesis.onvoiceschanged = handleVoicesChanged;
            }
            console.warn('[AF Custom Utility] Voices not loaded yet - waiting for onvoiceschanged event');
            return;
        }
        
        // Priority 1: OS-specific Neural/Natural voices with high-quality identifiers
        const priorityKeywords = ['Natural', 'Neural', 'Google', 'Siri', 'Premium', 'Enhanced'];
        let selectedVoice = voices.find(voice => 
            priorityKeywords.some(keyword => voice.name.includes(keyword)) && 
            voice.lang.startsWith('en')
        );
        
        // Priority 2: Regional preferences (localService = true for lower latency) with quality check
        if (!selectedVoice) {
            selectedVoice = voices.find(voice => 
                voice.localService === true && 
                voice.lang.startsWith('en') &&
                (voice.name.includes('US English') || voice.name.includes('American'))
            );
        }
        
        // Priority 3: Any high-quality English voice (Google, Microsoft, etc.)
        if (!selectedVoice) {
            selectedVoice = voices.find(voice => 
                voice.lang.startsWith('en') && 
                (voice.name.includes('Google') || voice.name.includes('Microsoft') || 
                 voice.name.includes('Samantha') || voice.name.includes('Alex') ||
                 voice.name.includes('Karen') || voice.name.includes('Moira'))
            );
        }
        
        // Priority 4: Any English voice
        if (!selectedVoice) {
            selectedVoice = voices.find(voice => voice.lang.startsWith('en-US')) || 
                          voices.find(voice => voice.lang.startsWith('en')) || 
                          voices[0];
        }
        
        // Log selected voice for debugging
        if (selectedVoice) {
            console.log('[AF Custom Utility] Selected Web Speech API voice:', selectedVoice.name, 
                       `(${selectedVoice.lang}, ${selectedVoice.localService ? 'Local' : 'Remote'})`);
        } else {
            console.warn('[AF Custom Utility] No voice selected - using system default');
        }
        
        // Split long text into semantic chunks for natural pauses (under 100 characters)
        // This prevents robotic monotones by forcing natural pauses at sentence boundaries
        const chunkText = (text) => {
            const maxChunkLength = 100;
            if (text.length <= maxChunkLength) return [text];
            
            const sentences = text.split(/([.!?]+\s+)/);
            const chunks = [];
            let currentChunk = '';
            
            for (let i = 0; i < sentences.length; i++) {
                const sentence = sentences[i];
                if ((currentChunk + sentence).length <= maxChunkLength) {
                    currentChunk += sentence;
                } else {
                    if (currentChunk) chunks.push(currentChunk.trim());
                    currentChunk = sentence;
                }
            }
            if (currentChunk) chunks.push(currentChunk.trim());
            
            return chunks.filter(chunk => chunk.length > 0);
        };
        
        const textChunks = chunkText(text);
        console.log('[AF Custom Utility] Split text into', textChunks.length, 'chunks for natural speech');
        
        // Create utterance with optimized parameters for human-like speech
        const createUtterance = (chunk, isLast = false) => {
            const utterance = new SpeechSynthesisUtterance(chunk);
            utterance.voice = selectedVoice || null;
            utterance.lang = selectedVoice ? selectedVoice.lang : 'en-US';
            
            // Humanize speech parameters to reduce robotic tone
            utterance.rate = 0.95;  // Slightly slower (0.9-0.95) feels more natural, less rushed
            utterance.pitch = 1.05; // Slight pitch adjustment (1.05-1.1) removes hollow sound
            utterance.volume = 1.0; // Full volume for clarity
            
            utterance.onstart = () => {
                // Ensure recording is stopped when speech starts
                if (this.isRecording && this.interactionMode === 'voice') {
                    console.log('[AF Custom Utility] Force stopping recording (Web Speech API started)');
                    this.stopRecording();
                }
                this.isAudioPlaying = true;
            };
            
            utterance.onend = () => {
                if (isLast) {
                    this.isAudioPlaying = false;
                    console.log('[AF Custom Utility] Web Speech API playback finished (all chunks)');
                    
                    // Auto-restart recording after speech completes (only in voice mode, not whisper)
                    setTimeout(() => {
                        if (this.selectedAgentId && !this.isRecording && !this.pressHoldActive && 
                            this.interactionMode === 'voice' && !this.isMuted && !this.isAudioPlaying) {
                            console.log('[AF Custom Utility] Restarting recording after agent finished speaking');
                            this.startRecording();
                        }
                    }, 500);
                }
            };
            
            utterance.onerror = (error) => {
                console.error('[AF Custom Utility] Web Speech API error:', error);
                this.isAudioPlaying = false;
                // If this is the last chunk, ensure we clear the playing flag
                if (isLast) {
                    this.isAudioPlaying = false;
                }
            };
            
            return utterance;
        };
        
        // Per MDN: Speak utterances sequentially by chaining onend events
        // This ensures natural pauses between chunks instead of queuing all at once
        // https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesis/speak
        const speakChunksSequentially = (index = 0) => {
            if (index >= textChunks.length) {
                return; // All chunks spoken
            }
            
            const utterance = createUtterance(textChunks[index], index === textChunks.length - 1);
            
            // Chain to next chunk when current one ends (unless it's the last one)
            if (index < textChunks.length - 1) {
                utterance.onend = () => {
                    // Small pause between chunks for natural breathing
                    setTimeout(() => {
                        speakChunksSequentially(index + 1);
                    }, 100);
                };
            }
            
            this.speechSynthesis.speak(utterance);
        };
        
        // Start speaking chunks sequentially
        speakChunksSequentially(0);
        
    }
    
    // ============================================================================
    // EXPERIMENTAL: Browser-based Speech Foundations API (bypasses Apex routing)
    // ============================================================================
    
    /**
     * Test Speech Foundations API directly from browser
     * This bypasses Apex callout routing which might resolve infrastructure issues
     */
    async testBrowserSpeechSynthesis(text = 'Hello, this is a test of the Speech Foundations API from the browser.') {
        console.log('[AF Custom Utility] Testing browser-based Speech Foundations API...');
        
        try {
            // Get auth config from Apex (JWT Bearer token + endpoints)
            const authConfig = await getBrowserAuthConfig();
            console.log('[AF Custom Utility] Auth config received:', {
                region: authConfig.region,
                hasToken: !!authConfig.accessToken,
                apiEndpoint: authConfig.apiEndpoint
            });
            
            // Build multipart form data
            const boundary = '----WebKitFormBoundary' + Math.random().toString(36).substring(2);
            
            let formData = '';
            
            // Add input field (text as file)
            formData += '--' + boundary + '\r\n';
            formData += 'Content-Disposition: form-data; name="input"; filename="speech.txt"\r\n';
            formData += 'Content-Type: text/plain\r\n';
            formData += '\r\n';
            formData += text + '\r\n';
            
            // Add request JSON
            formData += '--' + boundary + '\r\n';
            formData += 'Content-Disposition: form-data; name="request"\r\n';
            formData += 'Content-Type: text/plain\r\n';
            formData += '\r\n';
            formData += JSON.stringify({
                engine: 'elevenlabs',
                voice_id: 'ZT9u07TYPVl83ejeLakq', // Juniper voice
                language: 'en'
            }) + '\r\n';
            
            formData += '--' + boundary + '--\r\n';
            
            console.log('[AF Custom Utility] Calling Speech Foundations API from browser...');
            
            const response = await fetch(authConfig.apiEndpoint, {
                method: 'POST',
                headers: {
                    'Authorization': 'Bearer ' + authConfig.accessToken,
                    'x-sfdc-app-context': 'EinsteinGPT',
                    'x-client-feature-id': 'external-edc',
                    'Content-Type': 'multipart/form-data; boundary=' + boundary
                },
                body: formData
            });
            
            console.log('[AF Custom Utility] Browser API response:', response.status, response.statusText);
            
            if (response.ok) {
                const data = await response.json();
                console.log('[AF Custom Utility] SUCCESS! Audio received:', {
                    contentType: data.contentType,
                    audioLength: data.audioContent?.length,
                    requestCharacters: data.requestCharacters
                });
                
                // Play the audio
                if (data.audioContent) {
                    await this.playAudioFromData(data.audioContent);
                }
                
                return { success: true, data };
            } else {
                const errorText = await response.text();
                console.error('[AF Custom Utility] Browser API error:', errorText);
                return { success: false, status: response.status, error: errorText };
            }
        } catch (error) {
            console.error('[AF Custom Utility] Browser API exception:', error);
            return { success: false, error: error.message };
        }
    }
    
    // ============================================================================
    // EXPERIMENTAL: WebSocket Streaming TTS (alternative to REST API)
    // ============================================================================
    
    /**
     * Initialize WebSocket connection for streaming TTS
     * This is an alternative to the REST API that might bypass infrastructure issues
     */
    async initWebSocketTTS() {
        console.log('[AF Custom Utility] Initializing WebSocket TTS...');
        
        try {
            // Get auth config
            const authConfig = await getBrowserAuthConfig();
            
            // Build WebSocket URL with ElevenLabs settings
            const wsUrl = authConfig.webSocketUrl + 
                '?engine=elevenlabs' +
                '&voice_id=ZT9u07TYPVl83ejeLakq' + // Juniper
                '&stability=0.5' +
                '&similarity_boost=0.8' +
                '&output_format=mp3_44100_128';
            
            console.log('[AF Custom Utility] WebSocket URL:', wsUrl);
            
            // Create WebSocket with Bearer token in protocol header
            // Note: Some browsers support this, others may need a different approach
            this.ttsWebSocket = new WebSocket(wsUrl, ['Bearer ' + authConfig.accessToken]);
            
            this.ttsAudioChunks = [];
            
            this.ttsWebSocket.onopen = () => {
                console.log('[AF Custom Utility] WebSocket TTS connected!');
            };
            
            this.ttsWebSocket.onmessage = (event) => {
                try {
                    const data = JSON.parse(event.data);
                    console.log('[AF Custom Utility] WebSocket message:', {
                        hasAudio: !!data.audio,
                        isFinal: data.isFinal,
                        isSilence: data.isSilence
                    });
                    
                    if (data.audio) {
                        this.ttsAudioChunks.push(data.audio);
                    }
                    
                    if (data.isFinal) {
                        // Play accumulated audio
                        this.playWebSocketAudio();
                    }
                    
                    if (data.type === 'error') {
                        console.error('[AF Custom Utility] WebSocket TTS error:', data.error);
                    }
                } catch (e) {
                    console.error('[AF Custom Utility] WebSocket message parse error:', e);
                }
            };
            
            this.ttsWebSocket.onerror = (error) => {
                console.error('[AF Custom Utility] WebSocket TTS error:', error);
            };
            
            this.ttsWebSocket.onclose = (event) => {
                console.log('[AF Custom Utility] WebSocket TTS closed:', event.code, event.reason);
            };
            
            return { success: true, url: wsUrl };
        } catch (error) {
            console.error('[AF Custom Utility] WebSocket init error:', error);
            return { success: false, error: error.message };
        }
    }
    
    /**
     * Send text to WebSocket TTS for synthesis
     */
    async speakWithWebSocket(text) {
        if (!this.ttsWebSocket || this.ttsWebSocket.readyState !== WebSocket.OPEN) {
            console.log('[AF Custom Utility] WebSocket not connected, initializing...');
            await this.initWebSocketTTS();
            
            // Wait for connection
            await new Promise((resolve, reject) => {
                const timeout = setTimeout(() => reject(new Error('WebSocket connection timeout')), 5000);
                
                if (this.ttsWebSocket.readyState === WebSocket.OPEN) {
                    clearTimeout(timeout);
                    resolve();
                } else {
                    this.ttsWebSocket.addEventListener('open', () => {
                        clearTimeout(timeout);
                        resolve();
                    }, { once: true });
                    this.ttsWebSocket.addEventListener('error', (e) => {
                        clearTimeout(timeout);
                        reject(e);
                    }, { once: true });
                }
            });
        }
        
        // Clear previous audio chunks
        this.ttsAudioChunks = [];
        
        // Send text for synthesis
        const message = {
            text: text,
            flush: true // Indicate this is a complete message
        };
        
        console.log('[AF Custom Utility] Sending text to WebSocket TTS:', text.substring(0, 50) + '...');
        this.ttsWebSocket.send(JSON.stringify(message));
    }
    
    /**
     * Play accumulated WebSocket audio chunks
     */
    async playWebSocketAudio() {
        if (!this.ttsAudioChunks || this.ttsAudioChunks.length === 0) {
            console.warn('[AF Custom Utility] No WebSocket audio chunks to play');
            return;
        }
        
        console.log('[AF Custom Utility] Playing WebSocket audio, chunks:', this.ttsAudioChunks.length);
        
        // Combine all base64 audio chunks
        const combinedAudio = this.ttsAudioChunks.join('');
        
        // Play using existing method
        await this.playAudioFromData(combinedAudio);
        
        // Clear chunks
        this.ttsAudioChunks = [];
    }
    
    /**
     * Close WebSocket TTS connection
     */
    closeWebSocketTTS() {
        if (this.ttsWebSocket) {
            this.ttsWebSocket.close();
            this.ttsWebSocket = null;
            console.log('[AF Custom Utility] WebSocket TTS closed');
        }
    }

    // Handle Mode Changes
    handleModeChange(mode) {
        if (this.interactionMode === mode) return;
        
        const previousMode = this.interactionMode;
        this.interactionMode = mode;
        
        // Handle mode transitions
        if (previousMode === 'voice' || previousMode === 'whisper') {
            // Stop recording if switching away from voice modes
            if (this.isRecording) {
                this.stopRecording();
            }
        }
        
        // Auto-start recording only for voice mode (not whisper)
        // Session will be created on first transcribed message
        if (mode === 'voice' && this.selectedAgentId && !this.isMuted) {
            setTimeout(() => {
                if (this.interactionMode === 'voice' && !this.isRecording && !this.isMuted && !this.isAudioPlaying) {
                    this.startRecording();
                }
            }, 300);
        }
        
        // Update utility bar indicator based on mode
        this.updateVoiceModeIndicator();
        
        // Whisper mode: don't auto-start - user presses and holds
        // Text mode: nothing needed
    }
    
    // Handle Mute Toggle (Voice Mode)
    handleToggleMute(event) {
        this.isMuted = !this.isMuted;
        
        // If muting while recording, stop recording
        if (this.isMuted && this.isRecording) {
            this.stopRecording();
        }
        // If unmuting and in voice mode, restart recording
        else if (!this.isMuted && this.interactionMode === 'voice' && this.selectedAgentId && !this.isRecording) {
            setTimeout(() => {
                if (this.interactionMode === 'voice' && !this.isRecording && !this.isMuted && !this.isAudioPlaying) {
                    this.startRecording();
                }
            }, 300);
        }
        
        // Update utility bar indicator based on mute state
        this.updateVoiceModeIndicator();
        
        console.log('[AF Custom Utility] Microphone muted:', this.isMuted);
    }
    
    handleTextModeClick() {
        this.handleModeChange('text');
    }
    
    handleWhisperModeClick() {
        this.handleModeChange('whisper');
    }
    
    handleVoiceModeClick() {
        this.handleModeChange('voice');
    }
    
    // Start new session (previously Clear Conversation)
    handleClearConversation() {
        if (confirm('Start a new session? The current conversation will be saved to history.')) {
            this.startNewSession();
        }
    }
    
    // Tab Handlers
    
    // Handle Toggle Recording (combines mute and record functionality)
    async handleToggleRecording() {
        if (!this.selectedAgentId) {
            this.showError('Please select an agent first');
            return;
        }

        if (!this.sessionId) {
            await this.startSession(this.selectedAgentId);
        }

        if (this.isRecording) {
            this.stopRecording();
        } else {
            // Unmute if muted, then start recording
            // Mode handles recording state
            await this.startRecording();
        }
    }
    
    // Handle Microphone Mute Toggle (removed - now integrated into recording button)
    // Mute state is now handled through the recording button directly
    
    // Handle Text Input Change
    handleTextInputChange(event) {
        this.textInputValue = event.target.value;
    }
    
    // Handle Text Input Key Down (Enter to send)
    handleTextInputKeyDown(event) {
        if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            this.handleSendTextMessage();
        }
    }
    
    // Handle Send Text Message
    async handleSendTextMessage() {
        try {
            const text = this.textInputValue.trim();
            if (!text) return;
            
            if (!this.selectedAgentId) {
                this.showError('Please select an agent first');
                return;
            }
            
            if (!this.sessionId) {
                await this.startSession(this.selectedAgentId);
            }
            
            // Clear input
            this.textInputValue = '';
            
            // Send message - wrap in try-catch to handle any errors
            await this.handleUserMessage(text);
        } catch (error) {
            console.error('[AF Custom Utility] Error in handleSendTextMessage:', error);
            this.showError('Failed to send message', error.message || 'Unknown error');
            this.isAgentResponding = false;
            this.isProcessingMessage = false;
        }
    }
    
    // Handle TTS Toggle
    handleTTSChange(event) {
        // Toggle TTS enabled state (lightning-button-icon doesn't have checked property)
        this.ttsEnabled = !this.ttsEnabled;
        
        // Cancel any ongoing speech if muting
        if (!this.ttsEnabled && this.speechSynthesis) {
            this.speechSynthesis.cancel();
        }
        
        console.log('[AF Custom Utility] TTS toggled:', this.ttsEnabled ? 'ON' : 'OFF');
    }

    // End Session
    async endSession() {
        if (!this.sessionId) return;
        
        try {
            await endAgentSession({ sessionId: this.sessionId });
            this.sessionId = null;
            this.sequenceId = 0;
            this.addSystemMessage('Session ended');
            
            // Update utility bar indicator when session ends
            this.updateVoiceModeIndicator();
        } catch (error) {
            console.error('Error ending session:', error);
        }
    }

    // Getters
    get hasConversation() {
        return this.conversationMessages && this.conversationMessages.length > 0;
    }
    
    get hasConversationDisabled() {
        return !(this.conversationMessages && this.conversationMessages.length > 0);
    }
    
    get showAgentSelector() {
        // Show agent selector only if no agent is selected or no active session
        return !this.selectedAgentId || !this.sessionId;
    }

    get isAgentNotSelected() {
        return !this.selectedAgentId;
    }
    
    // Tab visibility getters
    // Parse markdown/rich text to HTML
    parseMarkdown(text) {
        if (!text) return '';
        
        let html = String(text);
        
        // Escape HTML first to prevent XSS, then apply markdown
        html = this.escapeHtml(html);
        
        // Convert markdown bullets to HTML lists
        html = html.replace(/^[\*\-\+] (.+)$/gm, '<li>$1</li>');
        
        // Wrap consecutive <li> tags in <ul>
        html = html.replace(/(<li>.*?<\/li>(?:\s*<li>.*?<\/li>)*)/gs, '<ul>$1</ul>');
        
        // Convert numbered lists
        html = html.replace(/^\d+\. (.+)$/gm, '<li>$1</li>');
        // Already wrapped above if they're consecutive
        
        // Convert bold **text** or __text__
        html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
        html = html.replace(/__([^_]+)__/g, '<strong>$1</strong>');
        
        // Convert italic *text* or _text_ (but not **bold**)
        html = html.replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, '<em>$1</em>');
        html = html.replace(/(?<!_)_([^_]+)_(?!_)/g, '<em>$1</em>');
        
        // Convert code blocks ```code```
        html = html.replace(/```([^`]+)```/gs, '<pre><code>$1</code></pre>');
        
        // Convert inline code `code`
        html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
        
        // Convert links [text](url)
        html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
        
        // Detect and convert Salesforce Record IDs to clickable links
        html = this.convertRecordIdsToLinks(html);
        
        // Convert line breaks (double newline = paragraph, single = <br>)
        html = html.replace(/\n\n/g, '</p><p>');
        html = html.replace(/\n/g, '<br>');
        
        // Wrap in paragraph if not already wrapped
        if (!html.startsWith('<ul>') && !html.startsWith('<ol>') && !html.startsWith('<pre>') && !html.startsWith('<p>')) {
            html = '<p>' + html + '</p>';
        }
        
        return html;
    }
    
    // Common Salesforce object prefixes for validation
    // This helps reduce false positives
    SALESFORCE_OBJECT_PREFIXES = new Set([
        '001', // Account
        '003', // Contact
        '006', // Opportunity
        '00Q', // Lead
        '500', // Case
        '701', // Campaign
        '00T', // Task
        '00U', // Event
        '005', // User
        '00D', // Organization
        '00e', // Profile
        '00G', // Group
        '01I', // Price Book Entry
        '01t', // Product2
        '02i', // Asset
        '0WO', // WorkOrder
        '0Wq', // WorkOrderLineItem
        '801', // ContractLineItem
        '810', // ServiceContract
        '00k', // Note
        '00P', // Attachment
        '068', // ContentDocument
        '069', // ContentVersion
        'a0', // Custom Objects (start with a0, a1, a2, etc.)
        'a1',
        'a2',
        'a3',
        'a4',
        'a5'
    ]);
    
    // Check if a string looks like a valid Salesforce Record ID
    isValidSalesforceId(id) {
        if (!id) return false;
        
        // Must be 15 or 18 characters
        if (id.length !== 15 && id.length !== 18) return false;
        
        // Must be alphanumeric
        if (!/^[a-zA-Z0-9]+$/.test(id)) return false;
        
        // Check the 3-character prefix
        const prefix = id.substring(0, 3);
        
        // Check against known prefixes or custom object pattern
        if (this.SALESFORCE_OBJECT_PREFIXES.has(prefix)) return true;
        
        // Custom objects start with 'a' followed by a digit
        if (/^a\d/.test(prefix)) return true;
        
        // Additional common prefixes
        if (/^[0-9]{3}$/.test(prefix)) return true; // Standard objects often start with numbers
        
        return false;
    }
    
    // Convert Salesforce Record IDs in text to clickable links
    convertRecordIdsToLinks(html) {
        if (!html) return '';
        
        // Regex to find potential 15 or 18 character Salesforce IDs
        // Look for word boundaries to avoid partial matches
        const idPattern = /\b([a-zA-Z0-9]{18}|[a-zA-Z0-9]{15})\b/g;
        
        return html.replace(idPattern, (match) => {
            if (this.isValidSalesforceId(match)) {
                // Create a clickable link with data attribute for the record ID
                return `<a href="#" class="record-link" data-record-id="${match}" title="Open record ${match}">${match}</a>`;
            }
            return match;
        });
    }
    
    // Handle clicks on the conversation area (for record links)
    handleConversationClick(event) {
        // Check if clicked element is a record link
        const target = event.target;
        if (target && target.classList.contains('record-link')) {
            event.preventDefault();
            event.stopPropagation();
            
            const recordId = target.getAttribute('data-record-id');
            if (recordId) {
                this.navigateToRecord(recordId);
            }
        }
    }
    
    // Navigate to a Salesforce record
    navigateToRecord(recordId) {
        if (!recordId) return;
        
        console.log('[AF Custom Utility] Navigating to record:', recordId);
        
        this[NavigationMixin.Navigate]({
            type: 'standard__recordPage',
            attributes: {
                recordId: recordId,
                actionName: 'view'
            }
        });
    }
    
    // Escape HTML to prevent XSS attacks
    escapeHtml(text) {
        if (!text) return '';
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }
    
    // Format message text with markdown support
    formatMessageText(message) {
        if (!message || !message.text) return '';
        
        // Only parse markdown for agent messages (not user messages)
        if (message.isUser) {
            return this.escapeHtml(message.text);
        }
        
        return this.parseMarkdown(message.text);
    }

    // Mode Getters
    get isTextMode() {
        return this.interactionMode === 'text';
    }

    get isWhisperMode() {
        return this.interactionMode === 'whisper';
    }

    get isVoiceMode() {
        return this.interactionMode === 'voice';
    }
    
    // Aria-pressed getters (must return strings)
    get textModeAriaPressed() {
        return this.isTextMode ? 'true' : 'false';
    }
    
    get whisperModeAriaPressed() {
        return this.isWhisperMode ? 'true' : 'false';
    }
    
    get voiceModeAriaPressed() {
        return this.isVoiceMode ? 'true' : 'false';
    }
    
    // Mode Button Variants (for highlighting active mode)
    get textModeVariant() {
        return this.interactionMode === 'text' ? 'brand' : 'border';
    }
    
    get whisperModeVariant() {
        return this.interactionMode === 'whisper' ? 'brand' : 'border';
    }
    
    get voiceModeVariant() {
        return this.interactionMode === 'voice' ? 'brand' : 'border';
    }
    
    // Recording Button
    get recordingButtonIcon() {
        if (this.isRecording) return 'utility:stop';
        return 'utility:mic';
    }
    
    get recordingButtonVariant() {
        if (this.isRecording) return 'brand';
        return 'border';
    }
    
    get recordingButtonTooltip() {
        if (this.isRecording) return 'Stop Recording';
        return 'Start Recording';
    }
    
    get isRecordingDisabled() {
        return this.isAgentNotSelected || (this.interactionMode !== 'voice' && this.interactionMode !== 'whisper');
    }
    
    // AI Audio Toggle (only relevant in voice mode)
    get aiAudioIcon() {
        // Use volume icon to indicate AI voice/speech
        // utility:volume_high when enabled, utility:volume_off when muted
        return this.ttsEnabled ? 'utility:volume_high' : 'utility:volume_off';
    }
    
    get aiAudioIconClass() {
        return this.ttsEnabled ? 'audio-icon-active' : '';
    }
    
    get aiAudioLabel() {
        return this.ttsEnabled ? 'Mute AI Voice' : 'Unmute AI Voice';
    }
    
    get aiAudioLabelText() {
        return this.ttsEnabled ? 'AI Voice On' : 'AI Voice Off';
    }

    // Send Button Disabled State
    get isSendDisabled() {
        return !this.selectedAgentId || !this.textInputValue.trim() || this.isProcessingMessage;
    }
    
    // Empty Message Text - context-aware based on agent selection and mode
    get emptyMessageText() {
        // If no agent selected, prompt to select one
        if (!this.selectedAgentId) {
            return 'Select an agent to begin.';
        }
        
        // Agent is selected, prompt based on mode
        if (this.interactionMode === 'voice') {
            return 'Start speaking or type a message.';
        } else if (this.interactionMode === 'whisper') {
            return 'Press and hold to speak, or type a message.';
        }
        return 'Type a message to begin.';
    }
    
    // Whisper Button Class
    get whisperButtonClass() {
        let classes = 'slds-button whisper-hold-button';
        if (this.isRecording) {
            classes += ' recording-active';
        }
        return classes;
    }
    
    // Mute Button Properties
    get muteButtonIcon() {
        // Use standard utility icons to indicate mic mute/unmute
        // utility:record when active (recording/microphone), utility:volume_off when muted
        return this.isMuted ? 'utility:volume_off' : 'utility:record';
    }
    
    get muteButtonVariant() {
        // Use border-filled when active to make icon more visible
        return this.isMuted ? 'destructive' : 'border-filled';
    }
    
    get muteButtonTooltip() {
        return this.isMuted ? 'Unmute microphone' : 'Mute microphone';
    }
    
    get muteButtonLabelText() {
        return this.isMuted ? 'Mic Muted' : 'Mic Active';
    }
    
    // TTS Button Variant
    get ttsButtonVariant() {
        return this.ttsEnabled ? 'border-filled' : 'border';
    }
    
    // Enriched Tooltips for Mode Buttons
    get textModeTooltip() {
        return 'Text Mode: Type your message using the keyboard. The agent will respond with text in the chat. Perfect for detailed questions or when you need a written record.';
    }
    
    get whisperModeTooltip() {
        return 'Whisper Mode: Speak to the agent by holding the microphone button. The agent will respond with text in the chat. Great for quick voice input while keeping written responses.';
    }
    
    get voiceModeTooltip() {
        return 'Voice Mode: Have a natural conversation with the agent. Speak your message and the agent will respond with voice using ElevenLabs. Recording starts automatically. Toggle audio on/off with the speaker icon.';
    }

    // Show Error
    showError(title, message) {
        this.errorMessage = message || title;
        const evt = new ShowToastEvent({
            title: title,
            message: message || '',
            variant: 'error',
            mode: 'sticky'
        });
        this.dispatchEvent(evt);
        
        // Clear error message after 5 seconds
        setTimeout(() => {
            this.errorMessage = '';
        }, 5000);
    }
}

