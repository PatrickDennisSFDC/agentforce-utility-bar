public with sharing class AFCustomUtilityRecordContextService {
    
    /**
     * Main method to get context for the current page
     * This method determines page type and returns appropriate context
     */
    @AuraEnabled(cacheable=false)
    public static RecordContextWrapper getContextForAgent(String recordId, String objectApiName, String pageType) {
        RecordContextWrapper context = new RecordContextWrapper();
        context.userInfo = getUserContext();
        
        if (String.isNotBlank(pageType)) {
            if (pageType == 'record' && String.isNotBlank(recordId) && String.isNotBlank(objectApiName)) {
                context.pageType = 'record';
                context.recordId = recordId;
                context.objectApiName = objectApiName;
                context.recordData = getRecordContext(recordId, objectApiName); // Use flexible dynamic context (up to 45 fields)
            } else if (pageType == 'listView' && String.isNotBlank(objectApiName)) {
                context.pageType = 'listView';
                context.objectApiName = objectApiName;
                context.listViewInfo = getListViewContext(objectApiName, null);
            } else {
                context.pageType = 'home';
            }
        } else {
            // Default to home if page type not provided
            context.pageType = 'home';
        }
        
        return context;
    }
    
    /**
     * Get minimal record context (cheap/fast mode)
     * Returns only essential fields for agent context without full field query
     * @deprecated This method is no longer used. Use getRecordContext() instead for flexible dynamic field capture.
     */
    public static Map<String, Object> getCheapRecordContext(String recordId, String objectApiName) {
        Map<String, Object> recordData = new Map<String, Object>();
        
        if (String.isBlank(recordId) || String.isBlank(objectApiName)) {
            return recordData;
        }
        
        try {
            // Minimal essential fields that work across most objects
            Set<String> minimalFields = new Set<String>{
                'Id', 'Name'
            };
            
            // Add object-specific critical fields
            Map<String, Set<String>> objectCriticalFields = new Map<String, Set<String>>{
                'Case' => new Set<String>{ 'Subject', 'Status', 'Priority', 'CaseNumber' },
                'Account' => new Set<String>{ 'Type', 'Industry', 'Phone' },
                'Contact' => new Set<String>{ 'Email', 'Phone', 'Title' },
                'Opportunity' => new Set<String>{ 'StageName', 'Amount', 'CloseDate', 'Type' },
                'Lead' => new Set<String>{ 'Status', 'Company', 'Email', 'Phone' },
                'Order' => new Set<String>{ 'Status', 'OrderNumber', 'TotalAmount' }
            };
            
            if (objectCriticalFields.containsKey(objectApiName)) {
                minimalFields.addAll(objectCriticalFields.get(objectApiName));
            } else {
                // Generic fallback: try common fields
                minimalFields.addAll(new Set<String>{ 'Status', 'Type' });
            }
            
            // Build minimal query
            String query = 'SELECT Id';
            for (String fieldName : minimalFields) {
                if (fieldName != 'Id') {
                    query += ', ' + String.escapeSingleQuotes(fieldName);
                }
            }
            query += ' FROM ' + String.escapeSingleQuotes(objectApiName) + ' WHERE Id = :recordId LIMIT 1';
            
            List<SObject> records = Database.query(query);
            
            if (!records.isEmpty()) {
                SObject record = records[0];
                Map<String, Object> fieldMap = record.getPopulatedFieldsAsMap();
                
                for (String fieldName : fieldMap.keySet()) {
                    Object fieldValue = fieldMap.get(fieldName);
                    if (fieldValue != null) {
                        recordData.put(fieldName, String.valueOf(fieldValue));
                    }
                }
            }
        } catch (Exception e) {
            System.debug('Error getting cheap context: ' + e.getMessage());
            // Return empty map on error - fail silently
        }
        
        return recordData;
    }
    
    /**
     * Get record context with commonly used fields (optimized for performance)
     * Prioritizes commonly visible fields typically found on page layouts
     */
    public static Map<String, Object> getRecordContext(String recordId, String objectApiName) {
        Map<String, Object> recordData = new Map<String, Object>();
        
        if (String.isBlank(recordId) || String.isBlank(objectApiName)) {
            return recordData;
        }
        
        try {
            // Common fields that are typically on page layouts across most objects
            Set<String> commonFields = new Set<String>{
                'Name', 'Id', 'CreatedDate', 'CreatedBy', 'CreatedById',
                'LastModifiedDate', 'LastModifiedBy', 'LastModifiedById',
                'Owner', 'OwnerId', 'Status', 'Type', 'Description'
            };
            
            // Build query starting with common fields
            Set<String> fieldNames = new Set<String>(commonFields);
            
            // Get all fields for the object using describe
            Schema.SObjectType objType = Schema.getGlobalDescribe().get(objectApiName);
            if (objType != null) {
                Map<String, Schema.SObjectField> fieldMap = objType.getDescribe().fields.getMap();
                
                // Add common fields that exist on this object (prioritize these)
                for (String commonField : commonFields) {
                    if (fieldMap.containsKey(commonField.toLowerCase())) {
                        Schema.SObjectField field = fieldMap.get(commonField.toLowerCase());
                        Schema.DescribeFieldResult fieldDescribe = field.getDescribe();
                        if (fieldDescribe.isAccessible() && !fieldDescribe.isEncrypted()) {
                            fieldNames.add(fieldDescribe.getName());
                        }
                    }
                }
                
                // Add additional accessible fields up to limit of 45 (we already have ~10 common fields)
                Integer fieldCount = fieldNames.size();
                Integer maxFields = 45; // Total limit
                
                for (String fieldName : fieldMap.keySet()) {
                    if (fieldCount >= maxFields) break;
                    
                    // Skip if already added
                    if (fieldNames.contains(fieldName)) continue;
                    
                    Schema.SObjectField field = fieldMap.get(fieldName);
                    Schema.DescribeFieldResult fieldDescribe = field.getDescribe();
                    
                    // Prioritize: accessible, non-encrypted, updateable or createable (more likely to be on layout)
                    if (fieldDescribe.isAccessible() && !fieldDescribe.isEncrypted()) {
                        // Prefer fields that are likely on layouts (not formula-only, not auto-number)
                        Boolean isLikelyOnLayout = !fieldDescribe.isCalculated() && 
                                                   fieldDescribe.isUpdateable() || 
                                                   fieldDescribe.isCreateable() ||
                                                   fieldDescribe.isCustom();
                        
                        if (isLikelyOnLayout || fieldCount < 30) { // Always add first 30, then be selective
                            fieldNames.add(fieldName);
                            fieldCount++;
                        }
                    }
                }
            }
            
            // Build query
            String query = 'SELECT Id';
            for (String fieldName : fieldNames) {
                if (fieldName != 'Id') { // Don't duplicate Id
                    query += ', ' + fieldName;
                }
            }
            
            query += ' FROM ' + String.escapeSingleQuotes(objectApiName) + ' WHERE Id = :recordId LIMIT 1';
            
            List<SObject> records = Database.query(query);
            
            if (!records.isEmpty()) {
                SObject record = records[0];
                Map<String, Object> fieldMap = record.getPopulatedFieldsAsMap();
                
                // Convert field values to strings for JSON serialization
                for (String fieldName : fieldMap.keySet()) {
                    Object fieldValue = fieldMap.get(fieldName);
                    if (fieldValue != null) {
                        recordData.put(fieldName, String.valueOf(fieldValue));
                    } else {
                        recordData.put(fieldName, null);
                    }
                }
            }
        } catch (Exception e) {
            System.debug('Error getting record context: ' + e.getMessage());
            // Return empty map on error - fail silently
        }
        
        return recordData;
    }
    
    /**
     * Get list view context
     */
    public static Map<String, Object> getListViewContext(String objectApiName, String listViewId) {
        Map<String, Object> listViewInfo = new Map<String, Object>();
        
        if (String.isNotBlank(objectApiName)) {
            listViewInfo.put('objectApiName', objectApiName);
            listViewInfo.put('objectLabel', getObjectLabel(objectApiName));
            if (String.isNotBlank(listViewId)) {
                listViewInfo.put('listViewId', listViewId);
            }
        }
        
        return listViewInfo;
    }
    
    /**
     * Get current user context
     */
    public static Map<String, Object> getUserContext() {
        Map<String, Object> userInfoMap = new Map<String, Object>();
        
        try {
            String userId = UserInfo.getUserId();
            User currentUser = [SELECT Id, Name, Email, Profile.Name, UserRole.Name, Username 
                                FROM User 
                                WHERE Id = :userId 
                                LIMIT 1];
            
            userInfoMap.put('userId', currentUser.Id);
            userInfoMap.put('userName', currentUser.Name);
            userInfoMap.put('userEmail', currentUser.Email);
            userInfoMap.put('username', currentUser.Username);
            userInfoMap.put('profileName', currentUser.Profile.Name);
            if (currentUser.UserRole != null) {
                userInfoMap.put('roleName', currentUser.UserRole.Name);
            }
        } catch (Exception e) {
            System.debug('Error getting user context: ' + e.getMessage());
            // Fallback to UserInfo methods
            userInfoMap.put('userId', UserInfo.getUserId());
            userInfoMap.put('userName', UserInfo.getName());
            userInfoMap.put('userEmail', UserInfo.getUserEmail());
        }
        
        return userInfoMap;
    }
    
    /**
     * Get object label from API name
     */
    private static String getObjectLabel(String objectApiName) {
        try {
            Schema.SObjectType objType = Schema.getGlobalDescribe().get(objectApiName);
            if (objType != null) {
                return objType.getDescribe().getLabel();
            }
        } catch (Exception e) {
            System.debug('Error getting object label: ' + e.getMessage());
        }
        return objectApiName;
    }
    
    /**
     * Wrapper class for context data
     */
    public class RecordContextWrapper {
        @AuraEnabled public String pageType;
        @AuraEnabled public String recordId;
        @AuraEnabled public String objectApiName;
        @AuraEnabled public Map<String, Object> recordData;
        @AuraEnabled public Map<String, Object> listViewInfo;
        @AuraEnabled public Map<String, Object> userInfo;
        
        public RecordContextWrapper() {
            this.recordData = new Map<String, Object>();
            this.listViewInfo = new Map<String, Object>();
            this.userInfo = new Map<String, Object>();
        }
    }
}

