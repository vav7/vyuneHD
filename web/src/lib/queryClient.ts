import { QueryClient } from '@tanstack/react-query';

/** The app's one query client, shared by the tree and the route prefetcher. */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
      staleTime: 60_000,
    },
  },
});

