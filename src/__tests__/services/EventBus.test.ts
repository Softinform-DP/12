import { describe, it, expect, vi } from 'vitest';
import { EventBus } from '../../services/EventBus';

describe('EventBus', () => {
  it('emits and receives events', () => {
    const bus = new EventBus();
    const handler = vi.fn();

    bus.on('test', handler);
    bus.emit('test', 'hello');

    expect(handler).toHaveBeenCalledWith('hello');
  });

  it('supports multiple handlers', () => {
    const bus = new EventBus();
    const h1 = vi.fn();
    const h2 = vi.fn();

    bus.on('test', h1);
    bus.on('test', h2);
    bus.emit('test', 42);

    expect(h1).toHaveBeenCalledWith(42);
    expect(h2).toHaveBeenCalledWith(42);
  });

  it('returns unsubscribe function', () => {
    const bus = new EventBus();
    const handler = vi.fn();

    const unsub = bus.on('test', handler);
    unsub();
    bus.emit('test', 'hello');

    expect(handler).not.toHaveBeenCalled();
  });

  it('off removes all handlers for event', () => {
    const bus = new EventBus();
    const handler = vi.fn();

    bus.on('test', handler);
    bus.off('test');
    bus.emit('test', 'hello');

    expect(handler).not.toHaveBeenCalled();
  });

  it('clear removes all handlers', () => {
    const bus = new EventBus();
    const h1 = vi.fn();
    const h2 = vi.fn();

    bus.on('a', h1);
    bus.on('b', h2);
    bus.clear();

    bus.emit('a', 1);
    bus.emit('b', 2);

    expect(h1).not.toHaveBeenCalled();
    expect(h2).not.toHaveBeenCalled();
  });

  it('handler error does not break other handlers', () => {
    const bus = new EventBus();
    const h1 = vi.fn(() => { throw new Error('boom'); });
    const h2 = vi.fn();

    bus.on('test', h1);
    bus.on('test', h2);

    // Should not throw
    bus.emit('test', 'data');

    expect(h1).toHaveBeenCalled();
    expect(h2).toHaveBeenCalled();
  });

  it('emitting unknown event does nothing', () => {
    const bus = new EventBus();
    // Should not throw
    bus.emit('nonexistent', 'data');
  });
});
