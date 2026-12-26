import Link from "next/link";

export function ViewNav({ label, current, views }: {
  label: string; current: string;
  views: ReadonlyArray<{ id: string; label: string }>;
}) {
  return (
    <nav className="module-tabs" aria-label={label}>
      {views.map(({ id, label: title }) => (
        <Link key={id} href={`?view=${id}`} prefetch={false} aria-current={id === current ? "page" : undefined}>{title}</Link>
      ))}
    </nav>
  );
}
