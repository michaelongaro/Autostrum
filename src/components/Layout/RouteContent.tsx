"use client";

import { usePathname } from "next/navigation";
import { Suspense, useEffect, type ReactNode } from "react";
import ClientErrorBoundary from "~/components/errors/ClientErrorBoundary";
import { getTabStore } from "~/stores/TabStore";

function RouteReset({ pathname }: { pathname: string }) {
  useEffect(() => {
    const state = getTabStore();
    state.pauseAudio(true);
    state.resetStoreToInitValues();
    const editing =
      pathname === "/create" || /^\/tab\/[^/]+\/edit$/.test(pathname);
    state.setEditing(editing);
    state.setShowingAudioControls(editing);
    state.setIsLoadingARoute(false);
  }, [pathname]);
  return null;
}

export default function RouteContent({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const isPublicTab =
    /^\/tab\/\d+\/[^/]+$/.test(pathname) && !pathname.endsWith("/edit");
  const renderInPlace =
    isPublicTab ||
    pathname === "/" ||
    pathname === "/create" ||
    pathname === "/explore" ||
    pathname === "/tuner" ||
    pathname === "/tools" ||
    pathname.startsWith("/tools/") ||
    pathname.startsWith("/search/") ||
    pathname.startsWith("/artist/") ||
    pathname.startsWith("/user/");
  const content = (
    <>
      {/* Run the reset as a preceding sibling, before page hydration effects. */}
      <RouteReset pathname={pathname} />
      {children}
    </>
  );

  return (
    <ClientErrorBoundary resetKey={pathname}>
      {/* A streamed Suspense fallback hides these pages until JavaScript runs. */}
      {renderInPlace ? content : <Suspense fallback={null}>{content}</Suspense>}
    </ClientErrorBoundary>
  );
}
