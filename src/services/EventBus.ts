type Handler<T = unknown> = (payload: T) => void;

/**
 * Simple typed event bus for decoupled communication between layers.
 */
export class EventBus {
  private handlers = new Map<string, Set<Handler>>();

  on<T>(event: string, handler: Handler<T>): () => void {
    if (!this.handlers.has(event)) {
      this.handlers.set(event, new Set());
    }
    this.handlers.get(event)!.add(handler as Handler);

    // Return unsubscribe function
    return () => {
      this.handlers.get(event)?.delete(handler as Handler);
    };
  }

  emit<T>(event: string, payload: T): void {
    const eventHandlers = this.handlers.get(event);
    if (eventHandlers) {
      for (const handler of eventHandlers) {
        try {
          handler(payload);
        } catch (error) {
          // Silently swallow handler errors to prevent breaking other handlers
        }
      }
    }
  }

  off(event: string): void {
    this.handlers.delete(event);
  }

  clear(): void {
    this.handlers.clear();
  }
}

/** Application event names */
export const AppEvents = {
  CALCULATION_SAVED: 'calculation:saved',
  ELEVATOR_SAVED: 'elevator:saved',
  ELEVATOR_DELETED: 'elevator:deleted',
  SETTINGS_CHANGED: 'settings:changed',
  COUNTRY_CHANGED: 'country:changed',
} as const;

/** Singleton event bus */
export const eventBus = new EventBus();
