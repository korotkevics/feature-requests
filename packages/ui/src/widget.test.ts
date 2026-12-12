import { describe, it, expect } from 'vitest';
import './widget';

describe('feature-requests-capture custom element', () => {
  it('registers <feature-requests-capture> and mounts inside Shadow DOM with Bootstrap styles', () => {
    expect(customElements.get('feature-requests-capture')).toBeDefined();

    const el = document.createElement('feature-requests-capture');
    el.setAttribute('project', 'demo-app');
    el.setAttribute('api-url', 'http://requests.localhost/api/requests');
    document.body.appendChild(el);

    expect(el.shadowRoot).not.toBeNull();
    expect(el.shadowRoot?.querySelector('style')).not.toBeNull();

    document.body.removeChild(el);
  });
});
