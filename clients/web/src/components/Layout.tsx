import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import type { AppLayoutMode } from '@/hooks/useLayoutMode';
import { ArmStatusBar } from './ArmStatusBar';
import { AppSidebar } from './AppSidebar';

interface LayoutProps {
  children: ReactNode;
  layoutMode: AppLayoutMode;
}

export function Layout({ children, layoutMode }: LayoutProps) {
  const location = useLocation();
  const [navigationOpen, setNavigationOpen] = useState(false);
  useEffect(() => { setNavigationOpen(false); }, [location.key]);
  const showArmStatusBar = location.pathname !== '/viewer';

  return (
    <div className="observatory-backdrop flex h-screen bg-background text-foreground">
      <div className="hidden sm:contents"><AppSidebar layoutMode={layoutMode} /></div>
      {navigationOpen && <div className="fixed inset-0 z-50 flex overflow-y-auto bg-background sm:hidden">
        <AppSidebar layoutMode={layoutMode} />
        <button type="button" autoFocus aria-label="Close navigation" onClick={() => setNavigationOpen(false)}
          className="m-2 h-10 flex-1 rounded-md border border-border px-2 text-sm focus-visible:outline-2 focus-visible:outline-accent">Close</button>
      </div>}

      <main className="flex min-w-0 flex-1 flex-col overflow-auto bg-background">
        <button type="button" aria-expanded={navigationOpen} onClick={() => setNavigationOpen(true)}
          className="shrink-0 border-b border-border px-4 py-2 text-left text-sm font-medium focus-visible:outline-2 focus-visible:outline-accent sm:hidden">Open navigation</button>
        {showArmStatusBar ? <ArmStatusBar /> : null}
        {children}
      </main>
    </div>
  );
}
