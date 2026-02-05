import { LightningElement, track } from 'lwc';
import getConfiguration from '@salesforce/apex/AFCustomUtilityController.getConfiguration';

export default class AFCustomUtilityWrapper extends LightningElement {
    @track isEnabled = false;

    connectedCallback() {
        this.loadConfiguration();
    }

    async loadConfiguration() {
        try {
            const config = await getConfiguration();
            this.isEnabled = config && config.enabled === true;
        } catch (error) {
            console.error('Error loading configuration:', error);
            this.isEnabled = false;
        }
    }
}





