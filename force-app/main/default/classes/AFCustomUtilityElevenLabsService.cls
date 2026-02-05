/**
 * ElevenLabs Text-to-Speech Service for Agentforce Custom Utility
 *
 * Provides high-quality voice synthesis using ElevenLabs API.
 *
 * Prerequisites:
 * - ElevenLabs API key stored in AF_Custom_Utility_Settings__c.ElevenLabs_API_Key__c
 * - Remote Site Setting for https://api.elevenlabs.io
 *
 * Created by Patrick Dennis and Claude
 */
public with sharing class AFCustomUtilityElevenLabsService {

    // ElevenLabs Direct API
    private static final String ELEVENLABS_API_URL = 'https://api.elevenlabs.io/v1/text-to-speech/';
    private static final String DEFAULT_VOICE_ID = 'EXAVITQu4vr4xnSDxMaL'; // Bella - clear female voice
    private static final String DEFAULT_MODEL = 'eleven_multilingual_v2';

    /**
     * Get speech synthesis audio using ElevenLabs API
     *
     * @param text The text to synthesize
     * @param voiceId Optional voice ID (ElevenLabs voice ID)
     * @param language Optional language code (defaults to 'en')
     * @param voiceSettings Optional map containing: stability (0-1), similarity (0-1), speed (0.7-1.2), style (0-1)
     * @return Base64-encoded audio data
     */
    @AuraEnabled(cacheable=false)
    public static String getSpeechSynthesisAudio(String text, String voiceId, String language, Map<String, Decimal> voiceSettings) {
        AFCustomUtilityDebugLogger.logMethodEntry('getSpeechSynthesisAudio', new Map<String, Object>{
            'textLength' => text != null ? String.valueOf(text.length()) : '0',
            'voiceId' => voiceId,
            'language' => language,
            'voiceSettings' => voiceSettings
        });
        AFCustomUtilityDebugLogger.startTiming('Speech Synthesis - Total');

        if (String.isBlank(text)) {
            throw new AuraHandledException('Text is required for speech synthesis');
        }

        // Check for ElevenLabs API key
        AF_Custom_Utility_Settings__c settings = AF_Custom_Utility_Settings__c.getOrgDefaults();
        String elevenLabsKey = settings.ElevenLabs_API_Key__c;

        if (String.isBlank(elevenLabsKey)) {
            throw new AuraHandledException('ElevenLabs API key not configured. Please add it in Custom Settings > AF Custom Utility Settings.');
        }

        return synthesizeWithElevenLabs(text, voiceId, elevenLabsKey, voiceSettings);
    }

    /**
     * Direct ElevenLabs API call
     */
    private static String synthesizeWithElevenLabs(String text, String voiceId, String apiKey, Map<String, Decimal> voiceSettings) {
        AFCustomUtilityDebugLogger.startTiming('ElevenLabs API Call');

        try {
            // Use provided voice or default
            String voice = String.isNotBlank(voiceId) ? voiceId : DEFAULT_VOICE_ID;
            String endpoint = ELEVENLABS_API_URL + voice;

            // Extract voice settings with defaults
            Decimal stability = 0.5;
            Decimal similarity = 0.8;
            Decimal speed = 1.0;
            Decimal style = 0.0;

            if (voiceSettings != null) {
                stability = voiceSettings.get('stability') != null ? voiceSettings.get('stability') : 0.5;
                similarity = voiceSettings.get('similarity') != null ? voiceSettings.get('similarity') : 0.8;
                speed = voiceSettings.get('speed') != null ? voiceSettings.get('speed') : 1.0;
                style = voiceSettings.get('style') != null ? voiceSettings.get('style') : 0.0;
            }

            AFCustomUtilityDebugLogger.logInfo('ElevenLabs', 'Voice settings - stability: ' + stability + ', similarity: ' + similarity + ', speed: ' + speed + ', style: ' + style);

            // Build request body with all voice settings
            Map<String, Object> requestBody = new Map<String, Object>{
                'text' => text,
                'model_id' => DEFAULT_MODEL,
                'voice_settings' => new Map<String, Object>{
                    'stability' => stability,
                    'similarity_boost' => similarity,
                    'style' => style,
                    'use_speaker_boost' => true,
                    'speed' => speed
                }
            };

            HttpRequest req = new HttpRequest();
            req.setEndpoint(endpoint);
            req.setMethod('POST');
            req.setHeader('xi-api-key', apiKey);
            req.setHeader('Content-Type', 'application/json');
            req.setHeader('Accept', 'audio/mpeg');
            req.setBody(JSON.serialize(requestBody));
            req.setTimeout(30000); // 30 second timeout

            AFCustomUtilityDebugLogger.logInfo('ElevenLabs', 'Calling endpoint: ' + endpoint + ' (voice: ' + voice + ')');

            Http http = new Http();
            HttpResponse res = http.send(req);

            Long duration = AFCustomUtilityDebugLogger.endTiming('ElevenLabs API Call');
            AFCustomUtilityDebugLogger.logInfo('ElevenLabs', 'Response: ' + res.getStatusCode() + ' in ' + duration + ' ms');

            if (res.getStatusCode() == 200) {
                // ElevenLabs returns raw audio bytes
                Blob audioBlob = res.getBodyAsBlob();
                String base64Audio = EncodingUtil.base64Encode(audioBlob);

                Long totalDuration = AFCustomUtilityDebugLogger.endTiming('Speech Synthesis - Total');
                AFCustomUtilityDebugLogger.logInfo('ElevenLabs', 'SUCCESS! Audio size: ' + audioBlob.size() + ' bytes, total time: ' + totalDuration + ' ms');

                return base64Audio;
            } else {
                String errorBody = res.getBody();
                AFCustomUtilityDebugLogger.logError('ElevenLabs', 'Error ' + res.getStatusCode() + ': ' + errorBody, null);

                // Provide helpful error messages
                String errorMessage = 'ElevenLabs TTS failed: ' + res.getStatusCode();
                if (res.getStatusCode() == 401) {
                    errorMessage += ' - Invalid API key. Please check your ElevenLabs API key in Custom Settings.';
                } else if (res.getStatusCode() == 422) {
                    errorMessage += ' - Invalid request. Voice ID may be incorrect.';
                } else if (res.getStatusCode() == 429) {
                    errorMessage += ' - Rate limit exceeded. Please wait and try again.';
                }

                throw new AuraHandledException(errorMessage);
            }
        } catch (AuraHandledException e) {
            throw e;
        } catch (Exception e) {
            AFCustomUtilityDebugLogger.logError('ElevenLabs', 'Exception: ' + e.getMessage(), e);
            throw new AuraHandledException('ElevenLabs TTS error: ' + e.getMessage());
        }
    }

    /**
     * Get available ElevenLabs voices (for UI selection)
     * See: https://elevenlabs.io/docs/api-reference/voices/voice-library/get-shared
     */
    @AuraEnabled(cacheable=true)
    public static List<Map<String, String>> getAvailableVoices() {
        // Popular ElevenLabs voices - curated selection
        return new List<Map<String, String>>{
            // Female voices
            new Map<String, String>{'id' => 'EXAVITQu4vr4xnSDxMaL', 'name' => 'Bella', 'description' => 'Female • Clear & Friendly'},
            new Map<String, String>{'id' => '21m00Tcm4TlvDq8ikWAM', 'name' => 'Rachel', 'description' => 'Female • Calm & Professional'},
            new Map<String, String>{'id' => 'AZnzlk1XvdvUeBnXmlld', 'name' => 'Domi', 'description' => 'Female • Strong & Confident'},
            new Map<String, String>{'id' => 'MF3mGyEYCl7XYWbV9V6O', 'name' => 'Elli', 'description' => 'Female • Emotional & Warm'},
            new Map<String, String>{'id' => 'jBpfuIE2acCO8z3wKNLl', 'name' => 'Gigi', 'description' => 'Female • Energetic & Youthful'},
            new Map<String, String>{'id' => 'oWAxZDx7w5VEj9dCyTzz', 'name' => 'Grace', 'description' => 'Female • Warm & Welcoming'},
            new Map<String, String>{'id' => 'XrExE9yKIg1WjnnlVkGX', 'name' => 'Lily', 'description' => 'Female • Gentle & Soothing'},
            // Male voices
            new Map<String, String>{'id' => 'TxGEqnHWrfWFTfGW9XjX', 'name' => 'Josh', 'description' => 'Male • Deep & Authoritative'},
            new Map<String, String>{'id' => 'pNInz6obpgDQGcFmaJgB', 'name' => 'Adam', 'description' => 'Male • Deep & Professional'},
            new Map<String, String>{'id' => 'VR6AewLTigWG4xSOukaG', 'name' => 'Arnold', 'description' => 'Male • Crisp & Clear'},
            new Map<String, String>{'id' => 'yoZ06aMxZJJ28mfd3POQ', 'name' => 'Sam', 'description' => 'Male • Dynamic & Engaging'},
            new Map<String, String>{'id' => 'ErXwobaYiN019PkySvjV', 'name' => 'Antoni', 'description' => 'Male • Well-Rounded & Smooth'},
            new Map<String, String>{'id' => 'ODq5zmih8GrVes37Dizd', 'name' => 'Patrick', 'description' => 'Male • Friendly & Conversational'},
            new Map<String, String>{'id' => 'ZQe5CZNOzWyzPSCn5a3c', 'name' => 'James', 'description' => 'Male • British & Refined'},
            // Character voices
            new Map<String, String>{'id' => 'GBv7mTt0atIp3Br8iCZE', 'name' => 'Thomas', 'description' => 'Male • Calm & Storyteller'},
            new Map<String, String>{'id' => 'ThT5KcBeYPX3keUQqHPh', 'name' => 'Dorothy', 'description' => 'Female • Pleasant & Helpful'}
        };
    }

    /**
     * Get ElevenLabs config for WebSocket STT
     * Returns API key and WebSocket endpoint for real-time transcription
     */
    @AuraEnabled(cacheable=false)
    public static Map<String, String> getElevenLabsSTTConfig() {
        try {
            AF_Custom_Utility_Settings__c settings = AF_Custom_Utility_Settings__c.getOrgDefaults();
            String apiKey = settings.ElevenLabs_API_Key__c;

            if (String.isBlank(apiKey)) {
                throw new AuraHandledException('ElevenLabs API key not configured. Please add it in Custom Settings.');
            }

            return new Map<String, String>{
                'apiKey' => apiKey,
                'wsEndpoint' => 'wss://api.elevenlabs.io/v1/speech-to-text',
                'model' => 'scribe_v1'
            };
        } catch (AuraHandledException e) {
            throw e;
        } catch (Exception e) {
            throw new AuraHandledException('Failed to get ElevenLabs STT config: ' + e.getMessage());
        }
    }

    /**
     * Check if ElevenLabs is configured
     */
    @AuraEnabled(cacheable=true)
    public static Boolean isElevenLabsConfigured() {
        try {
            AF_Custom_Utility_Settings__c settings = AF_Custom_Utility_Settings__c.getOrgDefaults();
            return String.isNotBlank(settings.ElevenLabs_API_Key__c);
        } catch (Exception e) {
            return false;
        }
    }
}
