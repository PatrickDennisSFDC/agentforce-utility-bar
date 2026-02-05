/**
 * Summarization Service for Agentforce Custom Utility
 * 
 * Uses Salesforce Models API (Einstein LLM Gateway) to summarize long text
 * for voice-over purposes. When an agent response is too long to read aloud,
 * this service creates a concise summary for TTS while the full text is displayed.
 * 
 * Prerequisites:
 * - Einstein GPT or Models API enabled in the org
 * - User has appropriate permissions for AI services
 */
public with sharing class AFCustomUtilitySummarizationService {
    
    // Threshold in characters - responses longer than this will be summarized for TTS
    private static final Integer DEFAULT_SUMMARIZATION_THRESHOLD = 500;
    
    // Maximum summary length for TTS (keeps voiceover concise)
    private static final Integer MAX_SUMMARY_LENGTH = 200;
    
    // Models API endpoint (Einstein LLM Gateway)
    private static final String MODELS_API_ENDPOINT = '/services/data/v60.0/einstein/llm/prompt/generations';
    
    /**
     * Check if text should be summarized based on length
     * 
     * @param text The text to check
     * @return true if text exceeds summarization threshold
     */
    @AuraEnabled(cacheable=false)
    public static Boolean shouldSummarize(String text) {
        if (String.isBlank(text)) return false;
        
        AF_Custom_Utility_Settings__c settings = AF_Custom_Utility_Settings__c.getOrgDefaults();
        Integer threshold = settings.Summarization_Threshold__c != null 
            ? Integer.valueOf(settings.Summarization_Threshold__c) 
            : DEFAULT_SUMMARIZATION_THRESHOLD;
        
        return text.length() > threshold;
    }
    
    /**
     * Get the summarization threshold setting
     * 
     * @return Character count threshold for summarization
     */
    @AuraEnabled(cacheable=true)
    public static Integer getSummarizationThreshold() {
        AF_Custom_Utility_Settings__c settings = AF_Custom_Utility_Settings__c.getOrgDefaults();
        return settings.Summarization_Threshold__c != null 
            ? Integer.valueOf(settings.Summarization_Threshold__c) 
            : DEFAULT_SUMMARIZATION_THRESHOLD;
    }
    
    /**
     * Check if summarization is enabled
     * 
     * @return true if summarization feature is enabled
     */
    @AuraEnabled(cacheable=true)
    public static Boolean isSummarizationEnabled() {
        AF_Custom_Utility_Settings__c settings = AF_Custom_Utility_Settings__c.getOrgDefaults();
        // Default to true if not explicitly disabled
        return settings.Enable_Summarization__c != false;
    }
    
    /**
     * Summarize text for voice-over using the Models API
     * Creates a natural, conversational summary suitable for TTS
     * 
     * @param text The full text to summarize
     * @return A concise summary for voice-over
     */
    @AuraEnabled(cacheable=false)
    public static String summarizeForVoiceOver(String text) {
        if (String.isBlank(text)) {
            return '';
        }
        
        // If text is short enough, no need to summarize
        if (!shouldSummarize(text)) {
            return text;
        }
        
        try {
            // Build the summarization prompt
            String prompt = buildSummarizationPrompt(text);
            
            // Call the Models API
            String summary = callModelsAPI(prompt);
            
            if (String.isNotBlank(summary)) {
                AFCustomUtilityDebugLogger.logInfo('Summarization', 'Generated summary: ' + summary.length() + ' chars from ' + text.length() + ' chars');
                return summary;
            }
            
            // Fallback: return truncated text with ellipsis
            return truncateForVoiceOver(text);
            
        } catch (Exception e) {
            AFCustomUtilityDebugLogger.logError('Summarization', 'Failed to summarize', e);
            // Fallback: return truncated text
            return truncateForVoiceOver(text);
        }
    }
    
    /**
     * Build the summarization prompt for the LLM
     */
    private static String buildSummarizationPrompt(String text) {
        return 'You are a helpful assistant creating voice-over summaries. ' +
               'Summarize the following text in a natural, conversational way for text-to-speech. ' +
               'Start with a phrase like "Here\'s what I found:" or "In summary:" or "The key points are:". ' +
               'Keep the summary under 2-3 sentences and focus on the most important information. ' +
               'Do not use bullet points, lists, or special formatting - just natural speech.\n\n' +
               'Text to summarize:\n' + text;
    }
    
    /**
     * Call the Salesforce Models API for text generation
     */
    private static String callModelsAPI(String prompt) {
        try {
            // Get the session ID for authentication
            String sessionId = UserInfo.getSessionId();
            String baseUrl = URL.getOrgDomainUrl().toExternalForm();
            
            HttpRequest req = new HttpRequest();
            req.setEndpoint(baseUrl + MODELS_API_ENDPOINT);
            req.setMethod('POST');
            req.setHeader('Authorization', 'Bearer ' + sessionId);
            req.setHeader('Content-Type', 'application/json');
            req.setTimeout(30000); // 30 second timeout
            
            // Build request body for Models API
            Map<String, Object> requestBody = new Map<String, Object>{
                'promptTextorId' => prompt,
                'provider' => 'OpenAI',
                'additionalConfig' => new Map<String, Object>{
                    'maxTokens' => 150,
                    'temperature' => 0.3,
                    'applicationName' => 'Agentforce Custom Utility'
                }
            };
            
            req.setBody(JSON.serialize(requestBody));
            
            Http http = new Http();
            HttpResponse res = http.send(req);
            
            if (res.getStatusCode() == 200 || res.getStatusCode() == 201) {
                Map<String, Object> response = (Map<String, Object>) JSON.deserializeUntyped(res.getBody());
                
                // Extract the generated text from response
                if (response.containsKey('generations')) {
                    List<Object> generations = (List<Object>) response.get('generations');
                    if (!generations.isEmpty()) {
                        Map<String, Object> generation = (Map<String, Object>) generations[0];
                        if (generation.containsKey('text')) {
                            return String.valueOf(generation.get('text')).trim();
                        }
                    }
                }
                
                // Alternative response format
                if (response.containsKey('generatedText')) {
                    return String.valueOf(response.get('generatedText')).trim();
                }
            } else {
                AFCustomUtilityDebugLogger.logWarning('Models API', 'API call failed: ' + res.getStatusCode() + ' - ' + res.getBody());
            }
            
        } catch (Exception e) {
            AFCustomUtilityDebugLogger.logError('Models API', 'Exception calling Models API', e);
        }
        
        return null;
    }
    
    /**
     * Fallback: Truncate text for voice-over when summarization fails
     */
    private static String truncateForVoiceOver(String text) {
        if (String.isBlank(text)) return '';
        
        // Try to find a natural break point (end of sentence)
        Integer maxLength = MAX_SUMMARY_LENGTH;
        if (text.length() <= maxLength) {
            return text;
        }
        
        // Find the last sentence ending before maxLength
        String truncated = text.substring(0, maxLength);
        Integer lastPeriod = truncated.lastIndexOf('. ');
        Integer lastExclaim = truncated.lastIndexOf('! ');
        Integer lastQuestion = truncated.lastIndexOf('? ');
        
        Integer breakPoint = Math.max(Math.max(lastPeriod, lastExclaim), lastQuestion);
        
        if (breakPoint > maxLength / 2) {
            // Good break point found
            return 'Here\'s a brief summary: ' + text.substring(0, breakPoint + 1);
        }
        
        // No good break point, just truncate with intro
        return 'Here\'s a brief summary: ' + truncated.trim() + '...';
    }
    
    /**
     * Alternative: Use ConnectApi for Einstein GPT (if available)
     * This is a backup method using the Connect API
     */
    @AuraEnabled(cacheable=false)
    public static String summarizeWithConnectApi(String text) {
        if (String.isBlank(text) || !shouldSummarize(text)) {
            return text;
        }
        
        try {
            // Try using Connect API for Einstein Generative AI
            // This requires the Einstein GPT feature to be enabled
            
            // Build a simpler prompt for Connect API
            String prompt = 'Summarize this for voice-over in 2 sentences: ' + text;
            
            // Attempt to use the models API through a different approach
            return callModelsApiV2(prompt);
            
        } catch (Exception e) {
            AFCustomUtilityDebugLogger.logError('Connect API Summarization', 'Failed to summarize with Connect API', e);
            return truncateForVoiceOver(text);
        }
    }
    
    /**
     * Alternative Models API call using v2 endpoint structure
     */
    private static String callModelsApiV2(String prompt) {
        try {
            String sessionId = UserInfo.getSessionId();
            String baseUrl = URL.getOrgDomainUrl().toExternalForm();
            
            // Try the alternative endpoint
            String endpoint = baseUrl + '/services/data/v60.0/einstein/ai-playground/generate';
            
            HttpRequest req = new HttpRequest();
            req.setEndpoint(endpoint);
            req.setMethod('POST');
            req.setHeader('Authorization', 'Bearer ' + sessionId);
            req.setHeader('Content-Type', 'application/json');
            req.setTimeout(30000);
            
            Map<String, Object> requestBody = new Map<String, Object>{
                'prompt' => prompt,
                'maxTokens' => 100,
                'temperature' => 0.3
            };
            
            req.setBody(JSON.serialize(requestBody));
            
            Http http = new Http();
            HttpResponse res = http.send(req);
            
            if (res.getStatusCode() == 200 || res.getStatusCode() == 201) {
                Map<String, Object> response = (Map<String, Object>) JSON.deserializeUntyped(res.getBody());
                
                if (response.containsKey('response')) {
                    return String.valueOf(response.get('response')).trim();
                }
                if (response.containsKey('text')) {
                    return String.valueOf(response.get('text')).trim();
                }
                if (response.containsKey('output')) {
                    return String.valueOf(response.get('output')).trim();
                }
            }
            
        } catch (Exception e) {
            AFCustomUtilityDebugLogger.logError('Models API v2', 'Exception calling Models API v2', e);
        }
        
        return null;
    }
}

