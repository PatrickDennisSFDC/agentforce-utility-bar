public class AFCustomUtilityAgentService {
    // Store agent API name for Invocable Actions
    private String agentApiName;
    
    public AFCustomUtilityAgentService() {
        // No initialization needed for Invocable Actions
    }
    
    public AFCustomUtilityAgentService(String agentApiName) {
        this.agentApiName = agentApiName;
    }
    
    /**
     * Start agent session
     * Note: For Invocable Actions, we don't generate a sessionId client-side.
     * The session will be created by the Invocable Action on the first message.
     */
    public AFCustomUtilityController.SessionResponse startSession(String agentId, Boolean bypassUser, AFCustomUtilityRecordContextService.RecordContextWrapper context) {
        if (String.isBlank(agentId)) {
            throw new CalloutException('Agent ID is required');
        }
        
        // For Invocable Actions, we don't explicitly start a session
        // The session will be created by the Invocable Action on the first message
        // Return null sessionId - client will capture it from first response
        
        System.debug('Starting session - Agent ID: ' + agentId);
        System.debug('Session will be created by Invocable Action on first message');
        
        AFCustomUtilityController.SessionResponse sessionResp = new AFCustomUtilityController.SessionResponse();
        // Don't generate sessionId - let the action create it
        sessionResp.sessionId = null;
        
        return sessionResp;
    }
    
    /**
     * Send synchronous message to agent using Invocable Actions
     */
    public AFCustomUtilityController.MessageResponse sendSynchronousMessage(String sessionId, String message, Integer sequenceId, AFCustomUtilityRecordContextService.RecordContextWrapper context) {
        return sendMessageViaInvocable(message, sessionId, sequenceId, context);
    }
    
    /**
     * Send streaming message to agent
     * Note: Invocable Actions may not support streaming.
     * For now, we'll treat it as synchronous.
     */
    public AFCustomUtilityController.MessageResponse sendStreamingMessage(String sessionId, String message, Integer sequenceId, AFCustomUtilityRecordContextService.RecordContextWrapper context) {
        // Invocable Actions don't support streaming, so treat as synchronous
        return sendMessageViaInvocable(message, sessionId, sequenceId, context);
    }
    
    /**
     * Build agent API name with version for Invocable Action
     * Handles normalization and format retries
     */
    private String buildAgentNameWithVersion(String baseAgentApiName) {
        if (String.isBlank(baseAgentApiName)) {
            throw new CalloutException('Agent API Name is required');
        }
        
        String agentNameWithVersion = baseAgentApiName;
        
        // Normalize version format - extract and convert to semantic version if needed
        if (agentNameWithVersion.contains('@')) {
            String[] parts = agentNameWithVersion.split('@');
            if (parts.size() == 2) {
                String agentName = parts[0];
                String version = parts[1];
                version = normalizeVersion(version);
                agentNameWithVersion = agentName + '@' + version;
            }
        } else if (agentNameWithVersion.contains('.')) {
            // Handle dot notation: Bot.Version
            String[] parts = agentNameWithVersion.split('\\.', 2);
            if (parts.size() == 2) {
                String agentName = parts[0];
                String version = normalizeVersion(parts[1]);
                agentNameWithVersion = agentName + '@' + version;
            }
        } else {
            // No version specified - default to @1.0.0
            agentNameWithVersion = baseAgentApiName + '@1.0.0';
        }
        
        // If it contains @ but seems incomplete, ensure it has a version
        if (agentNameWithVersion.endsWith('@')) {
            agentNameWithVersion = agentNameWithVersion + '1.0.0';
        }
        
        return agentNameWithVersion;
    }
    
    /**
     * Create Invocable Action with retry logic for alternative formats
     */
    private Invocable.Action createAgentInvocableAction(String actionType, String agentNameWithVersion) {
        Invocable.Action action;
        
        try {
            System.debug('Attempting to create Invocable Action with: ' + agentNameWithVersion);
            action = Invocable.Action.createCustomAction(actionType, agentNameWithVersion);
            System.debug('Action created successfully');
            return action;
        } catch (Exception createEx) {
            System.debug('ERROR creating action: ' + createEx.getMessage());
            
            // Try alternative version format if first attempt fails
            String alternativeFormat = null;
            if (agentNameWithVersion.contains('@')) {
                String[] parts = agentNameWithVersion.split('@');
                if (parts.size() == 2) {
                    alternativeFormat = parts[0] + '.' + parts[1];
                }
            } else if (agentNameWithVersion.contains('.')) {
                String[] parts = agentNameWithVersion.split('\\.');
                if (parts.size() >= 2) {
                    alternativeFormat = parts[0] + '@' + parts[parts.size() - 1];
                }
            }
            
            if (alternativeFormat != null && alternativeFormat != agentNameWithVersion) {
                System.debug('Retrying with alternative format: ' + alternativeFormat);
                try {
                    action = Invocable.Action.createCustomAction(actionType, alternativeFormat);
                    System.debug('Action created successfully with alternative format');
                    return action;
                } catch (Exception retryEx) {
                    System.debug('ERROR with alternative format: ' + retryEx.getMessage());
                    throw new CalloutException('Failed to create Invocable Action. Tried: ' + agentNameWithVersion + ' and ' + alternativeFormat + '. Error: ' + createEx.getMessage());
                }
            } else {
                throw new CalloutException('Failed to create Invocable Action. Action type: ' + actionType + ', Agent: ' + agentNameWithVersion + '. Error: ' + createEx.getMessage());
            }
        }
    }
    
    /**
     * Send message using Invocable Action API
     * CRITICAL: sessionId and sequenceId are required to maintain conversation context
     */
    private AFCustomUtilityController.MessageResponse sendMessageViaInvocable(String message, String sessionId, Integer sequenceId, AFCustomUtilityRecordContextService.RecordContextWrapper context) {
        if (String.isBlank(this.agentApiName)) {
            throw new CalloutException('Agent API Name is required. Please ensure the agent is properly configured.');
        }
        
        if (String.isBlank(message)) {
            throw new CalloutException('Message is required');
        }
        
        try {
            // Create the Invocable Action
            // IMPORTANT: A Custom Agent Invocable Action must be created in Setup first:
            // Setup → Custom Agent Invocable Actions → New → Select your agent → Configure
            // The action type should match the type/name of the Custom Agent Invocable Action
            String actionType = 'generateAiAgentResponse'; // This must match your Custom Agent Invocable Action type/name
            
            String agentNameWithVersion = buildAgentNameWithVersion(this.agentApiName);
            
            System.debug('=== AFCustomUtilityAgentService.sendMessageViaInvocable ===');
            System.debug('Base Agent API Name: ' + this.agentApiName);
            System.debug('Agent Name (with version): ' + agentNameWithVersion);
            System.debug('Message: ' + (message != null ? message.substring(0, Math.min(100, message.length())) : 'null'));
            System.debug('Context provided: ' + (context != null ? 'yes' : 'no'));
            
            Invocable.Action action = createAgentInvocableAction(actionType, agentNameWithVersion);
            
            // Build enhanced message with context summary as fallback
            String messageToSend = message;
            Boolean contextIncludedInMessage = false;
            if (context != null && context.recordData != null && !context.recordData.isEmpty()) {
                try {
                    String contextSummary = buildContextSummary(context);
                    if (String.isNotBlank(contextSummary)) {
                        messageToSend = contextSummary + '\n\nUser question: ' + message;
                        contextIncludedInMessage = true;
                        System.debug('Enhanced message with context summary (' + contextSummary.length() + ' chars)');
                    }
                } catch (Exception contextSummaryEx) {
                    System.debug('Could not build context summary: ' + contextSummaryEx.getMessage());
                    // Continue with original message
                }
            }
            
            // Set input parameters using setInvocationParameter
            try {
                // CRITICAL: Set userMessage first (required)
                action.setInvocationParameter('userMessage', messageToSend);
                System.debug('Set userMessage parameter' + (contextIncludedInMessage ? ' (with context summary)' : ''));
                
                // CRITICAL: Pass sessionId to maintain conversation context across messages
                // Note: On first call, sessionId may be null - the Invocable Action will create a new session
                // On subsequent calls, pass the sessionId returned from the previous call
                if (String.isNotBlank(sessionId)) {
                    try {
                        action.setInvocationParameter('sessionId', sessionId);
                        System.debug('Set sessionId parameter: ' + sessionId);
                    } catch (Exception sessionParamEx) {
                        System.debug('WARNING: Failed to set sessionId parameter. The Custom Agent Invocable Action may not support this parameter. Error: ' + sessionParamEx.getMessage());
                        // If setting sessionId fails, it might mean this action doesn't support it
                        // Try without sessionId - the action may create its own session
                    }
                } else {
                    System.debug('No sessionId provided - Invocable Action will create a new session on first call');
                }
                
                // Optional: Pass sequenceId if the action supports it for message ordering
                if (sequenceId != null) {
                    try {
                        action.setInvocationParameter('sequenceId', sequenceId);
                        System.debug('Set sequenceId parameter: ' + sequenceId);
                    } catch (Exception seqParamEx) {
                        System.debug('INFO: sequenceId parameter not supported by this action. Error: ' + seqParamEx.getMessage());
                        // Not all actions support sequenceId - this is optional
                    }
                }
                
            } catch (Exception paramEx) {
                System.debug('ERROR setting userMessage parameter: ' + paramEx.getMessage());
                throw new CalloutException('Failed to set userMessage parameter: ' + paramEx.getMessage());
            }
            
            // Add record context if available
            if (context != null) {
                if (context.pageType == 'record' && String.isNotBlank(context.recordId)) {
                    try {
                        action.setInvocationParameter('recordId', context.recordId);
                        System.debug('Set recordId parameter: ' + context.recordId);
                        if (String.isNotBlank(context.objectApiName)) {
                            action.setInvocationParameter('objectType', context.objectApiName);
                            System.debug('Set objectType parameter: ' + context.objectApiName);
                        }
                    } catch (Exception contextParamEx) {
                        System.debug('WARNING: Failed to set context parameters: ' + contextParamEx.getMessage());
                        // Continue without context - not critical
                    }
                    
                    // Pass record data to the agent if available
                    if (context.recordData != null && !context.recordData.isEmpty()) {
                        try {
                            String recordDataJson = JSON.serialize(context.recordData);
                            action.setInvocationParameter('recordData', recordDataJson);
                            System.debug('Set recordData parameter (JSON, ' + recordDataJson.length() + ' chars)');
                        } catch (Exception recordDataEx) {
                            System.debug('WARNING: recordData parameter may not be supported by this Invocable Action: ' + recordDataEx.getMessage());
                            // Continue - context may still be available in message summary
                        }
                    }
                }
            }
            
            // Execute the action using invoke()
            System.debug('Calling action.invoke()...');
            Long startTime = System.currentTimeMillis();
            List<Invocable.Action.Result> results;
            try {
                results = action.invoke();
            } catch (Exception invokeEx) {
                Long endTime = System.currentTimeMillis();
                System.debug('ERROR in action.invoke() after ' + (endTime - startTime) + 'ms: ' + invokeEx.getMessage());
                System.debug('Invoke exception type: ' + invokeEx.getTypeName());
                System.debug('Invoke stack trace: ' + invokeEx.getStackTraceString());
                throw new CalloutException('Failed to invoke Invocable Action: ' + invokeEx.getMessage() + ' (Type: ' + invokeEx.getTypeName() + ')');
            }
            Long endTime = System.currentTimeMillis();
            System.debug('action.invoke() completed in ' + (endTime - startTime) + 'ms');
            
            if (results == null || results.isEmpty()) {
                System.debug('ERROR: No results returned from invoke()');
                throw new CalloutException('No result returned from Invocable Action');
            }
            
            System.debug('Results count: ' + results.size());
            Invocable.Action.Result result = results[0];
            
            // Check for errors
            System.debug('Result isSuccess: ' + result.isSuccess());
            if (!result.isSuccess()) {
                List<Invocable.Action.Error> errors = result.getErrors();
                String errorMsg = 'Invocable Action failed: ';
                if (errors != null && !errors.isEmpty()) {
                    for (Invocable.Action.Error err : errors) {
                        System.debug('Action error: ' + err.getMessage());
                        errorMsg += err.getMessage();
                    }
                } else {
                    errorMsg += 'Unknown error';
                }
                System.debug('ERROR: ' + errorMsg);
                throw new CalloutException(errorMsg);
            }
            
            // Get output parameters
            System.debug('Getting output parameters...');
            Map<String, Object> outputParams = result.getOutputParameters();
            
            if (outputParams != null) {
                System.debug('Output parameters keys: ' + String.join(new List<String>(outputParams.keySet()), ', '));
                System.debug('Output parameters (full): ' + JSON.serialize(outputParams));
            } else {
                System.debug('WARNING: Output parameters is null');
            }
            
            // According to documentation, the output includes:
            // - 'agentResponse': The agent's text response
            // - 'sessionId': The session ID (may be returned for tracking)
            // - 'structuredAgentResponse': For structured responses (may be present)
            
            // Check for returned sessionId from the action (may be different from input)
            // Some actions may return a new or updated sessionId
            String returnedSessionId = sessionId; // Default to input sessionId
            if (outputParams != null && outputParams.containsKey('sessionId')) {
                String actionReturnedSessionId = (String) outputParams.get('sessionId');
                if (String.isNotBlank(actionReturnedSessionId)) {
                    returnedSessionId = actionReturnedSessionId;
                    System.debug('Session ID returned from action: ' + returnedSessionId);
                    // If the action returned a different sessionId, use it for future calls
                    if (!actionReturnedSessionId.equals(sessionId)) {
                        System.debug('WARNING: Action returned different sessionId (' + actionReturnedSessionId + ') than provided (' + sessionId + ')');
                    }
                }
            } else {
                System.debug('No sessionId in action output - using provided sessionId: ' + sessionId);
            }
            
            // Parse the response
            AFCustomUtilityController.MessageResponse msgResp = new AFCustomUtilityController.MessageResponse();
            // Store the sessionId in the response (either returned from action or the one we passed in)
            msgResp.sessionId = returnedSessionId;
            
            AFCustomUtilityController.MessageWrapper msg = new AFCustomUtilityController.MessageWrapper();
            
            // Primary output field is 'agentResponse' per documentation
            // Fallback to 'structuredAgentResponse' or other variants
            String responseText = null;
            if (outputParams != null) {
                if (outputParams.containsKey('agentResponse')) {
                    responseText = (String) outputParams.get('agentResponse');
                } else if (outputParams.containsKey('structuredAgentResponse')) {
                    // structuredAgentResponse might be a Map or String
                    Object structured = outputParams.get('structuredAgentResponse');
                    if (structured instanceof String) {
                        responseText = (String) structured;
                    } else if (structured instanceof Map<String, Object>) {
                        // If it's a map, try to extract text from common fields
                        Map<String, Object> structuredMap = (Map<String, Object>) structured;
                        if (structuredMap.containsKey('text')) {
                            responseText = (String) structuredMap.get('text');
                        } else if (structuredMap.containsKey('message')) {
                            responseText = (String) structuredMap.get('message');
                        }
                    }
                } else if (outputParams.containsKey('response')) {
                    responseText = (String) outputParams.get('response');
                } else if (outputParams.containsKey('message')) {
                    responseText = (String) outputParams.get('message');
                } else if (outputParams.containsKey('text')) {
                    responseText = (String) outputParams.get('text');
                } else {
                    // Try to get the first String value if we can't find a known field
                    for (Object value : outputParams.values()) {
                        if (value instanceof String && String.isNotBlank((String) value)) {
                            responseText = (String) value;
                            break;
                        }
                    }
                }
            }
            
            if (String.isNotBlank(responseText)) {
                msg.type = 'Inform';
                msg.text = responseText;
                msg.content = responseText;
                msgResp.messages.add(msg);
            } else {
                System.debug('WARNING: No response text found in output parameters');
                System.debug('Available output parameter keys: ' + (outputParams != null ? String.join(new List<String>(outputParams.keySet()), ', ') : 'null'));
                System.debug('Full output: ' + (outputParams != null ? JSON.serialize(outputParams) : 'null'));
                throw new CalloutException('No response text found in Invocable Action output. Available keys: ' + (outputParams != null ? String.join(new List<String>(outputParams.keySet()), ', ') : 'none'));
            }
            
            System.debug('Returning message response with text length: ' + (responseText != null ? responseText.length() : 0));
            return msgResp;
            
        } catch (CalloutException e) {
            // Re-throw CalloutExceptions as-is (these are our specific error messages)
            System.debug('CalloutException: ' + e.getMessage());
            throw e;
        } catch (Exception e) {
            System.debug('ERROR invoking agent action: ' + e.getMessage());
            System.debug('Exception type: ' + e.getTypeName());
            System.debug('Stack trace: ' + e.getStackTraceString());
            System.debug('Cause: ' + (e.getCause() != null ? e.getCause().getMessage() : 'null'));
            throw new CalloutException('Failed to send message via Invocable Action: ' + e.getMessage() + ' (Type: ' + e.getTypeName() + ')');
        }
    }
    
    /**
     * End agent session
     * Note: Invocable Actions may not require explicit session termination
     */
    public void endSession(String sessionId) {
        // Invocable Actions may handle sessions internally
        // If explicit cleanup is needed, it would be done here
        System.debug('Ending session: ' + sessionId);
        // No action needed for Invocable Actions
    }
    
    /**
     * Set the agent API name (DeveloperName from BotDefinition)
     */
    public void setAgentApiName(String apiName) {
        this.agentApiName = apiName;
    }
    
    /**
     * Normalize version string to semantic version format (MAJOR.MINOR.PATCH)
     * Examples:
     *   "v1" -> "1.0.0"
     *   "v2.0" -> "2.0.0"
     *   "1" -> "1.0.0"
     *   "2.5" -> "2.5.0"
     *   "1.0.0" -> "1.0.0" (already valid)
     */
    private String normalizeVersion(String version) {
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
     * Build context summary string from RecordContextWrapper
     * Formats record context as a readable string for inclusion in messages
     */
    private String buildContextSummary(AFCustomUtilityRecordContextService.RecordContextWrapper context) {
        if (context == null || context.recordData == null || context.recordData.isEmpty()) {
            return '';
        }
        
        List<String> parts = new List<String>();
        parts.add('Record Context:');
        parts.add('Object: ' + (context.objectApiName != null ? context.objectApiName : 'Unknown'));
        
        for (String fieldName : context.recordData.keySet()) {
            Object fieldValue = context.recordData.get(fieldName);
            if (fieldValue != null) {
                parts.add(fieldName + ': ' + String.valueOf(fieldValue));
            }
        }
        
        return String.join(parts, '\n');
    }
    
    /**
     * Generate UUID for session key
     */
    private String generateUUID() {
        Blob b = Crypto.generateAesKey(128);
        String h = EncodingUtil.convertToHex(b);
        String uuid = h.substring(0,8)+ '-' + h.substring(8,12) + '-' + h.substring(12,16) + '-' + h.substring(16,20) + '-' + h.substring(20,32);
        return uuid;
    }
}
