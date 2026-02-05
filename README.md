# Agentforce Custom Component for Utility Bar

A Salesforce Lightning Web Component that enables voice and text interaction with Agentforce AI agents directly from the Salesforce Utility Bar.

![Agentforce Custom Component Screenshot](Agentforce%20Custom%20Component%20Screenshot.png)

## Features

- **Text Mode**: Type messages to interact with Agentforce agents
- **Whisper Mode**: Press-and-hold to speak, agent responds with text
- **Voice Mode**: Full voice conversation with ElevenLabs text-to-speech
- **Agent Selection**: Card-based picker for available Agentforce agents
- **Record Context**: Automatically passes current record context to agents
- **Voice Customization**: Adjust voice stability, similarity, speed, style, and tone
- **Voice Optimization**: AI-powered optimization of long responses for natural speech
- **Auto-Navigation**: Optionally navigate to records mentioned by the agent

## Prerequisites

- Salesforce org with Agentforce enabled
- Active Agentforce agents (InternalCopilot type)
- ElevenLabs API key (for voice features)
- Custom Agent Invocable Action configured for your agent

## Installation

### 1. Deploy to Salesforce

```bash
# Clone the repository
git clone https://github.com/YOUR_USERNAME/agentforce-utility-bar.git
cd agentforce-utility-bar

# Deploy to your org
sf project deploy start --target-org YOUR_ORG_ALIAS
```

### 2. Configure Custom Settings

1. Go to **Setup > Custom Settings**
2. Click **Manage** next to **AF Custom Utility Settings**
3. Click **New** to create an org-wide default
4. Set:
   - **Enabled**: Checked
   - **ElevenLabs API Key**: Your ElevenLabs API key (get one at [elevenlabs.io](https://elevenlabs.io))

### 3. Create Custom Agent Invocable Action

1. Go to **Setup > Custom Agent Invocable Actions**
2. Click **New**
3. Select your Agentforce agent
4. Set the DeveloperName to `generateAiAgentResponse`
5. Configure inputs/outputs and save

### 4. Add Remote Site Setting

1. Go to **Setup > Remote Site Settings**
2. Ensure `ElevenLabsAPI` exists pointing to `https://api.elevenlabs.io`

### 5. Add to Utility Bar

1. Go to **Setup > App Manager**
2. Edit your Lightning App
3. Navigate to **Utility Items**
4. Click **Add Utility Item**
5. Select **AF Custom Utility Wrapper**
6. Configure label (e.g., "Agentforce") and icon
7. Save

## Configuration

### Org Settings (AF_Custom_Utility_Settings__c)

| Field | Description |
|-------|-------------|
| Enabled__c | Master on/off switch for the component |
| ElevenLabs_API_Key__c | Your ElevenLabs API key for voice features |
| Enable_Summarization__c | Enable AI voice optimization |
| Summarization_Threshold__c | Character count threshold for optimization |

### User Settings (AF_Custom_Utility_User_Settings__c)

Users can customize their experience in the Settings panel:

- **AI Voice**: Choose from 16 ElevenLabs voices
- **Stability**: Voice consistency (0-100%)
- **Clarity + Similarity**: Voice similarity boost (0-100%)
- **Speed**: Speech rate (0.7x - 1.2x)
- **Expression**: Style/expression level (0-100%)
- **Voice Optimization**: Brief/Balanced/Detailed verbosity
- **Voice Tone**: Professional/Friendly/Casual
- **Auto-Navigate**: Automatically open mentioned records

## Architecture

```
LWC Components
├── afCustomUtility          # Main voice/text interface
├── afCustomUtilityConfig    # Setup wizard
└── afCustomUtilityWrapper   # Utility bar wrapper (checks enabled state)

Apex Services
├── AFCustomUtilityController       # Main controller
├── AFCustomUtilityAgentService     # Invocable Action calls
├── AFCustomUtilityConfigService    # Configuration management
├── AFCustomUtilityElevenLabsService    # ElevenLabs TTS/STT
├── AFCustomUtilityRecordContextService # Page context detection
├── AFCustomUtilitySummarizationService # Response summarization
├── AFCustomUtilityUserSettingsService  # User preferences
├── AFCustomUtilityVoiceOptimizationService # Voice optimization
└── AFCustomUtilityDebugLogger      # Debug logging

Custom Settings
├── AF_Custom_Utility_Settings__c      # Org config
└── AF_Custom_Utility_User_Settings__c # User preferences
```

## Usage

1. Click the Agentforce icon in your utility bar
2. Select an AI agent from the card grid
3. Choose your interaction mode:
   - **Text**: Type and send messages
   - **Whisper**: Hold the button to speak, release to send
   - **Voice**: Continuous voice conversation
4. Use the Settings panel to customize voice and behavior

## Troubleshooting

### Agent not responding
- Verify the Custom Agent Invocable Action is configured correctly
- Check that the agent is Active in Setup > Agentforce Agents
- Review debug logs for errors

### Voice not working
- Confirm ElevenLabs API key is set in Custom Settings
- Check that the Remote Site Setting exists for api.elevenlabs.io
- Ensure your browser allows microphone access

### Component not appearing
- Verify Enabled__c is checked in Custom Settings
- Confirm the user has the AF_Custom_Utility_Access permission set
- Check that the component is added to the Lightning App's Utility Items

## License

MIT License - see [LICENSE](LICENSE)

## Credits

Created by Patrick Dennis and Claude
