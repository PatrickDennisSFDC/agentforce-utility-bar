/**
 * Debug Logger utility for Agentforce Custom Utility
 * Provides structured logging with timestamps, timing, and method tracing
 */
public with sharing class AFCustomUtilityDebugLogger {
    
    private static final String LOG_PREFIX = '[AF Custom Utility]';
    private static Map<String, Long> startTimes = new Map<String, Long>();
    
    /**
     * Log method entry
     */
    public static void logMethodEntry(String methodName, Map<String, Object> params) {
        String timestamp = getTimestamp();
        System.debug(LoggingLevel.DEBUG, LOG_PREFIX + ' [' + timestamp + '] ENTRY: ' + methodName);
        
        if (params != null && !params.isEmpty()) {
            for (String key : params.keySet()) {
                Object value = params.get(key);
                String valueStr = value != null ? String.valueOf(value) : 'null';
                // Truncate long values for readability
                if (valueStr.length() > 200) {
                    valueStr = valueStr.substring(0, 200) + '... (truncated, length: ' + valueStr.length() + ')';
                }
                System.debug(LoggingLevel.DEBUG, LOG_PREFIX + ' [' + timestamp + ']   Param: ' + key + ' = ' + valueStr);
            }
        }
        
        // Start timing
        startTimes.put(methodName, System.now().getTime());
    }
    
    /**
     * Log method exit
     */
    public static void logMethodExit(String methodName, Object returnValue) {
        String timestamp = getTimestamp();
        Long startTime = startTimes.get(methodName);
        Long duration = startTime != null ? (System.now().getTime() - startTime) : null;
        
        System.debug(LoggingLevel.DEBUG, LOG_PREFIX + ' [' + timestamp + '] EXIT: ' + methodName);
        if (duration != null) {
            System.debug(LoggingLevel.DEBUG, LOG_PREFIX + ' [' + timestamp + ']   Duration: ' + duration + ' ms');
        }
        
        if (returnValue != null) {
            String returnStr = String.valueOf(returnValue);
            if (returnStr.length() > 200) {
                returnStr = returnStr.substring(0, 200) + '... (truncated, length: ' + returnStr.length() + ')';
            }
            System.debug(LoggingLevel.DEBUG, LOG_PREFIX + ' [' + timestamp + ']   Return: ' + returnStr);
        }
        
        // Clear timing
        startTimes.remove(methodName);
    }
    
    /**
     * Log info message
     */
    public static void logInfo(String category, String message) {
        String timestamp = getTimestamp();
        System.debug(LoggingLevel.DEBUG, LOG_PREFIX + ' [' + timestamp + '] INFO [' + category + ']: ' + message);
    }
    
    /**
     * Log warning message
     */
    public static void logWarning(String category, String message) {
        String timestamp = getTimestamp();
        System.debug(LoggingLevel.WARN, LOG_PREFIX + ' [' + timestamp + '] WARN [' + category + ']: ' + message);
    }
    
    /**
     * Log error with exception details
     */
    public static void logError(String category, String message, Exception e) {
        String timestamp = getTimestamp();
        System.debug(LoggingLevel.ERROR, LOG_PREFIX + ' [' + timestamp + '] ERROR [' + category + ']: ' + message);
        
        if (e != null) {
            System.debug(LoggingLevel.ERROR, LOG_PREFIX + ' [' + timestamp + ']   Exception Type: ' + e.getTypeName());
            System.debug(LoggingLevel.ERROR, LOG_PREFIX + ' [' + timestamp + ']   Exception Message: ' + e.getMessage());
            System.debug(LoggingLevel.ERROR, LOG_PREFIX + ' [' + timestamp + ']   Stack Trace: ' + e.getStackTraceString());
            System.debug(LoggingLevel.ERROR, LOG_PREFIX + ' [' + timestamp + ']   Cause: ' + (e.getCause() != null ? String.valueOf(e.getCause()) : 'null'));
            System.debug(LoggingLevel.ERROR, LOG_PREFIX + ' [' + timestamp + ']   Line Number: ' + e.getLineNumber());
        }
    }
    
    /**
     * Start timing for a specific operation
     */
    public static void startTiming(String operationName) {
        startTimes.put(operationName, System.now().getTime());
        String timestamp = getTimestamp();
        System.debug(LoggingLevel.DEBUG, LOG_PREFIX + ' [' + timestamp + '] TIMING START: ' + operationName);
    }
    
    /**
     * End timing and log duration
     */
    public static Long endTiming(String operationName) {
        Long startTime = startTimes.get(operationName);
        if (startTime == null) {
            logWarning('Timing', 'No start time found for operation: ' + operationName);
            return null;
        }
        
        Long duration = System.now().getTime() - startTime;
        String timestamp = getTimestamp();
        System.debug(LoggingLevel.DEBUG, LOG_PREFIX + ' [' + timestamp + '] TIMING END: ' + operationName + ' - Duration: ' + duration + ' ms');
        
        startTimes.remove(operationName);
        return duration;
    }
    
    /**
     * Log HTTP request details
     */
    public static void logHttpRequest(String endpoint, String method, Map<String, String> headers, Integer bodyLength) {
        String timestamp = getTimestamp();
        System.debug(LoggingLevel.DEBUG, LOG_PREFIX + ' [' + timestamp + '] HTTP REQUEST:');
        System.debug(LoggingLevel.DEBUG, LOG_PREFIX + '   Method: ' + method);
        System.debug(LoggingLevel.DEBUG, LOG_PREFIX + '   Endpoint: ' + endpoint);
        
        if (headers != null && !headers.isEmpty()) {
            System.debug(LoggingLevel.DEBUG, LOG_PREFIX + '   Headers:');
            for (String key : headers.keySet()) {
                String value = headers.get(key);
                // Mask sensitive headers
                if (key.toLowerCase().contains('authorization') || key.toLowerCase().contains('token')) {
                    value = maskSensitiveValue(value);
                }
                System.debug(LoggingLevel.DEBUG, LOG_PREFIX + '     ' + key + ': ' + value);
            }
        }
        
        if (bodyLength != null) {
            System.debug(LoggingLevel.DEBUG, LOG_PREFIX + '   Body Length: ' + bodyLength + ' bytes');
        }
    }
    
    /**
     * Log HTTP response details
     */
    public static void logHttpResponse(Integer statusCode, String statusText, Map<String, String> headers, Integer bodyLength, Long requestDuration) {
        String timestamp = getTimestamp();
        System.debug(LoggingLevel.DEBUG, LOG_PREFIX + ' [' + timestamp + '] HTTP RESPONSE:');
        System.debug(LoggingLevel.DEBUG, LOG_PREFIX + '   Status: ' + statusCode + ' ' + statusText);
        
        if (requestDuration != null) {
            System.debug(LoggingLevel.DEBUG, LOG_PREFIX + '   Request Duration: ' + requestDuration + ' ms');
        }
        
        if (headers != null && !headers.isEmpty()) {
            System.debug(LoggingLevel.DEBUG, LOG_PREFIX + '   Headers:');
            for (String key : headers.keySet()) {
                System.debug(LoggingLevel.DEBUG, LOG_PREFIX + '     ' + key + ': ' + headers.get(key));
            }
        }
        
        if (bodyLength != null) {
            System.debug(LoggingLevel.DEBUG, LOG_PREFIX + '   Body Length: ' + bodyLength + ' bytes');
        }
    }
    
    /**
     * Log HTTP error response
     */
    public static void logHttpError(Integer statusCode, String statusText, String errorBody, Long requestDuration) {
        String timestamp = getTimestamp();
        System.debug(LoggingLevel.ERROR, LOG_PREFIX + ' [' + timestamp + '] HTTP ERROR:');
        System.debug(LoggingLevel.ERROR, LOG_PREFIX + '   Status: ' + statusCode + ' ' + statusText);
        
        if (requestDuration != null) {
            System.debug(LoggingLevel.ERROR, LOG_PREFIX + '   Request Duration: ' + requestDuration + ' ms');
        }
        
        if (String.isNotBlank(errorBody)) {
            String preview = errorBody.length() > 1000 ? errorBody.substring(0, 1000) + '... (truncated)' : errorBody;
            System.debug(LoggingLevel.ERROR, LOG_PREFIX + '   Error Body: ' + preview);
            System.debug(LoggingLevel.ERROR, LOG_PREFIX + '   Error Body Length: ' + errorBody.length() + ' bytes');
        }
    }
    
    /**
     * Get formatted timestamp
     */
    private static String getTimestamp() {
        Datetime now = Datetime.now();
        return now.format('yyyy-MM-dd HH:mm:ss.SSS');
    }
    
    /**
     * Mask sensitive values (e.g., tokens, keys)
     */
    private static String maskSensitiveValue(String value) {
        if (String.isBlank(value) || value.length() <= 10) {
            return '****';
        }
        return value.substring(0, 10) + '...' + value.substring(value.length() - 4);
    }
    
    /**
     * Log configuration values (sanitized)
     */
    public static void logConfig(String configName, String configValue, Boolean maskSensitive) {
        String timestamp = getTimestamp();
        String value = maskSensitive && String.isNotBlank(configValue) ? maskSensitiveValue(configValue) : configValue;
        System.debug(LoggingLevel.DEBUG, LOG_PREFIX + ' [' + timestamp + '] CONFIG [' + configName + ']: ' + value);
    }
}




