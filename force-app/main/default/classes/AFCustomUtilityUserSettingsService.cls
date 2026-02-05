/**
 * Service class for managing Agentforce Custom Utility user settings
 * Uses hierarchical custom settings for user-level preferences with org defaults
 */
public with sharing class AFCustomUtilityUserSettingsService {
    
    /**
     * Get current user's settings (or org defaults if no user settings exist)
     */
    @AuraEnabled(cacheable=false)
    public static UserSettingsWrapper getUserSettings() {
        AF_Custom_Utility_User_Settings__c settings = AF_Custom_Utility_User_Settings__c.getInstance();
        
        UserSettingsWrapper wrapper = new UserSettingsWrapper();
        
        if (settings != null && settings.Id != null) {
            // User has custom settings
            wrapper.selectedVoiceId = settings.Selected_Voice_Id__c;
            wrapper.voiceStability = settings.Voice_Stability__c != null ? Integer.valueOf(settings.Voice_Stability__c) : 50;
            wrapper.voiceSimilarity = settings.Voice_Similarity__c != null ? Integer.valueOf(settings.Voice_Similarity__c) : 80;
            wrapper.voiceSpeedUI = settings.Voice_Speed__c != null ? Integer.valueOf(settings.Voice_Speed__c) : 50;
            wrapper.voiceStyle = settings.Voice_Style__c != null ? Integer.valueOf(settings.Voice_Style__c) : 20;
            wrapper.voiceVerbosity = settings.Voice_Verbosity__c != null ? settings.Voice_Verbosity__c : 'balanced';
            wrapper.voiceTone = settings.Voice_Tone__c != null ? settings.Voice_Tone__c : 'friendly';
            wrapper.useElevenLabsSTT = settings.Use_ElevenLabs_STT__c;
            wrapper.enableSummarization = settings.Enable_Summarization__c;
            wrapper.autoNavigateRecords = settings.Auto_Navigate_Records__c;
            wrapper.defaultInteractionMode = settings.Default_Interaction_Mode__c;
        } else {
            // Return defaults
            wrapper.selectedVoiceId = 'EXAVITQu4vr4xnSDxMaL'; // Bella
            wrapper.voiceStability = 50;
            wrapper.voiceSimilarity = 80;
            wrapper.voiceSpeedUI = 50; // Maps to 1.0x speed
            wrapper.voiceStyle = 20;
            wrapper.voiceVerbosity = 'balanced';
            wrapper.voiceTone = 'friendly';
            wrapper.useElevenLabsSTT = true;
            wrapper.enableSummarization = true;
            wrapper.autoNavigateRecords = false;
            wrapper.defaultInteractionMode = 'text';
        }
        
        return wrapper;
    }
    
    /**
     * Save user settings
     */
    @AuraEnabled
    public static void saveUserSettings(String settingsJson) {
        try {
            UserSettingsWrapper wrapper = (UserSettingsWrapper) JSON.deserialize(settingsJson, UserSettingsWrapper.class);
            
            // Get existing user settings or create new
            AF_Custom_Utility_User_Settings__c settings = AF_Custom_Utility_User_Settings__c.getInstance(UserInfo.getUserId());
            
            if (settings == null || settings.Id == null) {
                // Create new user-level settings
                settings = new AF_Custom_Utility_User_Settings__c(
                    SetupOwnerId = UserInfo.getUserId()
                );
            }
            
            // Update values
            settings.Selected_Voice_Id__c = wrapper.selectedVoiceId;
            settings.Voice_Stability__c = wrapper.voiceStability;
            settings.Voice_Similarity__c = wrapper.voiceSimilarity;
            settings.Voice_Speed__c = wrapper.voiceSpeedUI;
            settings.Voice_Style__c = wrapper.voiceStyle;
            settings.Voice_Verbosity__c = wrapper.voiceVerbosity;
            settings.Voice_Tone__c = wrapper.voiceTone;
            settings.Use_ElevenLabs_STT__c = wrapper.useElevenLabsSTT;
            settings.Enable_Summarization__c = wrapper.enableSummarization;
            settings.Auto_Navigate_Records__c = wrapper.autoNavigateRecords;
            settings.Default_Interaction_Mode__c = wrapper.defaultInteractionMode;
            
            upsert settings;
            
        } catch (Exception e) {
            throw new AuraHandledException('Failed to save settings: ' + e.getMessage());
        }
    }
    
    /**
     * Save a single setting (for real-time updates)
     */
    @AuraEnabled
    public static void saveSingleSetting(String settingName, String settingValue) {
        try {
            // Get existing user settings or create new
            AF_Custom_Utility_User_Settings__c settings = AF_Custom_Utility_User_Settings__c.getInstance(UserInfo.getUserId());
            
            if (settings == null || settings.Id == null) {
                // Create new user-level settings with defaults
                settings = new AF_Custom_Utility_User_Settings__c(
                    SetupOwnerId = UserInfo.getUserId(),
                    Selected_Voice_Id__c = 'EXAVITQu4vr4xnSDxMaL',
                    Voice_Stability__c = 50,
                    Voice_Similarity__c = 80,
                    Voice_Speed__c = 50,
                    Voice_Style__c = 20,
                    Voice_Verbosity__c = 'balanced',
                    Voice_Tone__c = 'friendly',
                    Use_ElevenLabs_STT__c = true,
                    Enable_Summarization__c = true,
                    Auto_Navigate_Records__c = false,
                    Default_Interaction_Mode__c = 'text'
                );
            }
            
            // Update the specific setting
            switch on settingName {
                when 'selectedVoiceId' {
                    settings.Selected_Voice_Id__c = settingValue;
                }
                when 'voiceStability' {
                    settings.Voice_Stability__c = Decimal.valueOf(settingValue);
                }
                when 'voiceSimilarity' {
                    settings.Voice_Similarity__c = Decimal.valueOf(settingValue);
                }
                when 'voiceSpeedUI' {
                    settings.Voice_Speed__c = Decimal.valueOf(settingValue);
                }
                when 'voiceStyle' {
                    settings.Voice_Style__c = Decimal.valueOf(settingValue);
                }
                when 'voiceVerbosity' {
                    settings.Voice_Verbosity__c = settingValue;
                }
                when 'voiceTone' {
                    settings.Voice_Tone__c = settingValue;
                }
                when 'useElevenLabsSTT' {
                    settings.Use_ElevenLabs_STT__c = Boolean.valueOf(settingValue);
                }
                when 'enableSummarization' {
                    settings.Enable_Summarization__c = Boolean.valueOf(settingValue);
                }
                when 'autoNavigateRecords' {
                    settings.Auto_Navigate_Records__c = Boolean.valueOf(settingValue);
                }
                when 'defaultInteractionMode' {
                    settings.Default_Interaction_Mode__c = settingValue;
                }
                when else {
                    throw new AuraHandledException('Unknown setting: ' + settingName);
                }
            }
            
            upsert settings;
            
        } catch (AuraHandledException e) {
            throw e;
        } catch (Exception e) {
            throw new AuraHandledException('Failed to save setting: ' + e.getMessage());
        }
    }
    
    /**
     * Wrapper class for user settings
     */
    public class UserSettingsWrapper {
        @AuraEnabled public String selectedVoiceId;
        @AuraEnabled public Integer voiceStability;
        @AuraEnabled public Integer voiceSimilarity;
        @AuraEnabled public Integer voiceSpeedUI;
        @AuraEnabled public Integer voiceStyle;
        @AuraEnabled public String voiceVerbosity;
        @AuraEnabled public String voiceTone;
        @AuraEnabled public Boolean useElevenLabsSTT;
        @AuraEnabled public Boolean enableSummarization;
        @AuraEnabled public Boolean autoNavigateRecords;
        @AuraEnabled public String defaultInteractionMode;
    }
}


