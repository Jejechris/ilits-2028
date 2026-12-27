import { RouteLink } from "./route-link";

export function ViewNav({ label, current, views }: {
  label: string; current: string;
  views: ReadonlyArray<{ id: string; label: string }>;
}) {
  return (
    <nav className="module-tabs" aria-label={label}>
      {views.map(({ id, label: title }) => (
        <RouteLink key={id} href={`?view=${id}`} aria-current={id === current ? "page" : undefined}>{title}</RouteLink>
      ))}
    </nav>
  );
}
