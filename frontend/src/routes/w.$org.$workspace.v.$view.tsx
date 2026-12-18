import { createFileRoute, notFound } from '@tanstack/react-router';
import { isView, readViewSearch } from '../features/navigation';
import { ViewPage } from '../features/views';

export const Route = createFileRoute('/w/$org/$workspace/v/$view')({
  validateSearch: readViewSearch,
  beforeLoad: ({ params }) => {
    if (!isView(params.view)) throw notFound();
  },
  component: ViewRoute,
});

function ViewRoute() {
  const { view } = Route.useParams();
  const search = Route.useSearch();
  return isView(view) ? <ViewPage view={view} search={search} /> : null;
}
