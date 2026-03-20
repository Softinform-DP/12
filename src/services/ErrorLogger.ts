/**
 * ErrorLogger — singleton service for structured error capture.
 *
 * To integrate Sentry in the future:
 *   1. npm install @sentry/vue
 *   2. Call Sentry.init({ dsn: '...' }) in the constructor
 *   3. In captureException call Sentry.captureException(error, { extra: context });
 *   4. In captureMessage call Sentry.captureMessage(message, level);
 */

export type LogLevel = 'fatal' | 'error' | 'warning' | 'info' | 'debug';

export interface ErrorContext {
  [key: string]: unknown;
}

const isDev = import.meta.env.DEV;

class ErrorLogger {
  private static instance: ErrorLogger;

  private constructor() {
    this.registerGlobalHandlers();
  }

  static getInstance(): ErrorLogger {
    if (!ErrorLogger.instance) {
      ErrorLogger.instance = new ErrorLogger();
    }
    return ErrorLogger.instance;
  }

  captureException(error: unknown, context?: ErrorContext): void {
    if (isDev) {
      const err = error instanceof Error ? error : new Error(String(error));
      console.error('[ErrorLogger]', err.message, context ?? {});
    }
  }

  captureMessage(message: string, level: LogLevel = 'info'): void {
    if (isDev) {
      console.warn('[ErrorLogger]', level, message);
    }
  }

  private registerGlobalHandlers(): void {
    window.addEventListener('error', (event: ErrorEvent) => {
      this.captureException(event.error ?? new Error(event.message), {
        source: event.filename,
        lineno: event.lineno,
        colno: event.colno,
      });
    });

    window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
      this.captureException(event.reason, {
        type: 'unhandledrejection',
      });
    });
  }
}

export const errorLogger = ErrorLogger.getInstance();
