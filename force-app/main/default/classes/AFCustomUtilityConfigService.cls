/**
 * Configuration Service for Agentforce Custom Utility
 *
 * Manages component configuration via hierarchical custom settings.
 *
 * Created by Patrick Dennis and Claude
 */
public with sharing class AFCustomUtilityConfigService {

    /**
     * Get current configuration from Custom Settings (Hierarchy)
     * Hierarchy settings allow org-wide defaults that can be overridden per user/profile
     * Uses getOrgDefaults() to get the org-wide default record
     * Not cacheable to ensure fresh data after saves
     */
    @AuraEnabled(cacheable=false)
    public static ConfigurationWrapper getConfiguration() {
        ConfigurationWrapper config = new ConfigurationWrapper();

        try {
            // Get org-wide default
            AF_Custom_Utility_Settings__c settings = AF_Custom_Utility_Settings__c.getOrgDefaults();

            // Check if record exists (Id will be null if no record was created yet)
            if (settings != null && settings.Id != null) {
                config.enabled = settings.Enabled__c == true;
                config.id = settings.Id;
            } else {
                // No settings record exists yet - return defaults
                config.enabled = false;
                config.id = null;
            }
        } catch (Exception e) {
            System.debug('Error reading configuration: ' + e.getMessage());
            // Return default values on error
            config.enabled = false;
            config.id = null;
        }

        return config;
    }

    /**
     * Save configuration to Custom Settings
     * Creates or updates the org-wide default record
     */
    @AuraEnabled
    public static void saveConfiguration(Boolean enabled, String connectedAppId) {
        try {
            // Get org-wide default
            AF_Custom_Utility_Settings__c settings = AF_Custom_Utility_Settings__c.getOrgDefaults();

            // Set values
            settings.Enabled__c = enabled != null ? enabled : false;

            // If no Id exists, this is a new record - set SetupOwnerId to org
            if (settings.Id == null) {
                settings.SetupOwnerId = UserInfo.getOrganizationId();
            }

            // Upsert will create if Id is null, update if Id exists
            upsert settings;

        } catch (Exception e) {
            System.debug('Error saving configuration: ' + e.getMessage());
            throw new AuraHandledException('Failed to save configuration: ' + e.getMessage());
        }
    }

    /**
     * Check if Agentforce Custom Utility is enabled
     * Helper method for other services
     */
    public static Boolean isEnabled() {
        ConfigurationWrapper config = getConfiguration();
        return config.enabled;
    }

    /**
     * Wrapper class for configuration
     */
    public class ConfigurationWrapper {
        @AuraEnabled public Boolean enabled;
        @AuraEnabled public String id;
    }
}
