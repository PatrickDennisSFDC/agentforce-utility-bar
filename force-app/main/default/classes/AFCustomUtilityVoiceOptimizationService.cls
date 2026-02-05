/**
 * Voice Optimization Service for Agentforce Custom Utility
 * 
 * Transforms AI agent responses for natural text-to-speech output.
 * Users READ one thing (full transcript) but HEAR something different (optimized for speech).
 * 
 * Key Features:
 * - Intelligent detection of content that should be spoken verbatim vs. optimized
 * - Conversation context awareness (last 5 exchanges)
 * - Verbosity levels (Brief, Balanced, Detailed)
 * - Automatic filtering of technical content (Record IDs, field names, URLs, etc.)
 * 
 * Prerequisites:
 * - Einstein GPT or Models API enabled in the org
 * - User has appropriate permissions for AI services
 */
public with sharing class AFCustomUtilityVoiceOptimizationService {
    
    // Threshold for short text (below this, check for complex content)
    private static final Integer SHORT_TEXT_THRESHOLD = 250;
    
    // Maximum optimized response length for TTS
    private static final Integer MAX_OPTIMIZED_LENGTH = 500;
    
    // Models API endpoint
    private static final String MODELS_API_ENDPOINT = '/services/data/v60.0/einstein/llm/prompt/generations';
    
    // Verbosity level instructions
    private static final Map<String, String> VERBOSITY_INSTRUCTIONS = new Map<String, String>{
        'brief' => 'Be extremely concise. Provide only the single most important point in 1-2 short sentences.',
        'balanced' => 'Provide a balanced summary with the key point and essential context in 2-3 sentences.',
        'detailed' => 'Provide a thorough spoken response, keeping most details but making it natural for speech. Can be 3-5 sentences.'
    };
    
    // Voice tone instructions (Professional, Friendly, Casual)
    private static final Map<String, String> TONE_INSTRUCTIONS = new Map<String, String>{
        'professional' => 'Use professional, business-appropriate language. Be polite and formal. Avoid contractions when possible. Use complete sentences. Sound like a knowledgeable business colleague.',
        'friendly' => 'Use warm, approachable language while remaining professional. Contractions are fine. Be helpful and personable. Sound like a friendly coworker who\'s happy to help.',
        'casual' => 'Use relaxed, conversational language like you\'re talking to a friend. Contractions encouraged. Keep it natural and easy-going. Brief acknowledgments like "Sure!" or "Got it!" are great. Sound like a helpful friend, not a formal assistant.'
    };
    
    // Tone display names for logging
    private static final Map<String, String> TONE_DISPLAY_NAMES = new Map<String, String>{
        'professional' => 'Professional',
        'friendly' => 'Friendly', 
        'casual' => 'Casual'
    };
    
    /**
     * Check if text should skip voice optimization (speak verbatim)
     * Returns true if text is short AND has no complex content
     * 
     * @param text The text to check
     * @return true if optimization should be skipped
     */
    @AuraEnabled(cacheable=false)
    public static Boolean shouldSkipOptimization(String text) {
        if (String.isBlank(text)) return true;
        
        Boolean isShort = text.length() < SHORT_TEXT_THRESHOLD;
        Boolean hasComplexContent = detectComplexContent(text);
        
        // Skip optimization if short AND no complex content
        return isShort && !hasComplexContent;
    }
    
    /**
     * Detect if text contains complex content that needs optimization
     */
    private static Boolean detectComplexContent(String text) {
        // Bullet points
        if (text.contains('- ') || text.contains('• ')) return true;
        
        // Numbered lists
        if (text.contains('\n1.') || text.contains('\n2.')) return true;
        
        // Salesforce field names (ends with __c)
        if (text.contains('__c')) return true;
        
        // Parentheticals with examples
        if (text.contains('(e.g.') || text.contains('(i.e.')) return true;
        
        // Record IDs (15-18 character alphanumeric)
        Pattern recordIdPattern = Pattern.compile('[A-Za-z0-9]{15,18}');
        if (recordIdPattern.matcher(text).find()) return true;
        
        // URLs
        if (text.contains('https://') || text.contains('http://')) return true;
        
        // Email addresses
        Pattern emailPattern = Pattern.compile('[\\w.]+@[\\w.]+');
        if (emailPattern.matcher(text).find()) return true;
        
        // Multiple paragraphs (complex response)
        if (text.split('\n\n').size() > 2) return true;
        
        return false;
    }
    
    /**
     * Check if voice optimization is enabled
     * 
     * @return true if voice optimization feature is enabled
     */
    @AuraEnabled(cacheable=true)
    public static Boolean isVoiceOptimizationEnabled() {
        AF_Custom_Utility_Settings__c settings = AF_Custom_Utility_Settings__c.getOrgDefaults();
        // Default to true if not explicitly disabled
        return settings.Enable_Summarization__c != false;
    }
    
    /**
     * Optimize text for voice output using the Models API
     * Creates natural, conversational speech from agent responses
     * 
     * @param agentResponse The full agent response text
     * @param conversationContext JSON string of last 5 conversation exchanges
     * @param userMessage The user's current request that triggered this response
     * @param verbosity The verbosity level: 'brief', 'balanced', or 'detailed'
     * @param tone The voice tone: 'professional', 'friendly', or 'casual' (optional, defaults to 'friendly')
     * @return Optimized text for TTS, or original text if optimization not needed
     */
    @AuraEnabled(cacheable=false)
    public static String optimizeForVoice(String agentResponse, String conversationContext, String userMessage, String verbosity, String tone) {
        if (String.isBlank(agentResponse)) {
            return '';
        }
        
        // Default tone to 'friendly' if not provided
        if (String.isBlank(tone)) {
            tone = 'friendly';
        }
        
        // Check if we should skip optimization
        if (shouldSkipOptimization(agentResponse)) {
            AFCustomUtilityDebugLogger.logInfo('VoiceOptimization', 'Skipping optimization - short text without complex content');
            return agentResponse;
        }
        
        try {
            // Build the sophisticated voice optimization prompt
            String prompt = buildVoiceOptimizationPrompt(agentResponse, conversationContext, userMessage, verbosity, tone);
            
            // Call the Models API
            String optimizedText = callModelsAPI(prompt);
            
            if (String.isNotBlank(optimizedText)) {
                String toneDisplay = TONE_DISPLAY_NAMES.containsKey(tone) ? TONE_DISPLAY_NAMES.get(tone) : tone;
                AFCustomUtilityDebugLogger.logInfo('VoiceOptimization', 
                    'Optimized response (' + toneDisplay + ' tone): ' + optimizedText.length() + ' chars from ' + agentResponse.length() + ' chars');
                return optimizedText;
            }
            
            // Fallback: return truncated text
            return truncateForVoice(agentResponse);
            
        } catch (Exception e) {
            AFCustomUtilityDebugLogger.logError('VoiceOptimization', 'Failed to optimize', e);
            return truncateForVoice(agentResponse);
        }
    }
    
    /**
     * Legacy method for backwards compatibility - calls new optimizeForVoice
     */
    @AuraEnabled(cacheable=false)
    public static String summarizeForVoiceOver(String text) {
        return optimizeForVoice(text, null, null, 'balanced', 'friendly');
    }
    
    /**
     * Build the sophisticated voice optimization prompt
     */
    private static String buildVoiceOptimizationPrompt(String agentResponse, String conversationContext, String userMessage, String verbosity, String tone) {
        String verbosityInstruction = VERBOSITY_INSTRUCTIONS.containsKey(verbosity) 
            ? VERBOSITY_INSTRUCTIONS.get(verbosity) 
            : VERBOSITY_INSTRUCTIONS.get('balanced');
        
        String toneInstruction = TONE_INSTRUCTIONS.containsKey(tone) 
            ? TONE_INSTRUCTIONS.get(tone) 
            : TONE_INSTRUCTIONS.get('friendly');
        
        String toneDisplayName = TONE_DISPLAY_NAMES.containsKey(tone) 
            ? TONE_DISPLAY_NAMES.get(tone) 
            : 'Friendly';
        
        String prompt = 'You are preparing AI agent responses for text-to-speech. Your goal: make it sound like a natural human conversation.\n\n';
        
        prompt += '## CORE PRINCIPLE: Sound Human\n';
        prompt += 'The voice should sound like a helpful colleague speaking naturally. Never say things a human wouldn\'t say in conversation.\n\n';
        
        prompt += '## TONE: ' + toneDisplayName + '\n';
        prompt += toneInstruction + '\n\n';
        
        prompt += '## SPEAK VERBATIM (Do Not Change)\n';
        prompt += 'Return these EXACTLY as written - no rephrasing, no additions:\n';
        prompt += '- Greetings ("Hi, I\'m Nora, your AI agent...")\n';
        prompt += '- Simple questions ("Could you provide more details about the meeting?")\n';
        prompt += '- Acknowledgments ("Done!" / "I\'ve updated the record" / "Got it")\n';
        prompt += '- Error messages ("I couldn\'t find that record" / "You don\'t have permission")\n';
        prompt += '- Short conversational responses without technical content\n\n';
        
        prompt += '## ALWAYS FILTER OUT (Never Speak These)\n';
        prompt += 'Remove or describe naturally - humans don\'t say these in conversation:\n';
        prompt += '- Salesforce Record IDs (15-18 character alphanumeric like "001ABC123XYZ456")\n';
        prompt += '- Internal field names (anything ending in __c like "Account__c")\n';
        prompt += '- API references or technical identifiers\n';
        prompt += '- GUIDs/UUIDs\n';
        prompt += '- Raw URLs (say "a link" or "the website" instead)\n';
        prompt += '- Email addresses (say "their email" or "an email for John" instead)\n\n';
        
        prompt += '## LISTS: Length-Based Handling\n';
        prompt += '- Short items (1-5 words each): Speak up to 4-5 items naturally\n';
        prompt += '- Medium items (6-15 words each): Speak 2-3 items, summarize rest\n';
        prompt += '- Long items (16+ words each): Summarize to key points only\n';
        prompt += '- Always prefer natural flow: "including X, Y, and a few others" over robotic listing\n\n';
        
        prompt += '## NUMBERS AND TIMES\n';
        prompt += '- Round large numbers naturally: "$1,247,832" → "about 1.2 million dollars"\n';
        prompt += '- Speak times naturally: "3:00 PM" → "3 PM" or "this afternoon"\n';
        prompt += '- Keep specific numbers when they matter: "23 opportunities" is fine\n\n';
        
        prompt += '## LONG RESPONSES (Multiple Paragraphs)\n';
        prompt += 'For detailed responses with multiple sections:\n';
        prompt += '- Speak the KEY HIGHLIGHT from each section\n';
        prompt += '- Connect them naturally into flowing speech\n';
        prompt += '- Don\'t mention the transcript - just deliver the highlights\n';
        prompt += '- ' + verbosityInstruction + '\n\n';
        
        // Add conversation context if provided
        if (String.isNotBlank(conversationContext)) {
            prompt += '## Conversation Context (Last 5 exchanges)\n';
            prompt += conversationContext + '\n\n';
        }
        
        // Add user's current request if provided
        if (String.isNotBlank(userMessage)) {
            prompt += '## User\'s Current Request\n';
            prompt += userMessage + '\n\n';
        }
        
        prompt += '## Agent Response to Optimize\n';
        prompt += agentResponse + '\n\n';
        
        prompt += '## Your Response\n';
        prompt += 'Return ONLY the spoken text. Verbatim if simple, optimized if complex. Sound human.';
        
        return prompt;
    }
    
    /**
     * Call the Salesforce Models API for text generation
     * Uses the official aiplatform.ModelsAPI Apex class (same approach as mobile app)
     */
    private static String callModelsAPI(String prompt) {
        // Try Approach 1: Official aiplatform.ModelsAPI (recommended for Apex)
        String result = tryAIPlatformAPI(prompt);
        if (result != null) return result;
        
        // Try Approach 2: HTTP callout to Einstein API
        String sessionId = UserInfo.getSessionId();
        String baseUrl = URL.getOrgDomainUrl().toExternalForm();
        result = tryHTTPCallout(prompt, sessionId, baseUrl);
        if (result != null) return result;
        
        AFCustomUtilityDebugLogger.logWarning('Models API', 'All API approaches failed - falling back to truncation');
        return null;
    }
    
    /**
     * Approach 1: Official aiplatform.ModelsAPI Apex class
     * This is the Salesforce-recommended way to call Einstein models from Apex
     */
    private static String tryAIPlatformAPI(String prompt) {
        try {
            AFCustomUtilityDebugLogger.logInfo('Models API', 'Trying aiplatform.ModelsAPI...');
            
            // Use Claude Haiku - same model as mobile app (fast and cheap)
            String modelName = 'sfdc_ai__DefaultBedrockAnthropicClaude3Haiku';
            
            // Create the API instance
            aiplatform.ModelsAPI modelsAPI = new aiplatform.ModelsAPI();
            
            // Create the generation request
            aiplatform.ModelsAPI.createGenerations_Request request = new aiplatform.ModelsAPI.createGenerations_Request();
            request.modelName = modelName;
            
            // Build the request body
            aiplatform.ModelsAPI_GenerationRequest generationRequest = new aiplatform.ModelsAPI_GenerationRequest();
            generationRequest.prompt = prompt;
            request.body = generationRequest;
            
            // Make the API call
            aiplatform.ModelsAPI.createGenerations_Response response = modelsAPI.createGenerations(request);
            
            // Extract the generated text
            if (response != null && response.Code200 != null && response.Code200.generation != null) {
                String generatedText = response.Code200.generation.generatedText;
                if (String.isNotBlank(generatedText)) {
                    AFCustomUtilityDebugLogger.logInfo('Models API', 'aiplatform SUCCESS: ' + generatedText.length() + ' chars');
                    return generatedText.trim();
                }
            }
            
            AFCustomUtilityDebugLogger.logWarning('Models API', 'aiplatform returned empty response');
            
        } catch (aiplatform.ModelsAPI.createGenerations_ResponseException e) {
            AFCustomUtilityDebugLogger.logWarning('Models API', 'aiplatform response error: ' + e.getMessage());
        } catch (Exception e) {
            AFCustomUtilityDebugLogger.logWarning('Models API', 'aiplatform exception: ' + e.getTypeName() + ' - ' + e.getMessage());
        }
        
        return null;
    }
    
    /**
     * Approach 2: HTTP callout as fallback
     */
    private static String tryHTTPCallout(String prompt, String sessionId, String baseUrl) {
        try {
            // Try the Connect API endpoint format
            String endpoint = baseUrl + '/services/data/v62.0/einstein/llm/prompt/generations';
            AFCustomUtilityDebugLogger.logInfo('Models API', 'Trying HTTP callout: ' + endpoint);
            
            HttpRequest req = new HttpRequest();
            req.setEndpoint(endpoint);
            req.setMethod('POST');
            req.setHeader('Authorization', 'Bearer ' + sessionId);
            req.setHeader('Content-Type', 'application/json');
            req.setTimeout(60000);
            
            Map<String, Object> requestBody = new Map<String, Object>{
                'promptTextorId' => prompt,
                'provider' => 'OpenAI',
                'additionalConfig' => new Map<String, Object>{
                    'maxTokens' => 500,
                    'temperature' => 0.3,
                    'applicationName' => 'Agentforce Custom Utility'
                }
            };
            
            req.setBody(JSON.serialize(requestBody));
            
            Http http = new Http();
            HttpResponse res = http.send(req);
            
            AFCustomUtilityDebugLogger.logInfo('Models API', 'HTTP callout status: ' + res.getStatusCode());
            
            if (res.getStatusCode() == 200 || res.getStatusCode() == 201) {
                String result = extractGeneratedText(res.getBody());
                if (result != null) {
                    AFCustomUtilityDebugLogger.logInfo('Models API', 'HTTP callout SUCCESS: ' + result.length() + ' chars');
                    return result;
                }
            } else {
                AFCustomUtilityDebugLogger.logWarning('Models API', 'HTTP callout failed: ' + res.getStatusCode() + ' - ' + res.getBody().left(500));
            }
            
        } catch (Exception e) {
            AFCustomUtilityDebugLogger.logWarning('Models API', 'HTTP callout exception: ' + e.getMessage());
        }
        
        return null;
    }
    
    /**
     * Extract generated text from various API response formats
     */
    private static String extractGeneratedText(String responseBody) {
        try {
            Map<String, Object> response = (Map<String, Object>) JSON.deserializeUntyped(responseBody);
            
            // Format 1: { generations: [{ text: "..." }] }
            if (response.containsKey('generations')) {
                List<Object> generations = (List<Object>) response.get('generations');
                if (!generations.isEmpty()) {
                    Map<String, Object> gen = (Map<String, Object>) generations[0];
                    if (gen.containsKey('text')) {
                        return String.valueOf(gen.get('text')).trim();
                    }
                }
            }
            
            // Format 2: { generation: { generatedText: "..." } }
            if (response.containsKey('generation')) {
                Map<String, Object> gen = (Map<String, Object>) response.get('generation');
                if (gen.containsKey('generatedText')) {
                    return String.valueOf(gen.get('generatedText')).trim();
                }
            }
            
            // Format 3: { generatedText: "..." }
            if (response.containsKey('generatedText')) {
                return String.valueOf(response.get('generatedText')).trim();
            }
            
            // Format 4: { text: "..." }
            if (response.containsKey('text')) {
                return String.valueOf(response.get('text')).trim();
            }
            
            AFCustomUtilityDebugLogger.logWarning('Models API', 'Unknown response format. Keys: ' + response.keySet());
            
        } catch (Exception e) {
            AFCustomUtilityDebugLogger.logWarning('Models API', 'Error parsing response: ' + e.getMessage());
        }
        
        return null;
    }
    
    /**
     * Fallback: Create a brief summary intro when optimization fails
     * Instead of truncating verbatim, provide a helpful voice-friendly intro
     */
    private static String truncateForVoice(String text) {
        if (String.isBlank(text)) return '';
        
        AFCustomUtilityDebugLogger.logWarning('VoiceOptimization', 'Using truncation fallback - Models API unavailable');
        
        Integer maxLength = MAX_OPTIMIZED_LENGTH;
        if (text.length() <= maxLength) {
            return text;
        }
        
        // Try to intelligently summarize rather than just truncate
        // Count key elements to give context
        Integer bulletCount = text.countMatches('- ') + text.countMatches('• ');
        Integer numberCount = text.countMatches('\n1.') + text.countMatches('\n2.') + text.countMatches('\n3.');
        
        // If it's a list, give a summary intro instead of truncating mid-list
        if (bulletCount > 2 || numberCount > 0) {
            // Find the intro text (before the first list item)
            Integer firstBullet = text.indexOf('- ');
            Integer firstNumber = text.indexOf('\n1.');
            Integer listStart = -1;
            
            if (firstBullet > 0 && firstNumber > 0) {
                listStart = Math.min(firstBullet, firstNumber);
            } else if (firstBullet > 0) {
                listStart = firstBullet;
            } else if (firstNumber > 0) {
                listStart = firstNumber;
            }
            
            if (listStart > 20 && listStart < 300) {
                String intro = text.substring(0, listStart).trim();
                Integer itemCount = Math.max(bulletCount, numberCount + 1);
                return intro + ' I found ' + itemCount + ' items. You can see the full details in the transcript.';
            }
        }
        
        // Standard truncation - find the last sentence ending before maxLength
        String truncated = text.substring(0, maxLength);
        Integer lastPeriod = truncated.lastIndexOf('. ');
        Integer lastExclaim = truncated.lastIndexOf('! ');
        Integer lastQuestion = truncated.lastIndexOf('? ');
        
        Integer breakPoint = Math.max(Math.max(lastPeriod, lastExclaim), lastQuestion);
        
        if (breakPoint > maxLength / 2) {
            return text.substring(0, breakPoint + 1) + ' See the transcript for complete details.';
        }
        
        return truncated.trim() + '... See the transcript for complete details.';
    }
}



