import { LightningElement, track } from 'lwc';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import { NavigationMixin } from 'lightning/navigation';
import getConfiguration from '@salesforce/apex/AFCustomUtilityConfigService.getConfiguration';
import saveConfiguration from '@salesforce/apex/AFCustomUtilityConfigService.saveConfiguration';

export default class AFCustomUtilityConfig extends NavigationMixin(LightningElement) {
    @track enabled = false;
    @track errorMessage = '';
    @track successMessage = '';
    @track isSaving = false;
    @track currentStep = 1;
    
    originalEnabled = false;

    connectedCallback() {
        this.currentStep = 1;
        this.loadConfiguration();
    }

    async loadConfiguration() {
        try {
            const config = await getConfiguration();
            if (config) {
                this.enabled = config.enabled === true;
                this.originalEnabled = this.enabled;
                
                // If enabled, go to step 3 (complete)
                if (this.enabled) {
                    this.currentStep = 3;
                } else {
                    this.currentStep = 1;
                }
            } else {
                this.currentStep = 1;
            }
        } catch (error) {
            console.error('Error loading configuration:', error);
            this.currentStep = 1;
            this.showError('Failed to load configuration', error.body?.message || error.message);
        }
    }

    // Step visibility getters
    get showStep1() {
        return this.currentStep === 1;
    }

    get showStep2() {
        return this.currentStep === 2;
    }

    get showStep3() {
        return this.currentStep === 3;
    }

    get step1Complete() {
        return this.enabled;
    }

    get step2Complete() {
        return true; // Step 2 is just informational now
    }

    get step3Complete() {
        return this.currentStep === 3;
    }

    // Step indicator classes
    get step1IndicatorClass() {
        let classes = 'step-item';
        if (this.currentStep === 1) classes += ' step-active';
        if (this.currentStep > 1) classes += ' step-complete';
        return classes;
    }

    get step2IndicatorClass() {
        let classes = 'step-item';
        if (this.currentStep === 2) classes += ' step-active';
        if (this.currentStep > 2) classes += ' step-complete';
        return classes;
    }

    get step3IndicatorClass() {
        let classes = 'step-item';
        if (this.currentStep === 3) classes += ' step-active';
        return classes;
    }

    get saveButtonLabel() {
        if (this.currentStep === 1) return this.enabled ? 'Next' : 'Save & Continue';
        if (this.currentStep === 2) return 'Next';
        return 'Save';
    }

    handleEnableChange(event) {
        this.enabled = event.detail.checked;
        this.clearMessages();
        if (this.enabled && this.currentStep === 1) {
            // After enabling, move to step 2 (instructions)
            setTimeout(() => {
                this.currentStep = 2;
            }, 100);
        } else if (!this.enabled) {
            this.currentStep = 1;
        }
    }

    async handleSave() {
        this.clearMessages();

        if (this.currentStep === 1) {
            // Save enable/disable state and move to step 2
            this.isSaving = true;
            try {
                await saveConfiguration({
                    enabled: this.enabled,
                    connectedAppId: '' // No longer needed, but keep for backward compatibility
                });
                this.originalEnabled = this.enabled;
                
                if (this.enabled) {
                    this.currentStep = 2;
                }
                this.successMessage = 'Configuration saved successfully!';
                this.showToast('Success', 'Configuration saved successfully!', 'success');
            } catch (error) {
                this.showError('Failed to save configuration', error.body?.message || error.message);
            } finally {
                this.isSaving = false;
            }
            return;
        }

        if (this.currentStep === 2) {
            // Move to step 3 (complete)
            this.currentStep = 3;
            return;
        }

        // Step 3 - final save (though nothing new to save)
        this.isSaving = true;
        try {
            await saveConfiguration({
                enabled: this.enabled,
                connectedAppId: ''
            });
            this.successMessage = 'Setup complete!';
            this.showToast('Success', 'Setup complete!', 'success');
        } catch (error) {
            this.showError('Failed to save configuration', error.body?.message || error.message);
        } finally {
            this.isSaving = false;
        }
    }

    handleCancel() {
        this.enabled = this.originalEnabled;
        this.clearMessages();
        if (this.originalEnabled) {
            this.currentStep = 3;
        } else {
            this.currentStep = 1;
        }
    }

    handleOpenAppManager() {
        this[NavigationMixin.Navigate]({
            type: 'standard__webPage',
            attributes: { url: '/lightning/setup/AppManager/home' }
        });
    }

    handleOpenInvocableActions() {
        // Navigate to Custom Agent Invocable Actions setup
        this[NavigationMixin.Navigate]({
            type: 'standard__webPage',
            attributes: { url: '/lightning/setup/CustomAgentInvocableActions/home' }
        });
    }

    handleTestAgentforce Custom Utility() {
        this[NavigationMixin.Navigate]({
            type: 'standard__namedPage',
            attributes: { pageName: 'home' }
        });
    }

    clearMessages() {
        this.errorMessage = '';
        this.successMessage = '';
    }

    showError(title, message) {
        this.errorMessage = message;
        this.showToast(title, message, 'error');
    }

    showToast(title, message, variant) {
        const evt = new ShowToastEvent({ title, message, variant, mode: 'sticky' });
        this.dispatchEvent(evt);
    }

    get isSavingOrCannotProceed() {
        return this.isSaving;
    }

    get isComplete() {
        return this.currentStep === 3 && this.enabled;
    }
}
