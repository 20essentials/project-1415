// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  fetchConfig: vi.fn(),
  fetchHistory: vi.fn(),
  stream: vi.fn(),
  submitContact: vi.fn(),
}));

vi.mock('@/features/smart-chat/chat-client', () => ({
  fetchSmartChatConfig: mocks.fetchConfig,
  fetchSmartChatHistory: mocks.fetchHistory,
  streamSmartChatMessage: mocks.stream,
  submitSmartChatContact: mocks.submitContact,
  mergeChatMessages: (current: unknown[], incoming: unknown[]) => [...current, ...incoming],
  replaceDraftMessage: (current: Array<{ _id: string | null }>, draftId: string, incoming: unknown) => [
    ...current.filter((message) => message._id !== draftId),
    incoming,
  ],
  SmartChatClientError: class extends Error {
    readonly code: string;
    readonly status: number;
    constructor(code: string, status: number) {
      super(code);
      this.code = code;
      this.status = status;
    }
  },
}));

vi.mock('vlist/react', () => ({
  useVList: () => ({
    containerRef: { current: null },
    instanceRef: { current: null },
    getInstance: () => null,
  }),
  useVListEvent: () => undefined,
}));

vi.mock('@/features/smart-chat/stream-smoother', () => ({
  SMOOTHER_TICK_MS: 0,
  SMOOTHER_DRAIN_TICKS: 1,
  StreamSmoother: class {
    fullText = '';
    constructor(private readonly render: (text: string) => void) {}
    append(chunk: string) {
      this.fullText += chunk;
      this.render(this.fullText);
    }
    reset() {
      this.fullText = '';
      this.render('');
    }
    drain(): Promise<string> {
      return Promise.resolve(this.fullText);
    }
    dispose() {
      this.reset();
    }
  },
}));

import { SmartChat } from '@/features/smart-chat/smart-chat';
import { SmartChatClientError } from '@/features/smart-chat/chat-client';
import type { PublicSmartChatConfig } from '@/features/smart-chat/chat';

const config: PublicSmartChatConfig = {
  enabled: true,
  name: 'Flora',
  avatarUrl: null,
  introduction: 'Hi, I am Flora.',
  introductions: { ai: 'Hi, I am Flora.', wixUser: null, offline: null },
  legalDisclaimer: null,
  engage: null,
  suggestions: {
    enabled: true,
    questions: ['Which plant is easiest?'],
    introduction: null,
    displayWhenMinimized: false,
  },
  appearance: 'DESKTOP_AND_MOBILE',
  autoOpen: false,
  pages: null,
  activeHandlers: ['AI'],
  contact: null,
  whatsapp: null,
  offline: { hideWidget: false, allowChat: false, showContactForm: false, introduction: null },
  wixUser: null,
};

beforeEach(() => {
  mocks.fetchConfig.mockReset().mockResolvedValue(config);
  mocks.fetchHistory.mockReset().mockResolvedValue({ messages: [], nextCursor: null });
  mocks.stream.mockReset();
  mocks.submitContact.mockReset();
  window.sessionStorage.clear();

  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: true,
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }),
  });
});

describe('SmartChat', () => {
  it('opens the panel and sends a suggestion through the stream', async () => {
    const stream = mocks.stream.mockImplementation(
      async (_text: string, handlers: { onChunk: (chunk: string) => void }) => {
        handlers.onChunk('Try the **Cape Sundew**.');
        return new Promise(() => undefined);
      },
    );

    render(<SmartChat />);

    const launcher = await screen.findByLabelText('smart-chat.open');
    expect(launcher).toHaveAttribute('href', '/contact');

    fireEvent.click(launcher);

    expect(await screen.findByLabelText('smart-chat.title')).toBeInTheDocument();
    expect(screen.getByText('Hi, I am Flora.')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Which plant is easiest?'));

    await waitFor(() => {
      expect(stream).toHaveBeenCalledWith(
        'Which plant is easiest?',
        expect.any(Object),
        expect.any(AbortSignal),
      );
    });

    expect(await screen.findByText('Try the', { exact: false })).toBeInTheDocument();
    expect(await screen.findByText('Cape Sundew')).toBeInTheDocument();
  });

  it('offers the contact form when the quota card appears', async () => {
    mocks.stream.mockRejectedValue(new SmartChatClientError('OUT_OF_QUOTA', 400));
    mocks.fetchConfig.mockResolvedValue({
      ...config,
      contact: { enabled: true, introMessage: null, successMessage: null, fields: { name: true, email: true, phone: true, message: true, requiredName: false, requiredEmail: true, requiredPhone: false, requiredMessage: false } },
    });

    render(<SmartChat />);

    const launcher = await screen.findByLabelText('smart-chat.open');
    fireEvent.click(launcher);

    fireEvent.click(await screen.findByText('Which plant is easiest?'));

    expect(await screen.findByText('smart-chat.quota')).toBeInTheDocument();
    const errorCard = screen.getByText('smart-chat.quota').closest('.pp-chat-error');
    fireEvent.click(errorCard?.querySelector('button') as HTMLButtonElement);

    expect(screen.getByLabelText('smart-chat.contact-email')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('smart-chat.close-form'));

    expect(await screen.findByText('smart-chat.quota')).toBeInTheDocument();
  });
});
