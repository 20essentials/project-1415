// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { CommentList } from '@/features/comments/comment-list';

const labels = { empty: 'No clones yet.', anonymous: 'Anonymous' };

afterEach(() => {
  cleanup();
});

describe('CommentList', () => {
  it('renders the empty state when there are no comments', () => {
    render(<CommentList items={[]} labels={labels} locale="en" />);

    expect(screen.getByTestId('comments-empty')).toHaveTextContent('No clones yet.');
  });

  it('renders each comment author, date and paragraph text', () => {
    render(
      <CommentList
        locale="en"
        labels={labels}
        items={[
          {
            id: 'c1',
            authorName: 'Fern Walker',
            authorType: 'member',
            createdDate: new Date('2026-01-02T00:00:00Z'),
            text: 'First paragraph\nSecond paragraph',
          },
        ]}
      />,
    );

    expect(screen.queryByTestId('comments-empty')).toBeNull();
    expect(screen.getByText('Fern Walker')).toBeInTheDocument();
    expect(screen.getByText('FW')).toBeInTheDocument();
    expect(screen.getByText('First paragraph')).toBeInTheDocument();
    expect(screen.getByText('Second paragraph')).toBeInTheDocument();
  });

  it('falls back to the anonymous label when the author name is missing', () => {
    render(
      <CommentList
        locale="en"
        labels={labels}
        items={[
          {
            id: 'c2',
            authorName: '',
            authorType: 'guest',
            createdDate: null,
            text: 'Hello',
          },
        ]}
      />,
    );

    expect(screen.getByText('Anonymous')).toBeInTheDocument();
    expect(screen.getByText('Hello')).toBeInTheDocument();
  });
});
