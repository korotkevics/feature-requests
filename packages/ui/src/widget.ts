import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import SuggestionCapture from './components/SuggestionCapture';

class FeatureRequestsCaptureElement extends HTMLElement {
  private root: Root | null = null;

  static get observedAttributes() {
    return ['project', 'api-url'];
  }

  connectedCallback() {
    if (!this.root) {
      this.root = createRoot(this);
    }
    this.render();
  }

  attributeChangedCallback() {
    this.render();
  }

  disconnectedCallback() {
    this.root?.unmount();
    this.root = null;
  }

  private render() {
    if (!this.root) return;
    const project = this.getAttribute('project') || 'default';
    const apiBaseUrl = this.getAttribute('api-url') || 'http://requests.localhost/api/requests';
    this.root.render(
      React.createElement(SuggestionCapture, {
        project,
        apiBaseUrl,
      })
    );
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('feature-requests-capture')) {
  customElements.define('feature-requests-capture', FeatureRequestsCaptureElement);
}
