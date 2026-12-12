import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import bootstrapCss from 'bootstrap/dist/css/bootstrap.min.css?inline';
import SuggestionCapture from './components/SuggestionCapture';

class FeatureRequestsCaptureElement extends HTMLElement {
  private root: Root | null = null;
  private mountEl: HTMLDivElement | null = null;

  static get observedAttributes() {
    return ['project', 'api-url'];
  }

  connectedCallback() {
    if (!this.root) {
      const shadow = this.shadowRoot ?? this.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = bootstrapCss;
      this.mountEl = document.createElement('div');
      this.mountEl.setAttribute('data-bs-theme', 'dark');
      shadow.replaceChildren(style, this.mountEl);
      this.root = createRoot(this.mountEl);
    }
    this.render();
  }

  attributeChangedCallback() {
    this.render();
  }

  disconnectedCallback() {
    this.root?.unmount();
    this.root = null;
    this.mountEl = null;
  }

  private render() {
    if (!this.root || !this.mountEl) return;
    const project = this.getAttribute('project') || 'default';
    const apiBaseUrl = this.getAttribute('api-url') || 'http://requests.localhost/api/requests';
    this.root.render(
      React.createElement(SuggestionCapture, {
        project,
        apiBaseUrl,
        modalContainer: this.mountEl,
      })
    );
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('feature-requests-capture')) {
  customElements.define('feature-requests-capture', FeatureRequestsCaptureElement);
}
