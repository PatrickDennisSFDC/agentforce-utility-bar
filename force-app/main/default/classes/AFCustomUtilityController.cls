public with sharing class AFCustomUtilityController {
    
    /**
     * Get available AI agents
     */
    @AuraEnabled(cacheable=true)
    public static List<AgentWrapper> getAvailableAgents() {
        List<AgentWrapper> agents = new List<AgentWrapper>();
        
        try {
            // Query BotVersion for Active InternalCopilot agents
            List<BotVersion> botVersions = [
                SELECT Id, DeveloperName, BotDefinition.Type, BotDefinition.Description, 
                       BotDefinition.MasterLabel, BotDefinition.DeveloperName, BotDefinition.AgentTemplate, 
                       Status, BotDefinitionId 
                FROM BotVersion 
                WHERE Status = 'Active' AND BotDefinition.Type = 'InternalCopilot'
                ORDER BY BotDefinition.MasterLabel
                LIMIT 100
            ];
            
            for (BotVersion botVersion : botVersions) {
                AgentWrapper wrapper = new AgentWrapper();
                // Use BotDefinition DeveloperName as base agent API name
                String agentApiName = String.isNotBlank(botVersion.BotDefinition.DeveloperName) 
                    ? botVersion.BotDefinition.DeveloperName 
                    : botVersion.BotDefinitionId;
                
                // Use BotVersion DeveloperName for version (if available)
                // Format: Bot.DeveloperName@BotVersion.DeveloperName or Bot.DeveloperName@1.0.0
                String version = String.isNotBlank(botVersion.DeveloperName) 
                    ? botVersion.DeveloperName 
                    : '1.0.0';
                
                wrapper.id = agentApiName;
                wrapper.name = botVersion.BotDefinition.MasterLabel;
                wrapper.description = botVersion.BotDefinition.Description != null ? 
                    botVersion.BotDefinition.Description : botVersion.DeveloperName;
                wrapper.botDefinitionId = botVersion.BotDefinitionId; // Store for reference
                wrapper.apiName = agentApiName; // Agent API Name for Invocable Actions
                wrapper.version = version; // BotVersion DeveloperName for version handling
                agents.add(wrapper);
            }
        } catch (Exception e) {
            System.debug('Error getting agents: ' + e.getMessage());
            throw new AuraHandledException('Failed to load agents: ' + e.getMessage());
        }
        
        return agents;
    }
    
    /**
     * Start agent session with record context
     */
    @AuraEnabled
    public static SessionResponse startAgentSession(String agentId, Boolean bypassUser, String recordId, String objectApiName, String pageType, String agentVersion) {
        try {
            System.debug('startAgentSession called - Agent ID: ' + agentId + ', Version: ' + agentVersion);
            
            if (String.isBlank(agentId)) {
                throw new AuraHandledException('Agent ID is required');
            }
            
            // Get the agent API name (DeveloperName) from BotDefinition
            String agentApiName = getAgentApiName(agentId);
            if (String.isBlank(agentApiName)) {
                // Fallback: use agentId if we can't find the API name
                agentApiName = agentId;
            }
            
            // Construct full agent name with version
            // Normalize version to semantic version format first
            String normalizedVersion = normalizeVersion(agentVersion);
            String fullAgentName = agentApiName;
            
            if (!agentApiName.contains('@') && !agentApiName.contains('.')) {
                // No version in agentApiName, add it
                fullAgentName = agentApiName + '@' + normalizedVersion;
            } else if (agentApiName.contains('@')) {
                // Already has @, but let's normalize the version part
                String[] parts = agentApiName.split('@');
                if (parts.size() == 2) {
                    String versionPart = normalizeVersion(parts[1]);
                    fullAgentName = parts[0] + '@' + versionPart;
                } else {
                    // Use the normalized version
                    fullAgentName = agentApiName + '@' + normalizedVersion;
                }
            }
            // If agentApiName already contains version info, it will be normalized in AFCustomUtilityAgentService
            
            // Get record context
            AFCustomUtilityRecordContextService.RecordContextWrapper context = null;
            try {
                if (String.isNotBlank(pageType)) {
                    context = AFCustomUtilityRecordContextService.getContextForAgent(recordId, objectApiName, pageType);
                }
            } catch (Exception contextError) {
                System.debug('Error getting context (continuing without it): ' + contextError.getMessage());
                // Continue without context - fail silently
            }
            
            // Create service with full agent name (including version)
            AFCustomUtilityAgentService agentService = new AFCustomUtilityAgentService(fullAgentName);
            SessionResponse response = agentService.startSession(agentId, bypassUser != null ? bypassUser : false, context);
            
            // Include agent API name in response for client-side caching
            response.agentApiName = fullAgentName;
            
            System.debug('Session started successfully - Session ID: ' + response.sessionId + ', Full Agent Name: ' + fullAgentName);
            return response;
        } catch (Exception e) {
            System.debug('Error starting session: ' + e.getMessage());
            System.debug('Stack trace: ' + e.getStackTraceString());
            throw new AuraHandledException('Failed to start session: ' + e.getMessage());
        }
    }
    
    /**
     * Normalize version string to semantic version format (MAJOR.MINOR.PATCH)
     */
    private static String normalizeVersion(String version) {
        if (String.isBlank(version)) {
            return '1.0.0';
        }
        
        // Remove leading 'v' if present
        version = version.trim();
        if (version.startsWithIgnoreCase('v')) {
            version = version.substring(1);
        }
        
        // Split by dots to get version parts
        String[] parts = version.split('\\.');
        
        // Ensure we have at least 3 parts (MAJOR.MINOR.PATCH)
        String major = parts.size() > 0 && String.isNotBlank(parts[0]) ? parts[0] : '1';
        String minor = parts.size() > 1 && String.isNotBlank(parts[1]) ? parts[1] : '0';
        String patch = parts.size() > 2 && String.isNotBlank(parts[2]) ? parts[2] : '0';
        
        // Validate that all parts are numeric
        try {
            Integer.valueOf(major);
            Integer.valueOf(minor);
            Integer.valueOf(patch);
        } catch (Exception e) {
            // If any part is not numeric, default to 1.0.0
            System.debug('WARNING: Invalid version format detected: ' + version + ', defaulting to 1.0.0');
            return '1.0.0';
        }
        
        return major + '.' + minor + '.' + patch;
    }
    
    /**
     * Get agent API name (DeveloperName) from BotDefinition
     */
    private static String getAgentApiName(String agentId) {
        try {
            // Try to query BotDefinition by ID to get DeveloperName
            List<BotDefinition> botDefs = [
                SELECT DeveloperName
                FROM BotDefinition
                WHERE Id = :agentId
                LIMIT 1
            ];
            
            if (!botDefs.isEmpty() && String.isNotBlank(botDefs[0].DeveloperName)) {
                return botDefs[0].DeveloperName;
            }
            
            // Fallback: try querying BotVersion to find the BotDefinition
            List<BotVersion> botVersions = [
                SELECT BotDefinition.DeveloperName
                FROM BotVersion
                WHERE BotDefinitionId = :agentId
                LIMIT 1
            ];
            
            if (!botVersions.isEmpty() && botVersions[0].BotDefinition != null && 
                String.isNotBlank(botVersions[0].BotDefinition.DeveloperName)) {
                return botVersions[0].BotDefinition.DeveloperName;
            }
        } catch (Exception e) {
            System.debug('Error getting agent API name: ' + e.getMessage());
        }
        
        return null;
    }
    
    /**
     * Send message to agent using compact payload
     */
    @AuraEnabled
    public static MessageResponse sendAgentMessage(String payloadJson) {
        try {
            System.debug('=== Agentforce Custom Utility sendAgentMessage START ===');
            System.debug('Payload JSON received: ' + (payloadJson != null ? payloadJson.substring(0, Math.min(500, payloadJson.length())) : 'NULL'));
            
            if (String.isBlank(payloadJson)) {
                System.debug('ERROR: Payload JSON is null or blank');
                throw new AuraHandledException('Message payload is required');
            }
            
            // Deserialize JSON to MessagePayload
            MessagePayload payload;
            try {
                payload = (MessagePayload) JSON.deserialize(payloadJson, MessagePayload.class);
                System.debug('Payload deserialized successfully');
            } catch (Exception deserializeEx) {
                System.debug('ERROR deserializing payload: ' + deserializeEx.getMessage());
                System.debug('Stack trace: ' + deserializeEx.getStackTraceString());
                throw new AuraHandledException('Invalid payload format: ' + deserializeEx.getMessage());
            }
            
            if (payload == null) {
                System.debug('ERROR: Deserialized payload is null');
                throw new AuraHandledException('Message payload is required');
            }
            
            // Validate required fields
            if (String.isBlank(payload.userMessage)) {
                throw new AuraHandledException('User message is required');
            }
            
            if (String.isBlank(payload.agentId)) {
                throw new AuraHandledException('Agent ID is required');
            }
            
            // Safe logging with null checks
            System.debug('SessionId: ' + (payload.sessionId != null ? payload.sessionId : 'null'));
            System.debug('Message: ' + (payload.userMessage != null ? payload.userMessage.substring(0, Math.min(100, payload.userMessage.length())) : 'null'));
            System.debug('SequenceId: ' + (payload.sequenceId != null ? String.valueOf(payload.sequenceId) : 'null'));
            System.debug('AgentId: ' + payload.agentId);
            System.debug('AgentApiName (provided): ' + (payload.agentApiName != null ? payload.agentApiName : 'null'));
            
            // Safe context logging
            if (payload.context != null) {
                System.debug('Context - RecordId: ' + (payload.context.recordId != null ? payload.context.recordId : 'null'));
                System.debug('Context - ObjectApiName: ' + (payload.context.objectApiName != null ? payload.context.objectApiName : 'null'));
                System.debug('Context - PageType: ' + (payload.context.pageType != null ? payload.context.pageType : 'null'));
            } else {
                System.debug('Context: null');
            }
            
            // Use provided agentApiName if available (cached from session start), otherwise look it up
            String apiName = payload.agentApiName;
            if (String.isBlank(apiName)) {
                System.debug('AgentApiName not provided, looking up...');
                apiName = getAgentApiName(payload.agentId);
                if (String.isBlank(apiName)) {
                    System.debug('Could not find API name, using AgentId as fallback');
                    apiName = payload.agentId;
                }
            }
            System.debug('Final AgentApiName to use: ' + apiName);
            
            // Get record context if available
            AFCustomUtilityRecordContextService.RecordContextWrapper context = null;
            try {
                if (payload.context != null && String.isNotBlank(payload.context.pageType)) {
                    System.debug('Fetching context...');
                    context = AFCustomUtilityRecordContextService.getContextForAgent(
                        payload.context.recordId, 
                        payload.context.objectApiName, 
                        payload.context.pageType
                    );
                    System.debug('Context fetched - PageType: ' + (context != null ? context.pageType : 'null'));
                }
            } catch (Exception contextError) {
                System.debug('Error getting context (continuing without it): ' + contextError.getMessage());
                System.debug('Context error stack: ' + contextError.getStackTraceString());
            }
            
            // Create service with agent API name for Invocable Actions
            System.debug('Creating AFCustomUtilityAgentService with API name: ' + apiName);
            AFCustomUtilityAgentService agentService = new AFCustomUtilityAgentService(apiName);
            
            // Safe parameter passing with null checks
            String sessionIdParam = payload.sessionId; // Can be null on first call
            String messageParam = payload.userMessage;
            Integer sequenceIdParam = payload.sequenceId != null ? payload.sequenceId : 0;
            
            System.debug('Calling agentService.sendSynchronousMessage with: sessionId=' + (sessionIdParam != null ? sessionIdParam : 'null') + ', message length=' + messageParam.length() + ', sequenceId=' + sequenceIdParam);
            
            MessageResponse response = agentService.sendSynchronousMessage(
                sessionIdParam, 
                messageParam, 
                sequenceIdParam, 
                context
            );
            
            System.debug('Agent service call completed');
            System.debug('Response has messages: ' + (response != null && response.messages != null ? response.messages.size() : 0));
            
            System.debug('=== Agentforce Custom Utility sendAgentMessage END ===');
            return response;
            
        } catch (AuraHandledException e) {
            // Re-throw AuraHandledException as-is
            System.debug('=== Agentforce Custom Utility sendAgentMessage AuraHandledException ===');
            System.debug('Error message: ' + e.getMessage());
            System.debug('=== END AuraHandledException ===');
            throw e;
        } catch (Exception e) {
            System.debug('=== Agentforce Custom Utility sendAgentMessage ERROR ===');
            System.debug('Error message: ' + e.getMessage());
            System.debug('Error type: ' + e.getTypeName());
            System.debug('Error stack: ' + e.getStackTraceString());
            System.debug('Cause: ' + (e.getCause() != null ? e.getCause().getMessage() : 'null'));
            
            // Log line number if available
            if (e.getStackTraceString() != null) {
                System.debug('Stack trace: ' + e.getStackTraceString());
            }
            
            System.debug('=== END ERROR ===');
            throw new AuraHandledException('Failed to send message: ' + e.getMessage() + ' (Type: ' + e.getTypeName() + ')');
        }
    }
    
    /**
     * End agent session
     */
    @AuraEnabled
    public static void endAgentSession(String sessionId) {
        try {
            AFCustomUtilityAgentService agentService = new AFCustomUtilityAgentService();
            agentService.endSession(sessionId);
        } catch (Exception e) {
            System.debug('Error ending session: ' + e.getMessage());
            throw new AuraHandledException('Failed to end session: ' + e.getMessage());
        }
    }
    
    /**
     * Get current configuration
     */
    @AuraEnabled(cacheable=true)
    public static AFCustomUtilityConfigService.ConfigurationWrapper getConfiguration() {
        return AFCustomUtilityConfigService.getConfiguration();
    }
    
    /**
     * Get agent metadata for caching
     */
    @AuraEnabled(cacheable=true)
    public static AgentMetadataWrapper getAgentMetadata(String agentId) {
        try {
            // Try to query BotVersion with BotDefinition to get complete metadata
            List<BotVersion> botVersions = [
                SELECT Id, DeveloperName, BotDefinition.DeveloperName, 
                       BotDefinition.MasterLabel, Status, BotDefinitionId
                FROM BotVersion
                WHERE (BotDefinitionId = :agentId OR BotDefinition.DeveloperName = :agentId) 
                      AND Status = 'Active'
                LIMIT 1
            ];
            
            if (botVersions.isEmpty()) {
                // Fallback: try querying by BotDefinition directly
                List<BotDefinition> botDefs = [
                    SELECT DeveloperName, MasterLabel
                    FROM BotDefinition
                    WHERE Id = :agentId OR DeveloperName = :agentId
                    LIMIT 1
                ];
                
                if (botDefs.isEmpty()) {
                    throw new AuraHandledException('Agent not found');
                }
                
                AgentMetadataWrapper metadata = new AgentMetadataWrapper();
                metadata.agentApiName = botDefs[0].DeveloperName;
                metadata.version = '1.0.0'; // Default version
                metadata.fullName = metadata.agentApiName + '@' + metadata.version;
                
                return metadata;
            }
            
            BotVersion bv = botVersions[0];
            AgentMetadataWrapper metadata = new AgentMetadataWrapper();
            metadata.agentApiName = bv.BotDefinition.DeveloperName;
            metadata.version = String.isNotBlank(bv.DeveloperName) ? bv.DeveloperName : '1.0.0';
            metadata.fullName = metadata.agentApiName + '@' + metadata.version;
            
            return metadata;
        } catch (Exception e) {
            System.debug('Error getting agent metadata: ' + e.getMessage());
            throw new AuraHandledException('Failed to get agent metadata: ' + e.getMessage());
        }
    }
    
    /**
     * Wrapper classes
     */
    public class AgentWrapper {
        @AuraEnabled public String id;
        @AuraEnabled public String name;
        @AuraEnabled public String description;
        @AuraEnabled public String botDefinitionId; // For debugging/fallback
        @AuraEnabled public String apiName; // Agent API Name for Invocable Actions
        @AuraEnabled public String version; // BotVersion DeveloperName for version handling
    }
    
    public class SessionResponse {
        @AuraEnabled public String sessionId;
        @AuraEnabled public String agentApiName; // Return agent API name for caching
    }
    
    public class MessageResponse {
        @AuraEnabled public List<MessageWrapper> messages;
        @AuraEnabled public String sessionId; // Session ID returned from the action
        
        public MessageResponse() {
            this.messages = new List<MessageWrapper>();
        }
    }
    
    public class MessageWrapper {
        @AuraEnabled public String type;
        @AuraEnabled public String text;
        @AuraEnabled public String content;
    }
    
    public class AgentMetadataWrapper {
        @AuraEnabled public String agentApiName;
        @AuraEnabled public String version;
        @AuraEnabled public String fullName;
    }
    
    /**
     * Compact message payload for sending to agent
     */
    public class MessagePayload {
        @AuraEnabled public String userMessage;
        @AuraEnabled public String sessionId;
        @AuraEnabled public Integer sequenceId;
        @AuraEnabled public String agentId;
        @AuraEnabled public String agentApiName;
        @AuraEnabled public ContextPayload context;
        
        // No-arg constructor for deserialization
        public MessagePayload() {
            // Context will be initialized if provided, otherwise null is OK
        }
    }
    
    public class ContextPayload {
        @AuraEnabled public String recordId;
        @AuraEnabled public String objectApiName;
        @AuraEnabled public String pageType;
    }
}

