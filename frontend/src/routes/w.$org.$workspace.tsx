import { createFileRoute, Outlet } from '@tanstack/react-router';
import { useEffect } from 'react';
import { SpaceProvider } from '../app/space';
import { rememberSpace } from '../features/last-visit';
import { Shell } from '../features/shell';

export const Route = createFileRoute('/w/$org/$workspace')({ component: SpaceLayout });

function SpaceLayout() {
  const space = Route.useParams();
  useEffect(() => rememberSpace(space), [space]);
  return (
    <SpaceProvider key={`${space.org}/${space.workspace}`} space={space}>
      <Shell>
        <Outlet />
      </Shell>
    </SpaceProvider>
  );
}
