jest.mock('providers/Theme', () => ({
  useTheme: () => ({
    displayedTheme: 'dark',
    theme: {
      text: '#fff',
      background: { base: '#fff', crust: '#333' },
      border: { radius: { lg: '8px' }, subtle: '#444' }
    }
  })
}));

import React from 'react';
import { act, render, screen, within } from '@testing-library/react';
import toast from 'react-hot-toast';
import ToastStack from './index';

const raise = (fn) => act(() => {
  fn();
});

const statuses = () => within(screen.getByTestId('toaster')).queryAllByRole('status');

const wrappers = () => Array.from(screen.getByTestId('toaster').firstElementChild.children);

describe('<ToastStack />', () => {
  afterEach(() => {
    act(() => {
      toast.remove();
    });
  });

  it('renders the toaster container before anything is raised', () => {
    render(<ToastStack />);

    expect(screen.getByTestId('toaster')).toBeInTheDocument();
    expect(statuses()).toHaveLength(0);
  });

  it('stacks above every other layer in the app', () => {
    render(<ToastStack />);

    // CodeEditor hints and the row-drag ghost both sit at 10000.
    expect(Number(screen.getByTestId('toaster').style.zIndex)).toBeGreaterThan(10000);
  });

  // jsdom does no layout, so this pins the cause rather than the symptom: a shrink-wrapped pile
  // leaves an absolutely positioned toast resolving its width against zero, which wraps the
  // message to one character per line.
  it('gives the pile a width for its toasts to resolve against', () => {
    render(<ToastStack />);
    raise(() => toast.error('request failed'));

    const pile = screen.getByTestId('toaster').firstElementChild;
    expect(pile).toHaveStyle({ width: '100%' });
    expect(pile.firstElementChild).toHaveStyle({ left: '50%' });
  });

  it('gives every toast one width, so the pile edges line up', () => {
    render(<ToastStack />);
    raise(() => {
      toast.success('Saved');
      toast.error('enoent: /a/very/long/path/that/has/to/wrap/onto/several/lines.bru');
    });

    const widths = wrappers().map((wrapper) => wrapper.style.width);
    expect(new Set(widths).size).toBe(1);
    expect(widths[0]).not.toBe('auto');
  });

  it('lets a custom toast keep the width its own layout sets', () => {
    render(<ToastStack />);
    raise(() => toast.custom(<div>report</div>));

    expect(wrappers()[0]).toHaveStyle({ width: 'auto' });
  });

  it('clips a toast behind the front one on the card, keeping its edge and shadow', () => {
    render(<ToastStack />);
    raise(() => {
      toast.error('first');
      toast.error('second');
    });

    // Nothing above the card may clip, or the rounded bottom and the shadow are cut off.
    wrappers().forEach((wrapper) => {
      expect(wrapper.style.overflow).toBe('');
      expect(wrapper.style.height).toBe('');
    });
  });

  it('renders a raised toast', () => {
    render(<ToastStack />);
    raise(() => toast.error('request failed'));

    expect(statuses()).toHaveLength(1);
    expect(screen.getByText('request failed')).toBeInTheDocument();
  });

  it('collapses a repeated message into a single counted toast', () => {
    render(<ToastStack />);
    raise(() => {
      toast.error('request failed');
      toast.error('request failed');
      toast.error('request failed');
    });

    expect(statuses()).toHaveLength(1);
    expect(screen.getByText('×3')).toBeInTheDocument();
  });

  it('bumps the count in place, without remounting the card', () => {
    render(<ToastStack />);
    raise(() => toast.error('request failed'));
    const card = wrappers()[0];

    raise(() => toast.error('request failed'));

    // Same node, so the enter animation does not replay for what is only a count change.
    expect(wrappers()[0]).toBe(card);
    expect(screen.getByText('×2')).toBeInTheDocument();
  });

  it('does not reshuffle the pile when an older message repeats', () => {
    render(<ToastStack />);
    raise(() => {
      toast.error('older');
      toast.error('newer');
    });
    const [front, behind] = wrappers();

    raise(() => toast.error('older'));

    expect(wrappers()[0]).toBe(front);
    expect(wrappers()[1]).toBe(behind);
  });

  it('leaves the count off a toast raised once', () => {
    render(<ToastStack />);
    raise(() => toast.error('request failed'));

    expect(screen.queryByText(/^×/)).not.toBeInTheDocument();
  });

  it('keeps the count out of the status node so text assertions stay exact', () => {
    render(<ToastStack />);
    raise(() => {
      toast.error('request failed');
      toast.error('request failed');
    });

    expect(statuses()[0]).toHaveTextContent('request failed');
    expect(statuses()[0]).not.toHaveTextContent('×2');
  });

  it('shows at most three toasts at once', () => {
    render(<ToastStack />);
    raise(() => {
      ['one', 'two', 'three', 'four', 'five'].forEach((message) => toast.error(message));
    });

    expect(statuses()).toHaveLength(3);
  });

  it('keeps the newest toasts when the stack overflows', () => {
    render(<ToastStack />);
    raise(() => {
      ['one', 'two', 'three', 'four'].forEach((message) => toast.error(message));
    });

    expect(screen.getByText('four')).toBeInTheDocument();
    expect(screen.queryByText('one')).not.toBeInTheDocument();
  });

  it('renders custom toasts raw, without a toast bar', () => {
    render(<ToastStack />);
    raise(() => toast.custom(<div data-testid="import-report">report</div>));

    expect(screen.getByTestId('import-report')).toBeInTheDocument();
  });

  it('does not merge two custom toasts that render the same node', () => {
    render(<ToastStack />);
    const node = <div>report</div>;
    raise(() => {
      toast.custom(node);
      toast.custom(node);
    });

    expect(screen.getAllByText('report')).toHaveLength(2);
  });

  it('outlives the old 2s default for an error raised without options', () => {
    jest.useFakeTimers();
    try {
      render(<ToastStack />);
      raise(() => toast.error('enoent: /some/very/long/path/to/a/collection.bru'));

      act(() => {
        jest.advanceTimersByTime(3000);
      });
      expect(statuses()).toHaveLength(1);

      act(() => {
        jest.advanceTimersByTime(5000);
      });
      expect(statuses()).toHaveLength(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it('clears a success sooner than an error', () => {
    jest.useFakeTimers();
    try {
      render(<ToastStack />);
      raise(() => {
        toast.success('saved');
        toast.error('failed');
      });

      // Past the success duration plus the exit animation, but well short of the error's.
      act(() => {
        jest.advanceTimersByTime(4000);
      });

      expect(screen.queryByText('saved')).not.toBeInTheDocument();
      expect(screen.getByText('failed')).toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });

  it('expires a toast once its duration elapses', () => {
    jest.useFakeTimers();
    try {
      render(<ToastStack />);
      raise(() => toast.error('request failed', { duration: 1000 }));
      expect(statuses()).toHaveLength(1);

      act(() => {
        jest.advanceTimersByTime(5000);
      });

      expect(statuses()).toHaveLength(0);
    } finally {
      jest.useRealTimers();
    }
  });
});
