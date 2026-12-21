export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function describeError(error: unknown, depth = 0): string[] {
  if (depth > 3) return ['[cause depth exceeded]'];
  if (error instanceof Error) {
    const lines = [`${error.name}: ${error.message}`];
    if (error.stack) lines.push(error.stack);
    const cause = (error as Error & { cause?: unknown }).cause;
    if (cause !== undefined) {
      lines.push('Caused by:', ...describeError(cause, depth + 1));
    }
    return lines;
  }
  if (typeof error === 'object' && error !== null) {
    try {
      return [JSON.stringify(error)];
    } catch {
      return [String(error)];
    }
  }
  return [String(error)];
}

export function formatErrorLog(error: unknown, context: string): string {
  const lines = [`[${new Date().toISOString()}] ${context}`, ...describeError(error)];
  if (typeof window !== 'undefined') {
    lines.push(
      `Page: ${window.location.href}`,
      `Runtime: ${navigator.userAgent}`,
      `Cross-origin isolated: ${typeof crossOriginIsolated !== 'undefined' ? crossOriginIsolated : false}`,
    );
  }
  return lines.join('\n');
}
