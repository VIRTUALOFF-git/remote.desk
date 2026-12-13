import { Card } from "../ui/Card";

export function PlaceholderPage({ title }: { title: string }) {
  return (
    <>
      <h1 className="text-[26px] font-bold">{title}</h1>
      <Card>
        <p className="text-sm text-ink-muted">Раздел в разработке. Появится в следующих версиях консоли.</p>
      </Card>
    </>
  );
}
