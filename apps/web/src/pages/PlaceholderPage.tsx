import { Card } from "../ui/Card";
import { PageTitle } from "../layout/PageTitle";

export function PlaceholderPage({ title }: { title: string }) {
  return (
    <>
      <PageTitle title={title} />
      <Card>
        <p className="text-sm text-ink-muted">Раздел в разработке. Появится в следующих версиях консоли.</p>
      </Card>
    </>
  );
}
