import { SlookError } from '@slook/client';
import { QueryCache, QueryClient } from '@tanstack/react-query';
import { isCode } from './errors';

/** One place decides what a refused session means for every request. */
export function createQueryClient(onSignedOut: () => void) {
  return new QueryClient({
    queryCache: new QueryCache({
      onError: (error) => {
        if (isCode(error, 'unauthenticated')) onSignedOut();
      },
    }),
    defaultOptions: {
      queries: {
        // Live events say when to read again.
        staleTime: 60_000,
        refetchOnWindowFocus: false,
        retry: (count, error) => count < 2 && !(error instanceof SlookError && error.status < 500),
      },
    },
  });
}

/** Only a path of this site: never a redirection chosen by someone else. */
export function safeNext(value: unknown): string | undefined {
  return typeof value === 'string' && /^\/w\/[\w/-]+(\?[^#\\]*)?$/.test(value) ? value : undefined;
}
