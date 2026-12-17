import { useMemo, useState } from "react";
import { Outlet } from "react-router-dom";
import { Header } from "./Header";
import { PageTitleSlotsProvider } from "./PageTitle";
import { Sidebar } from "./Sidebar";

export function AppLayout() {
  const [title, setTitle] = useState<HTMLElement | null>(null);
  const [actions, setActions] = useState<HTMLElement | null>(null);
  const slots = useMemo(() => ({ title, actions }), [title, actions]);
  return (
    <PageTitleSlotsProvider value={slots}>
      <div className="flex min-h-screen">
        <Sidebar />
        <main className="flex min-w-0 flex-1 flex-col">
          <Header titleRef={setTitle} actionsRef={setActions} />
          <div className="flex flex-col gap-5 px-6 py-5">
            <Outlet />
          </div>
        </main>
      </div>
    </PageTitleSlotsProvider>
  );
}
