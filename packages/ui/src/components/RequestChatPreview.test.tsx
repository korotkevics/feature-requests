import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { RequestChatPreview, parseRequestChatThread } from './RequestChatPreview';

describe('RequestChatPreview', () => {
  it('parses Request -> Completed -> Reopened -> active completionFeedback as chat turns', () => {
    const desc = [
      'Initial feature request details.',
      '---\n**Completed** (2026-11-14 18:00): First attempt done.',
      '---\n**Reopened** (2026-11-15 09:30): Please also handle edge case X.',
    ].join('\n\n');

    const turns = parseRequestChatThread(
      desc,
      'Handled edge case X and redeployed.',
      '2026-11-14T15:00:00',
      '2026-11-15T10:15:00'
    );

    expect(turns).toHaveLength(4);
    expect(turns[0]).toMatchObject({
      role: 'requester',
      label: 'Request',
      body: 'Initial feature request details.',
    });
    expect(turns[1]).toMatchObject({
      role: 'agent',
      label: 'Completed',
      timestamp: '2026-11-14 18:00',
      body: 'First attempt done.',
    });
    expect(turns[2]).toMatchObject({
      role: 'requester',
      label: 'Reopened',
      timestamp: '2026-11-15 09:30',
      body: 'Please also handle edge case X.',
    });
    expect(turns[3]).toMatchObject({
      role: 'agent',
      label: 'Completed',
      body: 'Handled edge case X and redeployed.',
    });
  });

  it('renders chat bubbles for requester and agent turns', () => {
    const desc = 'Fix chart tooltip\n\n---\n**Completed** (2026-11-14 18:00): Fixed tooltip.\n\n---\n**Reopened** (2026-11-15 09:30): Still clipped on mobile.';

    render(<RequestChatPreview description={desc} completionFeedback="Added responsive padding." />);

    expect(screen.getByTestId('request-chat-preview')).toBeInTheDocument();
    expect(screen.getByText('You · Request')).toBeInTheDocument();
    expect(screen.getAllByText('Agent · Completed')).toHaveLength(2);
    expect(screen.getByText('You · Reopened')).toBeInTheDocument();
    expect(screen.getByText('Fix chart tooltip')).toBeInTheDocument();
    expect(screen.getByText('Still clipped on mobile.')).toBeInTheDocument();
    expect(screen.getByText('Added responsive padding.')).toBeInTheDocument();
  });

  it('renders safe data:image Markdown images and blocks unsafe data URLs', () => {
    const pngDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const desc = `Look at this:\n\n![bug](${pngDataUrl})\n\n![bad](data:text/html;base64,PHNjcmlwdD4=)`;

    render(<RequestChatPreview description={desc} />);

    const bugImg = screen.getByAltText('bug') as HTMLImageElement;
    expect(bugImg).toBeInTheDocument();
    expect(bugImg.getAttribute('src')).toBe(pngDataUrl);
    expect(bugImg.style.maxWidth).toBe('100%');

    const badImg = screen.getByAltText('bad') as HTMLImageElement;
    expect(badImg.getAttribute('src') || '').toBe('');
  });

  it('allows avif data:image URLs and blocks svg+xml data URLs', () => {
    const avifDataUrl = 'data:image/avif;base64,AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYx';
    const svgDataUrl = 'data:image/svg+xml;base64,PHN2Zy8+';
    const desc = `![avif](${avifDataUrl})\n\n![svg](${svgDataUrl})`;

    render(<RequestChatPreview description={desc} />);

    expect((screen.getByAltText('avif') as HTMLImageElement).getAttribute('src')).toBe(avifDataUrl);
    expect((screen.getByAltText('svg') as HTMLImageElement).getAttribute('src') || '').toBe('');
  });
});
