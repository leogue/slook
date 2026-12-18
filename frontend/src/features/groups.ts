import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useSpace } from '../app/space';

/** Groups of the workspace; guests do not see the directory. */
export function useGroups() {
  const { session, me } = useSpace();
  return useQuery({
    queryKey: session.key('groups'),
    queryFn: () => session.api.groups(),
    enabled: me !== undefined && !me.guest,
    staleTime: 60_000,
  });
}

/** Group names as written after « @ ». */
export function useHandles(): string[] {
  const { data } = useGroups();
  return useMemo(() => data?.map((group) => group.handle) ?? [], [data]);
}
