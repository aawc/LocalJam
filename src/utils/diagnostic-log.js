/**
 * LocalJam - Zero-Dependency Diagnostic Error Ring Buffer
 * Leaf module storing recent runtime diagnostic warnings and errors in memory
 * so core modules (such as audio-engine) can record errors without circular deps.
 */

export const MAX_ERROR_LOGS = 25;
const errorLogRingBuffer = [];

/**
 * Records a runtime diagnostic warning or error into an in-memory ring buffer.
 * @param {Error|string} error
 * @param {string} [context]
 */
export function recordDiagnosticError(error, context = '') {
  try {
    const entry = {
      timestamp: new Date().toISOString(),
      message: error?.message || String(error),
      name: error?.name || 'Error',
      stack: error?.stack ? String(error.stack).slice(0, 300) : null,
      context: context || null
    };

    errorLogRingBuffer.push(entry);
    if (errorLogRingBuffer.length > MAX_ERROR_LOGS) {
      errorLogRingBuffer.shift();
    }
  } catch (_) {}
}

/**
 * Returns a copy of recent recorded diagnostic errors.
 * @returns {Array<object>}
 */
export function getDiagnosticErrors() {
  return [...errorLogRingBuffer];
}

/**
 * Clears the diagnostic error ring buffer.
 */
export function clearDiagnosticErrors() {
  errorLogRingBuffer.length = 0;
}
