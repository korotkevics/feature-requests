import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import FeatureRequestModal from './FeatureRequestModal';

describe('FeatureRequestModal image support', () => {
  it('inserts Markdown image on paste of an image file', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(
      <FeatureRequestModal
        show={true}
        onHide={vi.fn()}
        onSubmit={onSubmit}
      />
    );

    const textarea = screen.getByLabelText(/Description/i);
    const file = new File(['png-bytes'], 'snip.png', { type: 'image/png' });

    fireEvent.paste(textarea, {
      clipboardData: {
        items: [{ kind: 'file', type: 'image/png', getAsFile: () => file }],
        files: [file],
      },
    });

    await waitFor(() => {
      expect((textarea as HTMLTextAreaElement).value).toMatch(/!\[snip\.png\]\(data:image\/png;base64,/);
    });
  });

  it('inserts Markdown image on drop of an image file', async () => {
    render(
      <FeatureRequestModal
        show={true}
        onHide={vi.fn()}
        onSubmit={vi.fn().mockResolvedValue(undefined)}
      />
    );

    const textarea = screen.getByLabelText(/Description/i);
    const file = new File(['jpg-bytes'], 'chart.jpg', { type: 'image/jpeg' });

    fireEvent.drop(textarea, {
      dataTransfer: {
        files: [file],
        types: ['Files'],
      },
    });

    await waitFor(() => {
      expect((textarea as HTMLTextAreaElement).value).toMatch(/!\[chart\.jpg\]\(data:image\/jpeg;base64,/);
    });
  });

  it('inserts Markdown image via Attach image file input and rejects oversized images', async () => {
    render(
      <FeatureRequestModal
        show={true}
        onHide={vi.fn()}
        onSubmit={vi.fn().mockResolvedValue(undefined)}
      />
    );

    const input = screen.getByLabelText('Attach image') as HTMLInputElement;
    const smallFile = new File(['webp-bytes'], 'clip.webp', { type: 'image/webp' });
    fireEvent.change(input, { target: { files: [smallFile] } });

    const textarea = screen.getByLabelText(/Description/i) as HTMLTextAreaElement;
    await waitFor(() => {
      expect(textarea.value).toMatch(/!\[clip\.webp\]\(data:image\/webp;base64,/);
    });

    const bigFile = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'huge.png', { type: 'image/png' });
    fireEvent.change(input, { target: { files: [bigFile] } });

    expect(await screen.findByText('Image must be 5 MB or smaller.')).toBeInTheDocument();
  });

  it('drags modal dialog when rendered inside a Shadow DOM container', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const shadow = host.attachShadow({ mode: 'open' });
    const mount = document.createElement('div');
    shadow.appendChild(mount);

    render(
      <FeatureRequestModal
        show={true}
        onHide={vi.fn()}
        onSubmit={vi.fn().mockResolvedValue(undefined)}
        container={mount}
      />
    );

    const header = shadow.querySelector('.modal-header') as HTMLElement;
    const dialog = shadow.querySelector('.modal-dialog') as HTMLElement;
    expect(header).toBeTruthy();
    expect(dialog).toBeTruthy();

    fireEvent.mouseDown(header, { button: 0, clientX: 100, clientY: 100 });
    fireEvent.mouseMove(window, { clientX: 145, clientY: 130 });
    fireEvent.mouseUp(window);

    expect(dialog.style.transform).toBe('translate(45px, 30px)');
    host.remove();
  });

  it('accepts AVIF images and rejects unsupported image MIME types like SVG and BMP', async () => {
    render(
      <FeatureRequestModal
        show={true}
        onHide={vi.fn()}
        onSubmit={vi.fn().mockResolvedValue(undefined)}
      />
    );

    const input = screen.getByLabelText('Attach image') as HTMLInputElement;
    const textarea = screen.getByLabelText(/Description/i) as HTMLTextAreaElement;

    const avifFile = new File(['avif-bytes'], 'photo.avif', { type: 'image/avif' });
    fireEvent.change(input, { target: { files: [avifFile] } });
    await waitFor(() => {
      expect(textarea.value).toMatch(/!\[photo\.avif\]\(data:image\/avif;base64,/);
    });

    const svgFile = new File(['<svg/>'], 'icon.svg', { type: 'image/svg+xml' });
    fireEvent.change(input, { target: { files: [svgFile] } });
    expect(await screen.findByText(/Unsupported image type/i)).toBeInTheDocument();
    expect(textarea.value).not.toContain('icon.svg');

    const bmpFile = new File(['bmp-bytes'], 'old.bmp', { type: 'image/bmp' });
    fireEvent.drop(textarea, {
      dataTransfer: { files: [bmpFile], types: ['Files'] },
    });
    expect(await screen.findByText(/Unsupported image type/i)).toBeInTheDocument();
    expect(textarea.value).not.toContain('old.bmp');
  });
});
